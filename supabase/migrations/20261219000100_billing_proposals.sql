-- Assinaturas dos sites (Stripe Connect), propostas e modelos de proposta.
--
-- * Cada organização conecta a própria conta Stripe (o dinheiro vai direto
--   para ela). Nenhuma chave da organização é guardada: só o id da conta.
-- * Dados vindos do Stripe (assinaturas, faturas, eventos) são gravados só
--   pelo servidor (service_role, via webhook), em funções que conferem que a
--   conta do evento é a da organização dona do protótipo.
-- * Site com "exige assinatura" só fica no ar com assinatura ativa ou dentro
--   da carência após falha de pagamento (calculado na leitura, sem cron).

-- -----------------------------------------------------------------------------
-- 1. Tipos e tabelas
-- -----------------------------------------------------------------------------
create type public.billing_interval as enum ('month', 'year');
create type public.subscription_status as enum
  ('pending', 'incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'paused', 'canceled', 'incomplete_expired');
create type public.proposal_channel as enum ('email', 'whatsapp');

create table public.billing_accounts (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  stripe_account_id text unique check (stripe_account_id ~ '^acct_[A-Za-z0-9]{6,64}$'),
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  grace_days integer not null default 7 check (grace_days between 0 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.billing_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 300),
  amount_cents integer not null check (amount_cents between 100 and 10000000),
  setup_fee_cents integer not null default 0 check (setup_fee_cents between 0 and 10000000),
  currency text not null default 'brl' check (currency = 'brl'),
  billing_interval public.billing_interval not null default 'month',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index billing_plans_org_idx on public.billing_plans (organization_id, active);

alter table public.prototypes
  add column billing_required boolean not null default false,
  add column billing_plan_id uuid,
  add constraint prototypes_billing_plan_fk foreign key (organization_id, billing_plan_id)
    references public.billing_plans (organization_id, id) on delete set null (billing_plan_id);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  lead_id uuid,
  plan_id uuid,
  status public.subscription_status not null default 'pending',
  stripe_checkout_session_id text unique,
  stripe_subscription_id text unique,
  stripe_customer_id text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'brl',
  billing_interval public.billing_interval not null default 'month',
  customer_name text check (char_length(customer_name) <= 200),
  customer_email text check (char_length(customer_email) <= 320),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  activated_at timestamptz,
  grace_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade,
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete set null (lead_id),
  foreign key (organization_id, plan_id) references public.billing_plans (organization_id, id) on delete set null (plan_id),
  unique (organization_id, id)
);
create index subscriptions_org_idx on public.subscriptions (organization_id, status, created_at desc);
create index subscriptions_proto_idx on public.subscriptions (prototype_id, status);

create table public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  subscription_id uuid,
  stripe_invoice_id text not null unique,
  status text not null check (status in ('draft', 'open', 'paid', 'uncollectible', 'void')),
  amount_due_cents integer not null default 0,
  amount_paid_cents integer not null default 0,
  fee_cents integer not null default 0,
  currency text not null default 'brl',
  number text,
  hosted_invoice_url text check (hosted_invoice_url is null or hosted_invoice_url ~ '^https://'),
  attempt_count integer not null default 0,
  period_start timestamptz,
  period_end timestamptz,
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, subscription_id) references public.subscriptions (organization_id, id) on delete set null (subscription_id)
);
create index billing_invoices_org_idx on public.billing_invoices (organization_id, created_at desc);

-- Eventos do Stripe já processados (o webhook pode chegar repetido).
create table public.stripe_events (
  id text primary key check (id ~ '^evt_[A-Za-z0-9]+$'),
  account text,
  type text not null,
  received_at timestamptz not null default now()
);

create table public.proposal_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  email_subject text not null check (char_length(email_subject) between 2 and 200),
  email_body text not null check (char_length(email_body) between 10 and 8000),
  whatsapp_body text not null check (char_length(whatsapp_body) between 10 and 3000),
  is_default boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index proposal_templates_default_idx on public.proposal_templates (organization_id) where is_default;

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  prototype_id uuid,
  template_id uuid,
  plan_id uuid,
  share_link_id uuid,
  channel public.proposal_channel not null,
  recipient text not null check (char_length(recipient) between 3 and 320),
  subject text check (char_length(subject) <= 200),
  body text not null check (char_length(body) <= 10000),
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete set null (prototype_id),
  foreign key (organization_id, template_id) references public.proposal_templates (organization_id, id) on delete set null (template_id),
  foreign key (organization_id, plan_id) references public.billing_plans (organization_id, id) on delete set null (plan_id)
);
create index proposals_lead_idx on public.proposals (lead_id, created_at desc);

create trigger billing_accounts_updated_at before update on public.billing_accounts for each row execute function app.set_updated_at();
create trigger billing_plans_updated_at before update on public.billing_plans for each row execute function app.set_updated_at();
create trigger subscriptions_updated_at before update on public.subscriptions for each row execute function app.set_updated_at();
create trigger billing_invoices_updated_at before update on public.billing_invoices for each row execute function app.set_updated_at();
create trigger proposal_templates_updated_at before update on public.proposal_templates for each row execute function app.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. RLS: leitura para quem pode; escrita só por funções
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['billing_accounts', 'billing_plans', 'subscriptions', 'billing_invoices', 'stripe_events', 'proposal_templates', 'proposals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

grant select on public.billing_accounts, public.subscriptions, public.billing_invoices to authenticated;
create policy billing_accounts_select on public.billing_accounts for select to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));
create policy billing_invoices_select on public.billing_invoices for select to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));

-- Planos, modelos e propostas: toda a equipe comercial lê (para enviar propostas).
grant select on public.billing_plans, public.proposal_templates, public.proposals to authenticated;
create policy billing_plans_select on public.billing_plans for select to authenticated using (app.can_access(organization_id));
create policy proposal_templates_select on public.proposal_templates for select to authenticated using (app.can_access(organization_id));
create policy proposals_select on public.proposals for select to authenticated using (app.can_access(organization_id));

-- -----------------------------------------------------------------------------
-- 3. Site no ar conforme a assinatura
-- -----------------------------------------------------------------------------
create or replace function app.subscription_live(s public.subscriptions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select s.status in ('active', 'trialing')
      or (s.status in ('past_due', 'unpaid', 'incomplete') and s.activated_at is not null
          and s.grace_until is not null and s.grace_until > now());
$$;

create or replace function app.site_billing_ok(p_prototype uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.subscriptions s where s.prototype_id = p_prototype and app.subscription_live(s));
$$;
revoke all on function app.site_billing_ok(uuid) from public, anon, authenticated;

create or replace function public.public_site(p_slug text default null, p_host text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  snap jsonb;
  primary_host text;
begin
  if p_host is not null then
    select p.* into proto
      from public.prototype_domains d
      join public.prototypes p on p.id = d.prototype_id and p.organization_id = d.organization_id
     where d.hostname = lower(p_host)::extensions.citext and d.status = 'active';
  elsif p_slug is not null and p_slug ~ '^[a-z0-9-]{3,40}$' then
    select * into proto from public.prototypes p where p.site_slug = p_slug::extensions.citext;
  else
    return null;
  end if;
  if proto.id is null or proto.deleted_at is not null or proto.published_version_id is null then
    return null;
  end if;
  -- Assinatura vencida/cancelada: o site responde como suspenso (sem conteúdo).
  if proto.billing_required and not app.site_billing_ok(proto.id) then
    return jsonb_build_object('siteId', proto.id, 'suspended', true);
  end if;
  select v.snapshot into snap from public.prototype_versions v where v.id = proto.published_version_id and v.organization_id = proto.organization_id;
  select d.hostname::text into primary_host from public.prototype_domains d
   where d.prototype_id = proto.id and d.status = 'active' order by d.verified_at, d.created_at limit 1;
  return jsonb_build_object('siteId', proto.id, 'slug', proto.site_slug::text, 'publishedAt', proto.published_at,
                            'primaryHost', primary_host, 'snapshot', snap);
end;
$$;
revoke all on function public.public_site(text, text) from public;
grant execute on function public.public_site(text, text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Funções da equipe (RBAC + auditoria)
-- -----------------------------------------------------------------------------
create or replace function public.save_billing_plan(
  p_org uuid, p_plan uuid, p_name text, p_description text, p_amount_cents integer,
  p_setup_fee_cents integer, p_interval public.billing_interval, p_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan_id uuid;
begin
  perform app.require_role(p_org, '{admin}');
  if p_plan is null then
    insert into public.billing_plans (organization_id, name, description, amount_cents, setup_fee_cents, billing_interval, active)
    values (p_org, btrim(p_name), coalesce(btrim(p_description), ''), p_amount_cents, coalesce(p_setup_fee_cents, 0), p_interval, coalesce(p_active, true))
    returning id into plan_id;
  else
    update public.billing_plans
       set name = btrim(p_name), description = coalesce(btrim(p_description), ''), amount_cents = p_amount_cents,
           setup_fee_cents = coalesce(p_setup_fee_cents, 0), billing_interval = p_interval, active = coalesce(p_active, true)
     where id = p_plan and organization_id = p_org
    returning id into plan_id;
    if plan_id is null then
      raise exception 'plan not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(p_org, 'billing.plan_saved', 'billing_plan', plan_id::text,
    jsonb_build_object('amount_cents', p_amount_cents, 'interval', p_interval, 'active', coalesce(p_active, true)));
  return plan_id;
end;
$$;

create or replace function public.set_billing_grace_days(p_org uuid, p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_role(p_org, '{admin}');
  if p_days is null or p_days not between 0 and 30 then
    raise exception 'invalid grace days' using errcode = '22023', hint = 'invalid_input';
  end if;
  insert into public.billing_accounts (organization_id, grace_days) values (p_org, p_days)
  on conflict (organization_id) do update set grace_days = excluded.grace_days;
  perform app.audit(p_org, 'billing.grace_changed', 'organization', p_org::text, jsonb_build_object('days', p_days));
end;
$$;

-- Plano oferecido no link do protótipo e se o site publicado exige assinatura.
create or replace function public.set_prototype_billing(p_prototype uuid, p_plan uuid, p_required boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager}');
  if p_plan is not null and not exists (
    select 1 from public.billing_plans b where b.id = p_plan and b.organization_id = proto.organization_id and b.active
  ) then
    raise exception 'plan not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  update public.prototypes set billing_plan_id = p_plan, billing_required = coalesce(p_required, false) where id = p_prototype;
  perform app.audit(proto.organization_id, 'prototype.billing_changed', 'prototype', p_prototype::text,
    jsonb_build_object('plan_id', p_plan, 'required', coalesce(p_required, false)));
end;
$$;

create or replace function public.save_proposal_template(
  p_org uuid, p_template uuid, p_name text, p_subject text, p_email_body text, p_whatsapp_body text, p_default boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  tpl_id uuid;
begin
  perform app.require_role(p_org, '{admin,manager}');
  if coalesce(p_default, false) then
    update public.proposal_templates set is_default = false where organization_id = p_org and is_default and id is distinct from p_template;
  end if;
  if p_template is null then
    insert into public.proposal_templates (organization_id, name, email_subject, email_body, whatsapp_body, is_default, created_by)
    values (p_org, btrim(p_name), btrim(p_subject), p_email_body, p_whatsapp_body, coalesce(p_default, false), auth.uid())
    returning id into tpl_id;
  else
    update public.proposal_templates
       set name = btrim(p_name), email_subject = btrim(p_subject), email_body = p_email_body,
           whatsapp_body = p_whatsapp_body, is_default = coalesce(p_default, false)
     where id = p_template and organization_id = p_org
    returning id into tpl_id;
    if tpl_id is null then
      raise exception 'template not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(p_org, 'proposal.template_saved', 'proposal_template', tpl_id::text, '{}'::jsonb);
  return tpl_id;
end;
$$;

create or replace function public.delete_proposal_template(p_template uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tpl public.proposal_templates;
begin
  select * into tpl from public.proposal_templates t where t.id = p_template;
  if not found then
    raise exception 'template not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(tpl.organization_id, '{admin,manager}');
  delete from public.proposal_templates where id = p_template;
  perform app.audit(tpl.organization_id, 'proposal.template_deleted', 'proposal_template', p_template::text, '{}'::jsonb);
end;
$$;

-- Registra uma proposta enviada (e-mail ou WhatsApp) e leva o card adiante.
create or replace function public.record_proposal(
  p_lead uuid, p_prototype uuid, p_template uuid, p_plan uuid, p_share_link uuid,
  p_channel public.proposal_channel, p_recipient text, p_subject text, p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  lead public.leads;
  row_id uuid;
begin
  select * into lead from public.leads l where l.id = p_lead and l.deleted_at is null;
  if not found then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(lead.organization_id, '{admin,manager,sales}');
  if lead.do_not_contact then
    raise exception 'lead opted out' using errcode = '22023', hint = 'do_not_contact';
  end if;
  if p_prototype is not null and not exists (
    select 1 from public.prototypes p where p.id = p_prototype and p.organization_id = lead.organization_id and p.deleted_at is null
  ) then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  insert into public.proposals (organization_id, lead_id, prototype_id, template_id, plan_id, share_link_id, channel, recipient, subject, body, sent_by)
  values (lead.organization_id, p_lead, p_prototype, p_template, p_plan, p_share_link, p_channel, btrim(p_recipient), p_subject, p_body, auth.uid())
  returning id into row_id;
  insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
  values (lead.organization_id, p_lead, auth.uid(), 'proposal_sent',
          jsonb_build_object('channel', p_channel, 'proposal_id', row_id, 'prototype_id', p_prototype));
  perform app.auto_move_lead(p_lead, 'proposal_sent', 'proposal_sent');
  return row_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Funções do servidor (service_role): conta conectada, checkout, webhook
-- -----------------------------------------------------------------------------
create or replace function public.billing_link_account(p_org uuid, p_account text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.billing_accounts (organization_id, stripe_account_id) values (p_org, p_account)
  on conflict (organization_id) do update set stripe_account_id = excluded.stripe_account_id,
    charges_enabled = false, payouts_enabled = false, details_submitted = false
    where public.billing_accounts.stripe_account_id is distinct from excluded.stripe_account_id;
  perform app.audit(p_org, 'billing.account_linked', 'organization', p_org::text, jsonb_build_object('account', p_account));
end;
$$;

create or replace function public.billing_account_status(p_account text, p_charges boolean, p_payouts boolean, p_details boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.billing_accounts
     set charges_enabled = p_charges, payouts_enabled = p_payouts, details_submitted = p_details
   where stripe_account_id = p_account;
$$;

-- Dados para o checkout a partir do link do protótipo (o servidor cria a sessão no Stripe).
create or replace function public.billing_checkout_target(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  link public.prototype_share_links;
  proto public.prototypes;
  plan public.billing_plans;
  acct public.billing_accounts;
  lead public.leads;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into link from public.prototype_share_links l
   where l.token_hash = extensions.digest(p_token, 'sha256') and l.revoked_at is null and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  select * into proto from public.prototypes p where p.id = link.prototype_id and p.organization_id = link.organization_id and p.deleted_at is null;
  if not found or proto.billing_plan_id is null then return null; end if;
  select * into plan from public.billing_plans b where b.id = proto.billing_plan_id and b.organization_id = proto.organization_id and b.active;
  select * into acct from public.billing_accounts a where a.organization_id = proto.organization_id;
  if plan.id is null or acct.stripe_account_id is null or not acct.charges_enabled then return null; end if;
  select * into lead from public.leads l where l.id = proto.lead_id;
  return jsonb_build_object(
    'organizationId', proto.organization_id, 'prototypeId', proto.id, 'leadId', proto.lead_id,
    'siteName', coalesce(lead.name, proto.name), 'email', lead.email, 'account', acct.stripe_account_id,
    'live', app.site_billing_ok(proto.id),
    'plan', jsonb_build_object('id', plan.id, 'name', plan.name, 'description', plan.description, 'amountCents', plan.amount_cents,
                               'setupFeeCents', plan.setup_fee_cents, 'interval', plan.billing_interval));
end;
$$;

create or replace function public.billing_record_checkout(
  p_org uuid, p_prototype uuid, p_lead uuid, p_plan uuid, p_session text, p_amount integer, p_interval public.billing_interval
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.subscriptions (organization_id, prototype_id, lead_id, plan_id, stripe_checkout_session_id, amount_cents, billing_interval)
  values (p_org, p_prototype, p_lead, p_plan, p_session, p_amount, p_interval)
  on conflict (stripe_checkout_session_id) do update set updated_at = now()
  returning id;
$$;

-- true = evento novo (processar); false = repetido.
create or replace function public.billing_claim_event(p_event text, p_account text, p_type text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stripe_events (id, account, type) values (p_event, p_account, p_type);
  return true;
exception when unique_violation then
  return false;
end;
$$;

-- Desfaz a marca quando o processamento falha (o Stripe reenviará o evento).
create or replace function public.billing_release_event(p_event text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.stripe_events where id = p_event;
$$;

/**
 * Atualiza a assinatura a partir do Stripe. p_data: subscriptionId, customerId,
 * status, sessionId?, prototypeId?, organizationId?, planId?, leadId?, amountCents,
 * interval, periodEnd (epoch), cancelAtPeriodEnd, canceledAt (epoch), name, email.
 * A organização é deduzida da conta conectada do evento (nunca confiada nos metadados).
 */
create or replace function public.billing_sync_subscription(p_account text, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acct public.billing_accounts;
  sub public.subscriptions;
  proto public.prototypes;
  new_status public.subscription_status := (p_data ->> 'status')::public.subscription_status;
  was_live boolean;
  live boolean;
begin
  select * into acct from public.billing_accounts a where a.stripe_account_id = p_account;
  if not found then
    raise exception 'unknown account' using errcode = 'P0002', hint = 'not_found';
  end if;

  select * into sub from public.subscriptions s
   where s.organization_id = acct.organization_id
     and (s.stripe_subscription_id = p_data ->> 'subscriptionId'
          or (s.stripe_subscription_id is null and s.stripe_checkout_session_id = p_data ->> 'sessionId'))
   order by s.stripe_subscription_id nulls last
   limit 1
   for update;

  if not found then
    select * into proto from public.prototypes p
     where p.id = (p_data ->> 'prototypeId')::uuid and p.organization_id = acct.organization_id;
    if not found then
      raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    insert into public.subscriptions (organization_id, prototype_id, lead_id, plan_id, amount_cents, billing_interval, stripe_subscription_id)
    values (acct.organization_id, proto.id, proto.lead_id,
            (select b.id from public.billing_plans b where b.id = (p_data ->> 'planId')::uuid and b.organization_id = acct.organization_id),
            coalesce((p_data ->> 'amountCents')::integer, 0), coalesce((p_data ->> 'interval')::public.billing_interval, 'month'),
            p_data ->> 'subscriptionId')
    returning * into sub;
  end if;

  was_live := app.subscription_live(sub);

  update public.subscriptions s set
    stripe_subscription_id = coalesce(p_data ->> 'subscriptionId', s.stripe_subscription_id),
    stripe_customer_id = coalesce(p_data ->> 'customerId', s.stripe_customer_id),
    status = new_status,
    amount_cents = coalesce((p_data ->> 'amountCents')::integer, s.amount_cents),
    billing_interval = coalesce((p_data ->> 'interval')::public.billing_interval, s.billing_interval),
    current_period_end = coalesce(to_timestamp((p_data ->> 'periodEnd')::bigint), s.current_period_end),
    cancel_at_period_end = coalesce((p_data ->> 'cancelAtPeriodEnd')::boolean, s.cancel_at_period_end),
    canceled_at = case when new_status = 'canceled' then coalesce(to_timestamp((p_data ->> 'canceledAt')::bigint), now()) else null end,
    customer_name = coalesce(left(p_data ->> 'name', 200), s.customer_name),
    customer_email = coalesce(left(p_data ->> 'email', 320), s.customer_email),
    activated_at = case when new_status in ('active', 'trialing') then coalesce(s.activated_at, now()) else s.activated_at end,
    -- Carência começa na primeira falha e some quando volta a ficar em dia.
    grace_until = case
      when new_status in ('active', 'trialing') then null
      when new_status in ('past_due', 'unpaid') then coalesce(s.grace_until, now() + make_interval(days => acct.grace_days))
      else s.grace_until end
  where s.id = sub.id
  returning * into sub;

  live := app.subscription_live(sub);

  -- Assinatura ativa: o site passa a depender dela; o card avança.
  if live and not was_live then
    update public.prototypes set billing_required = true where id = sub.prototype_id and not billing_required;
    if sub.lead_id is not null then
      insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
      values (sub.organization_id, sub.lead_id, null, 'subscription_started',
              jsonb_build_object('subscription_id', sub.id, 'prototype_id', sub.prototype_id, 'amount_cents', sub.amount_cents));
      perform app.auto_move_lead(sub.lead_id, 'won', 'subscription_paid');
    end if;
  elsif was_live and not live and sub.lead_id is not null then
    insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
    values (sub.organization_id, sub.lead_id, null, 'subscription_ended',
            jsonb_build_object('subscription_id', sub.id, 'status', sub.status));
  end if;
  return sub.id;
end;
$$;

create or replace function public.billing_sync_invoice(p_account text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acct public.billing_accounts;
  sub_id uuid;
begin
  select * into acct from public.billing_accounts a where a.stripe_account_id = p_account;
  if not found then
    raise exception 'unknown account' using errcode = 'P0002', hint = 'not_found';
  end if;
  select s.id into sub_id from public.subscriptions s
   where s.organization_id = acct.organization_id and s.stripe_subscription_id = p_data ->> 'subscriptionId';
  insert into public.billing_invoices as i (organization_id, subscription_id, stripe_invoice_id, status, amount_due_cents, amount_paid_cents,
    fee_cents, currency, number, hosted_invoice_url, attempt_count, period_start, period_end, due_at, paid_at, created_at)
  values (acct.organization_id, sub_id, p_data ->> 'invoiceId', p_data ->> 'status',
    coalesce((p_data ->> 'amountDue')::integer, 0), coalesce((p_data ->> 'amountPaid')::integer, 0),
    coalesce((p_data ->> 'fee')::integer, 0), coalesce(p_data ->> 'currency', 'brl'), p_data ->> 'number',
    nullif(p_data ->> 'hostedUrl', ''), coalesce((p_data ->> 'attemptCount')::integer, 0),
    to_timestamp((p_data ->> 'periodStart')::bigint), to_timestamp((p_data ->> 'periodEnd')::bigint),
    to_timestamp((p_data ->> 'dueAt')::bigint), to_timestamp((p_data ->> 'paidAt')::bigint),
    coalesce(to_timestamp((p_data ->> 'createdAt')::bigint), now()))
  on conflict (stripe_invoice_id) do update set
    subscription_id = coalesce(excluded.subscription_id, i.subscription_id),
    status = excluded.status, amount_due_cents = excluded.amount_due_cents, amount_paid_cents = excluded.amount_paid_cents,
    fee_cents = greatest(excluded.fee_cents, i.fee_cents), number = coalesce(excluded.number, i.number),
    hosted_invoice_url = coalesce(excluded.hosted_invoice_url, i.hosted_invoice_url), attempt_count = excluded.attempt_count,
    paid_at = coalesce(excluded.paid_at, i.paid_at), due_at = coalesce(excluded.due_at, i.due_at)
  where i.organization_id = acct.organization_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.save_billing_plan(uuid, uuid, text, text, integer, integer, public.billing_interval, boolean)',
    'public.set_billing_grace_days(uuid, integer)',
    'public.set_prototype_billing(uuid, uuid, boolean)',
    'public.save_proposal_template(uuid, uuid, text, text, text, text, boolean)',
    'public.delete_proposal_template(uuid)',
    'public.record_proposal(uuid, uuid, uuid, uuid, uuid, public.proposal_channel, text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.billing_link_account(uuid, text)',
    'public.billing_account_status(text, boolean, boolean, boolean)',
    'public.billing_checkout_target(text)',
    'public.billing_record_checkout(uuid, uuid, uuid, uuid, text, integer, public.billing_interval)',
    'public.billing_claim_event(text, text, text)',
    'public.billing_release_event(text)',
    'public.billing_sync_subscription(text, jsonb)',
    'public.billing_sync_invoice(text, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
revoke all on function app.subscription_live(public.subscriptions) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Modelo de proposta padrão para cada organização
-- -----------------------------------------------------------------------------
create or replace function app.seed_proposal_template(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.proposal_templates (organization_id, name, email_subject, email_body, whatsapp_body, is_default)
  values (p_org, 'Proposta padrão', 'Prévia do novo site da {{cliente}}',
'Olá, tudo bem?

Preparei uma prévia do novo site da {{cliente}}. Você pode ver como ele fica no computador e no celular por este link:
{{link}}

O plano {{plano}} sai por {{valor}} e inclui o site no ar, hospedagem e ajustes. Se gostar, é só clicar em "Quero este site" na própria prévia para assinar.

Fico à disposição para qualquer ajuste.

{{vendedor}}
{{empresa}}',
'Olá! Aqui é {{vendedor}}, da {{empresa}}. Preparei uma prévia do novo site da {{cliente}}: {{link}}

O plano {{plano}} sai por {{valor}}. Se gostar, é só tocar em "Quero este site" na prévia. Posso ajustar o que quiser!',
    true)
  on conflict do nothing;
$$;
revoke all on function app.seed_proposal_template(uuid) from public, anon, authenticated;

create or replace function app.on_organization_seed_proposals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.seed_proposal_template(new.id);
  return null;
end;
$$;
create trigger organizations_seed_proposals after insert on public.organizations
  for each row execute function app.on_organization_seed_proposals();

do $$
declare o record;
begin
  for o in select id from public.organizations loop
    perform app.seed_proposal_template(o.id);
  end loop;
end;
$$;
