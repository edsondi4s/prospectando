-- =============================================================================
-- Acesso do cliente criado logo após o pagamento
--
-- O Stripe devolve o cliente para /ativar com o id da sessão de pagamento. O
-- servidor confere a sessão no Stripe e cria o acesso de cliente àquele site
-- (uma vez por pagamento). E-mails da equipe da agência nunca viram clientes:
-- quem é da equipe usa o painel da agência, e o painel do cliente fica
-- separado.
-- =============================================================================

alter table public.site_clients add column checkout_session_id text unique
  check (checkout_session_id ~ '^cs_(test|live)_[A-Za-z0-9]{10,200}$');

-- E-mail de alguém da equipe da organização?
create or replace function app.is_team_email(org uuid, p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.organization_members m
      join auth.users u on u.id = m.user_id
     where m.organization_id = org and lower(u.email) = lower(btrim(p_email))
  );
$$;
revoke all on function app.is_team_email(uuid, text) from public, anon, authenticated;

-- Liberação manual também recusa e-mails da equipe.
create or replace function public.invite_site_client(p_prototype uuid, p_email text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  normalized_email text := lower(btrim(coalesce(p_email, '')));
  client_id uuid;
begin
  select p.organization_id into org from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if org is null then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(org, '{admin,manager}');
  if normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(normalized_email) > 254 then
    raise exception 'invalid email' using errcode = '22023', hint = 'invalid_input';
  end if;
  if app.is_team_email(org, normalized_email) then
    raise exception 'team email' using errcode = '22023', hint = 'email_is_team';
  end if;
  if exists (select 1 from public.site_clients c where c.prototype_id = p_prototype and c.email = normalized_email::extensions.citext and c.revoked_at is null) then
    raise exception 'already invited' using errcode = '23505', hint = 'already_invited';
  end if;
  if (select count(*) from public.site_clients c where c.prototype_id = p_prototype and c.revoked_at is null) >= 10 then
    raise exception 'limit' using errcode = '23514', hint = 'client_limit';
  end if;
  insert into public.site_clients (organization_id, prototype_id, email, name, invited_by)
  values (org, p_prototype, normalized_email, left(btrim(coalesce(p_name, '')), 120), auth.uid())
  returning id into client_id;
  perform app.audit(org, 'site_client.invited', 'prototype', p_prototype::text, jsonb_build_object('email', normalized_email));
  return client_id;
end;
$$;

-- Aceite também recusa (convites antigos para e-mails que viraram equipe).
create or replace function public.accept_site_client(p_client uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := app.require_user();
  c public.site_clients;
  user_email text;
  confirmed timestamptz;
begin
  select * into c from public.site_clients s where s.id = p_client for update;
  if not found or c.revoked_at is not null then
    raise exception 'invalid invitation' using errcode = 'P0002', hint = 'invitation_invalid';
  end if;
  if c.accepted_at is not null then
    if c.user_id = uid then
      return c.prototype_id;
    end if;
    raise exception 'invitation already used' using errcode = 'P0001', hint = 'invitation_used';
  end if;
  select u.email, u.email_confirmed_at into user_email, confirmed from auth.users u where u.id = uid;
  if confirmed is null then
    raise exception 'email not verified' using errcode = '42501', hint = 'email_not_verified';
  end if;
  if lower(user_email) <> lower(c.email::text) then
    raise exception 'invitation belongs to another email' using errcode = '42501', hint = 'invitation_email_mismatch';
  end if;
  if app.is_team_email(c.organization_id, user_email) then
    raise exception 'team email' using errcode = '22023', hint = 'email_is_team';
  end if;
  update public.site_clients set accepted_at = now(), user_id = uid where id = c.id;
  perform app.audit(c.organization_id, 'site_client.accepted', 'prototype', c.prototype_id::text, jsonb_build_object('email', c.email));
  return c.prototype_id;
end;
$$;

-- Dados da tela de ativação (só o servidor chama; o pagamento é conferido no
-- Stripe, na conta conectada devolvida aqui).
create or replace function public.client_claim_info(p_prototype uuid, p_session text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'prototypeId', p.id,
           'organizationId', p.organization_id,
           'siteName', p.name,
           'agencyName', o.name,
           'stripeAccount', b.stripe_account_id,
           'claimed', exists (select 1 from public.site_clients c where c.checkout_session_id = p_session)
         )
    from public.prototypes p
    join public.organizations o on o.id = p.organization_id
    left join public.billing_accounts b on b.organization_id = p.organization_id
   where p.id = p_prototype and p.deleted_at is null;
$$;
revoke all on function public.client_claim_info(uuid, text) from public, anon, authenticated;
grant execute on function public.client_claim_info(uuid, text) to service_role;

-- Cria o acesso do cliente a partir do pagamento (uma vez por sessão), depois
-- de o servidor conferir no Stripe que a sessão foi paga para este site. Com
-- p_user (conta nova, criada pelo servidor), o acesso já fica ativo; sem
-- p_user (e-mail que já tinha conta), fica pendente até ele entrar e aceitar.
create or replace function public.client_claim_checkout(p_prototype uuid, p_session text, p_email text, p_name text, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  normalized_email text := lower(btrim(coalesce(p_email, '')));
  existing public.site_clients;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null for update;
  if not found then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if exists (select 1 from public.site_clients c where c.checkout_session_id = p_session) then
    raise exception 'already claimed' using errcode = 'P0001', hint = 'invitation_used';
  end if;
  if normalized_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(normalized_email) > 254 then
    raise exception 'invalid email' using errcode = '22023', hint = 'invalid_input';
  end if;
  if app.is_team_email(proto.organization_id, normalized_email) then
    raise exception 'team email' using errcode = '22023', hint = 'email_is_team';
  end if;
  if p_user is not null and not exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = normalized_email) then
    raise exception 'user mismatch' using errcode = '42501', hint = 'forbidden';
  end if;

  select * into existing from public.site_clients c
   where c.prototype_id = proto.id and c.email = normalized_email::extensions.citext and c.revoked_at is null
   for update;
  if found then
    update public.site_clients
       set checkout_session_id = p_session,
           user_id = coalesce(user_id, p_user),
           accepted_at = case when accepted_at is null and p_user is not null then now() else accepted_at end
     where id = existing.id;
  else
    insert into public.site_clients (organization_id, prototype_id, email, name, user_id, accepted_at, checkout_session_id)
    values (proto.organization_id, proto.id, normalized_email, left(btrim(coalesce(p_name, '')), 120),
            p_user, case when p_user is null then null else now() end, p_session);
  end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, p_user, 'site_client.claimed', 'prototype', proto.id::text,
          jsonb_build_object('email', normalized_email, 'new_account', p_user is not null));
  return proto.id;
end;
$$;
revoke all on function public.client_claim_checkout(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.client_claim_checkout(uuid, text, text, text, uuid) to service_role;
