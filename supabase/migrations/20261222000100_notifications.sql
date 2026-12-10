-- =============================================================================
-- Notificações da equipe + assinatura vista/cancelada pelo cliente.
--
-- As notificações nascem de gatilhos nas tabelas (assinaturas, faturas,
-- protótipos, gerações, domínios, clientes, membros). Assim, tanto o que vem
-- do painel quanto o que chega pelo webhook do Stripe ou pelo worker gera aviso,
-- e sem duplicar: só mudanças reais de estado notificam.
--
-- Quem fez a ação não recebe aviso da própria ação (actor_id = auth.uid()).
-- Avisos de cobrança (audience = 'billing') só aparecem para admin e gerente.
-- =============================================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]+\.[a-z_]+$' and char_length(kind) <= 64),
  audience text not null default 'team' check (audience in ('team', 'billing')),
  title text not null check (char_length(title) between 1 and 160),
  body text check (char_length(body) <= 400),
  -- Caminho dentro da organização (ex.: "prototypes/<id>"); o app põe o /o/<slug>/ na frente.
  link text check (link is null or link ~ '^[a-z0-9/_?=&-]{1,200}$'),
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index notifications_org_created_idx on public.notifications (organization_id, created_at desc);

create table public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, notification_id)
);
create index notification_reads_notification_idx on public.notification_reads (notification_id);

alter table public.notifications enable row level security;
alter table public.notifications force row level security;
alter table public.notification_reads enable row level security;
alter table public.notification_reads force row level security;
revoke all on public.notifications, public.notification_reads from anon, authenticated;
grant all on public.notifications, public.notification_reads to service_role;
grant select on public.notifications, public.notification_reads to authenticated;

create or replace function app.can_see_notification(n public.notifications)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.can_access(n.organization_id)
     and (n.audience = 'team' or app.can_act(n.organization_id, array['admin', 'manager']::public.org_role[]))
     and n.actor_id is distinct from auth.uid();
$$;
revoke all on function app.can_see_notification(public.notifications) from public, anon;
grant execute on function app.can_see_notification(public.notifications) to authenticated;

create policy notifications_select on public.notifications for select to authenticated
  using (app.can_see_notification(notifications));
create policy notification_reads_select on public.notification_reads for select to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Quem fez a ação: o usuário logado ou, em chamadas do servidor (service_role),
-- o usuário informado em app.actor_id para a transação.
-- -----------------------------------------------------------------------------
create or replace function app.current_actor()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v text := nullif(current_setting('app.actor_id', true), '');
begin
  if auth.uid() is not null then
    return auth.uid();
  end if;
  return v::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

create or replace function app.brl(cents integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'R$ ' || translate(to_char(coalesce(cents, 0) / 100.0, 'FM999,999,990.00'), ',.', '.,');
$$;

create or replace function app.notify(
  p_org uuid, p_kind text, p_title text, p_body text, p_link text,
  p_actor uuid default null, p_audience text default 'team')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (organization_id, kind, audience, title, body, link, actor_id)
  values (p_org, p_kind, p_audience, left(p_title, 160), left(p_body, 400), p_link, p_actor);
  -- Faxina barata: avisos com mais de 6 meses somem.
  delete from public.notifications n
   where n.organization_id = p_org and n.created_at < now() - interval '180 days';
end;
$$;
revoke all on function app.notify(uuid, text, text, text, text, uuid, text) from public, anon, authenticated;

-- Nome curto do site e do cliente (para o texto dos avisos).
create or replace function app.site_label(p_prototype uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.name from public.prototypes p where p.id = p_prototype), 'Site');
$$;

create or replace function app.client_actor(p_prototype uuid, p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_actor is not null and exists (
    select 1 from public.site_clients c
     where c.prototype_id = p_prototype and c.user_id = p_actor and c.revoked_at is null);
$$;

-- -----------------------------------------------------------------------------
-- Gatilhos
-- -----------------------------------------------------------------------------

-- Assinaturas
create or replace function app.notify_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app.current_actor();
  by_client boolean := app.client_actor(new.prototype_id, actor);
  site text := app.site_label(new.prototype_id);
  who text := coalesce(nullif(btrim(new.customer_name), ''), new.customer_email, 'Cliente');
  price text := app.brl(new.amount_cents) || case new.billing_interval::text when 'year' then '/ano' else '/mês' end;
  link text := 'subscriptions';
  ok_old boolean := old.status in ('active', 'trialing');
  ok_new boolean := new.status in ('active', 'trialing');
begin
  if ok_new and not ok_old and old.activated_at is null then
    perform app.notify(new.organization_id, 'subscription.started', 'Nova assinatura',
      format('%s assinou o site %s (%s).', who, site, price), link, null, 'billing');
  elsif ok_new and old.status in ('past_due', 'unpaid', 'incomplete') then
    perform app.notify(new.organization_id, 'subscription.recovered', 'Pagamento regularizado',
      format('A assinatura do site %s voltou a ficar em dia.', site), link, null, 'billing');
  elsif new.status in ('past_due', 'unpaid') and old.status not in ('past_due', 'unpaid') then
    perform app.notify(new.organization_id, 'subscription.past_due', 'Pagamento atrasado',
      format('O pagamento da assinatura do site %s (%s) não foi concluído.', site, who), link, null, 'billing');
  end if;

  if new.status = 'canceled' and old.status <> 'canceled' then
    perform app.notify(new.organization_id, 'subscription.canceled', 'Assinatura cancelada',
      format('A assinatura do site %s foi encerrada%s.', site, case when by_client then ' pelo cliente' else '' end),
      link, case when by_client then null else actor end, 'billing');
  elsif new.cancel_at_period_end and not old.cancel_at_period_end and new.status <> 'canceled' then
    perform app.notify(new.organization_id, 'subscription.cancel_scheduled',
      case when by_client then 'Cliente pediu o cancelamento' else 'Cancelamento agendado' end,
      format('A assinatura do site %s termina em %s.', site,
        coalesce(to_char(new.current_period_end at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'), 'fim do período pago')),
      link, case when by_client then null else actor end, 'billing');
  elsif old.cancel_at_period_end and not new.cancel_at_period_end and new.status <> 'canceled' then
    perform app.notify(new.organization_id, 'subscription.resumed',
      case when by_client then 'Cliente desistiu do cancelamento' else 'Cancelamento desfeito' end,
      format('A assinatura do site %s continua ativa.', site),
      link, case when by_client then null else actor end, 'billing');
  end if;
  return new;
end;
$$;
create trigger subscriptions_notify after update on public.subscriptions
  for each row
  when (old.status is distinct from new.status or old.cancel_at_period_end is distinct from new.cancel_at_period_end)
  execute function app.notify_subscription();

-- Faturas pagas
create or replace function app.notify_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto uuid;
begin
  if new.status = 'paid' and new.amount_paid_cents > 0
     and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    select s.prototype_id into proto from public.subscriptions s where s.id = new.subscription_id;
    perform app.notify(new.organization_id, 'invoice.paid', 'Pagamento recebido',
      format('%s do site %s.', app.brl(new.amount_paid_cents), app.site_label(proto)), 'finance', null, 'billing');
  end if;
  return new;
end;
$$;
create trigger billing_invoices_notify after insert or update of status on public.billing_invoices
  for each row execute function app.notify_invoice();

-- Protótipos: criado, publicado, tirado do ar, cliente publicou alterações
create or replace function app.notify_prototype()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  link text := 'prototypes/' || new.id;
begin
  if tg_op = 'INSERT' then
    -- Protótipos da IA avisam quando a geração termina (gatilho das gerações).
    if new.status <> 'generating' then
      perform app.notify(new.organization_id, 'prototype.created', 'Protótipo criado', new.name, link, new.created_by);
    end if;
    return new;
  end if;

  if new.deleted_at is not null then
    return new;
  end if;
  if new.published_version_id is not null and new.published_version_id is distinct from old.published_version_id then
    select v.created_by into actor from public.prototype_versions v where v.id = new.published_version_id;
    actor := coalesce(actor, app.current_actor());
    if old.published_version_id is null then
      perform app.notify(new.organization_id, 'site.published', 'Site publicado', new.name, link, actor);
    elsif app.client_actor(new.id, actor) then
      perform app.notify(new.organization_id, 'site.client_edited', 'Cliente atualizou o site',
        format('O cliente publicou alterações em %s.', new.name), link, null);
    end if;
  elsif new.published_version_id is null and old.published_version_id is not null then
    perform app.notify(new.organization_id, 'site.unpublished', 'Site tirado do ar', new.name, link, app.current_actor());
  end if;
  return new;
end;
$$;
create trigger prototypes_notify after insert or update of published_version_id on public.prototypes
  for each row execute function app.notify_prototype();

-- Gerações por IA
create or replace function app.notify_generation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lead_name text;
  link text;
begin
  if new.status = old.status or new.status not in ('succeeded', 'failed') then
    return new;
  end if;
  select l.name into lead_name from public.leads l where l.id = new.lead_id;
  link := case when new.prototype_id is not null then 'prototypes/' || new.prototype_id else 'leads/' || new.lead_id end;
  if new.status = 'succeeded' then
    perform app.notify(new.organization_id, 'generation.succeeded', 'Site gerado pela IA',
      format('O protótipo de %s está pronto.', coalesce(lead_name, 'um lead')), link);
  else
    perform app.notify(new.organization_id, 'generation.failed', 'A geração do site falhou',
      format('Não foi possível gerar o site de %s. Tente de novo.', coalesce(lead_name, 'um lead')), link);
  end if;
  return new;
end;
$$;
create trigger generation_jobs_notify after update of status on public.generation_jobs
  for each row execute function app.notify_generation();

-- Domínios
create or replace function app.notify_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if new.status = 'active' then
    perform app.notify(new.organization_id, 'domain.active', 'Domínio ativo',
      format('%s já abre o site %s.', new.hostname, app.site_label(new.prototype_id)), 'prototypes/' || new.prototype_id);
  elsif new.status = 'failed' then
    perform app.notify(new.organization_id, 'domain.failed', 'Domínio não verificado',
      format('Confira o DNS de %s.', new.hostname), 'prototypes/' || new.prototype_id);
  end if;
  return new;
end;
$$;
create trigger prototype_domains_notify after update of status on public.prototype_domains
  for each row execute function app.notify_domain();

-- Cliente ativou o painel
create or replace function app.notify_site_client()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.accepted_at is not null and new.revoked_at is null
     and (tg_op = 'INSERT' or old.accepted_at is null) then
    perform app.notify(new.organization_id, 'client.activated', 'Cliente ativou o painel',
      format('%s já pode editar o site %s.', coalesce(nullif(btrim(new.name), ''), new.email::text), app.site_label(new.prototype_id)),
      'prototypes/' || new.prototype_id);
  end if;
  return new;
end;
$$;
create trigger site_clients_notify after insert or update of accepted_at on public.site_clients
  for each row execute function app.notify_site_client();

-- Novo membro na equipe
create or replace function app.notify_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
begin
  select coalesce(nullif(btrim(p.full_name), ''), p.email) into who from public.profiles p where p.id = new.user_id;
  perform app.notify(new.organization_id, 'member.joined', 'Novo membro na equipe',
    format('%s entrou na organização.', coalesce(who, 'Alguém')), 'settings/members', new.user_id);
  return new;
end;
$$;
create trigger organization_members_notify after insert on public.organization_members
  for each row execute function app.notify_member();

do $$
declare f text;
begin
  foreach f in array array['app.notify_subscription()', 'app.notify_invoice()', 'app.notify_prototype()', 'app.notify_generation()',
                           'app.notify_domain()', 'app.notify_site_client()', 'app.notify_member()',
                           'app.site_label(uuid)', 'app.client_actor(uuid, uuid)', 'app.current_actor()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPCs da central de notificações
-- -----------------------------------------------------------------------------
create or replace function public.list_notifications(p_org uuid, p_limit integer default 30)
returns table (id uuid, kind text, title text, body text, link text, created_at timestamptz, read boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id, n.kind, n.title, n.body, n.link, n.created_at,
         exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
    from public.notifications n
   where n.organization_id = p_org
   order by n.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

create or replace function public.unread_notifications_count(p_org uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer
    from (select n.id from public.notifications n
           where n.organization_id = p_org
             and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
           order by n.created_at desc limit 100) x;
$$;

-- p_ids nulo = marcar todas como lidas.
create or replace function public.mark_notifications_read(p_org uuid, p_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  if not app.can_access(p_org) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  insert into public.notification_reads (notification_id, user_id)
  select n.id, auth.uid()
    from public.notifications n
   where n.organization_id = p_org
     and app.can_see_notification(n)
     and (p_ids is null or n.id = any (p_ids))
  on conflict do nothing;
end;
$$;

revoke all on function public.list_notifications(uuid, integer) from public, anon;
revoke all on function public.unread_notifications_count(uuid) from public, anon;
revoke all on function public.mark_notifications_read(uuid, uuid[]) from public, anon;
grant execute on function public.list_notifications(uuid, integer) to authenticated;
grant execute on function public.unread_notifications_count(uuid) to authenticated;
grant execute on function public.mark_notifications_read(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Sincronização do Stripe dizendo quem pediu (painel da agência ou do cliente).
-- -----------------------------------------------------------------------------
create or replace function public.billing_sync_subscription_by(p_actor uuid, p_account text, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  return public.billing_sync_subscription(p_account, p_data);
end;
$$;
revoke all on function public.billing_sync_subscription_by(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.billing_sync_subscription_by(uuid, text, jsonb) to service_role;

-- Assinatura do site, vista pelo cliente (só dele).
create or replace function public.client_subscription(p_prototype uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  perform app.require_user();
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into s from public.subscriptions x
   where x.prototype_id = p_prototype and x.stripe_subscription_id is not null
   order by (x.status in ('active', 'trialing', 'past_due', 'unpaid')) desc, x.created_at desc
   limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', s.id,
    'status', s.status,
    'amountCents', s.amount_cents,
    'interval', s.billing_interval,
    'currentPeriodEnd', s.current_period_end,
    'cancelAtPeriodEnd', s.cancel_at_period_end,
    'canceledAt', s.canceled_at,
    'planName', (select b.name from public.billing_plans b where b.id = s.plan_id));
end;
$$;
revoke all on function public.client_subscription(uuid) from public, anon;
grant execute on function public.client_subscription(uuid) to authenticated;
