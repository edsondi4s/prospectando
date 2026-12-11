-- Teste grátis: dias de teste por plano (cartão obrigatório no Stripe), fim do
-- teste guardado na assinatura e avisos de início, fim próximo e conversão.

alter table public.billing_plans
  add column trial_days smallint not null default 0 check (trial_days between 0 and 30);
alter table public.subscriptions add column trial_end timestamptz;

drop function if exists public.save_billing_plan(uuid, uuid, text, text, integer, integer, public.billing_interval, boolean);
create or replace function public.save_billing_plan(
  p_org uuid, p_plan uuid, p_name text, p_description text, p_amount_cents integer,
  p_setup_fee_cents integer, p_interval public.billing_interval, p_active boolean, p_trial_days integer default 0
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
  if coalesce(p_trial_days, 0) not between 0 and 30 then
    raise exception 'invalid trial days' using errcode = '22023', hint = 'invalid_input';
  end if;
  if p_plan is null then
    insert into public.billing_plans (organization_id, name, description, amount_cents, setup_fee_cents, billing_interval, active, trial_days)
    values (p_org, btrim(p_name), coalesce(btrim(p_description), ''), p_amount_cents, coalesce(p_setup_fee_cents, 0), p_interval, coalesce(p_active, true), coalesce(p_trial_days, 0))
    returning id into plan_id;
  else
    update public.billing_plans
       set name = btrim(p_name), description = coalesce(btrim(p_description), ''), amount_cents = p_amount_cents,
           setup_fee_cents = coalesce(p_setup_fee_cents, 0), billing_interval = p_interval, active = coalesce(p_active, true),
           trial_days = coalesce(p_trial_days, 0)
     where id = p_plan and organization_id = p_org
    returning id into plan_id;
    if plan_id is null then
      raise exception 'plan not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(p_org, 'billing.plan_saved', 'billing_plan', plan_id::text,
    jsonb_build_object('amount_cents', p_amount_cents, 'interval', p_interval, 'active', coalesce(p_active, true), 'trial_days', coalesce(p_trial_days, 0)));
  return plan_id;
end;
$$;
revoke all on function public.save_billing_plan(uuid, uuid, text, text, integer, integer, public.billing_interval, boolean, integer) from public, anon;
grant execute on function public.save_billing_plan(uuid, uuid, text, text, integer, integer, public.billing_interval, boolean, integer) to authenticated;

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
                               'setupFeeCents', plan.setup_fee_cents, 'interval', plan.billing_interval,
                               -- Um teste por site e por lead: quem já assinou ou testou não ganha outro.
                               'trialDays', case when plan.trial_days > 0 and not exists (
                                   select 1 from public.subscriptions s
                                    where s.organization_id = proto.organization_id
                                      and (s.activated_at is not null or s.trial_end is not null)
                                      and (s.prototype_id = proto.id or (proto.lead_id is not null and s.lead_id = proto.lead_id)))
                                 then plan.trial_days else 0 end));
end;
$$;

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
    trial_end = case when p_data ? 'trialEnd' then to_timestamp((p_data ->> 'trialEnd')::bigint) else s.trial_end end,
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
  if new.status = 'trialing' and not ok_old and old.activated_at is null then
    perform app.notify(new.organization_id, 'subscription.trial_started', 'Novo teste grátis',
      format('%s começou o teste grátis do site %s%s. Depois, %s.', who, site,
        coalesce(' até ' || to_char(new.trial_end at time zone 'America/Sao_Paulo', 'DD/MM'), ''), price), link, null, 'billing');
  elsif ok_new and not ok_old and old.activated_at is null then
    perform app.notify(new.organization_id, 'subscription.started', 'Nova assinatura',
      format('%s assinou o site %s (%s).', who, site, price), link, null, 'billing');
  elsif new.status = 'active' and old.status = 'trialing' then
    perform app.notify(new.organization_id, 'subscription.trial_converted', 'Teste virou assinatura',
      format('O teste grátis do site %s terminou e a cobrança de %s começou.', site, price), link, null, 'billing');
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

-- O Stripe avisa 3 dias antes do fim do teste (customer.subscription.trial_will_end).
create or replace function public.billing_trial_will_end(p_account text, p_subscription text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sub public.subscriptions;
begin
  select s.* into sub from public.subscriptions s
    join public.billing_accounts a on a.organization_id = s.organization_id
   where a.stripe_account_id = p_account and s.stripe_subscription_id = p_subscription;
  if not found or sub.status <> 'trialing' or sub.cancel_at_period_end then
    return;
  end if;
  perform app.notify(sub.organization_id, 'subscription.trial_ending', 'Teste grátis terminando',
    format('O teste do site %s termina em %s. Depois, a cobrança de %s começa automaticamente.',
      app.site_label(sub.prototype_id),
      coalesce(to_char(sub.trial_end at time zone 'America/Sao_Paulo', 'DD/MM'), 'breve'),
      app.brl(sub.amount_cents) || case sub.billing_interval::text when 'year' then '/ano' else '/mês' end),
    'subscriptions', null, 'billing');
end;
$$;
revoke all on function public.billing_trial_will_end(text, text) from public, anon, authenticated;
grant execute on function public.billing_trial_will_end(text, text) to service_role;

-- O painel do cliente mostra quando o teste termina.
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
    'trialEnd', s.trial_end,
    'canceledAt', s.canceled_at,
    'planName', (select b.name from public.billing_plans b where b.id = s.plan_id));
end;
$$;
