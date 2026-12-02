-- =============================================================================
-- Auditoria, convites e operações administrativas (RPC).
-- Mutações sensíveis ocorrem em funções SECURITY DEFINER que validam
-- autorização e registram auditoria na mesma transação.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- audit_logs (append-only)
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  request_id text,
  created_at timestamptz not null default now()
);

create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_actor_created_idx on public.audit_logs (actor_id, created_at desc);

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;
grant select, insert on public.audit_logs to service_role;

-- Admins veem a auditoria da organização; cada usuário vê seus eventos de conta.
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    (organization_id is not null and app.can_act(organization_id, '{admin}'))
    or (organization_id is null and actor_id = auth.uid())
  );

-- Bloqueia UPDATE/DELETE mesmo para papéis privilegiados (exceto cascata da org).
create or replace function app.audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and old.organization_id is not null
     and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update
  before update or delete on public.audit_logs
  for each row execute function app.audit_logs_append_only();

create or replace function app.audit(
  p_org uuid,
  p_action text,
  p_entity_type text default null,
  p_entity_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata, ip, user_agent, request_id)
  values (
    p_org,
    auth.uid(),
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb),
    app.request_ip(),
    left(app.request_header('x-client-user-agent'), 512),
    left(app.request_header('x-request-id'), 128)
  );
$$;

-- -----------------------------------------------------------------------------
-- organization_invitations
-- -----------------------------------------------------------------------------
create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email extensions.citext not null check (char_length(email::text) <= 254 and email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.org_role not null,
  token_hash bytea not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index organization_invitations_pending_uniq
  on public.organization_invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

alter table public.organization_invitations enable row level security;
alter table public.organization_invitations force row level security;
revoke all on public.organization_invitations from anon, authenticated;
-- token_hash nunca é exposto à API.
grant select (id, organization_id, email, role, invited_by, expires_at, accepted_at, accepted_by, revoked_at, created_at)
  on public.organization_invitations to authenticated;
grant all on public.organization_invitations to service_role;

create policy organization_invitations_select on public.organization_invitations
  for select to authenticated
  using (app.can_act(organization_id, '{admin}'));

-- =============================================================================
-- RPCs (schema public, expostas pela API apenas para `authenticated`)
-- Erros usam SQLSTATE + HINT com um código estável consumido pela aplicação.
-- =============================================================================

create or replace function app.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000', hint = 'unauthenticated';
  end if;
  return uid;
end;
$$;

create or replace function app.require_role(org uuid, roles public.org_role[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  if not app.has_role(org, roles) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if not app.mfa_ok(org) then
    raise exception 'mfa required' using errcode = '42501', hint = 'mfa_required';
  end if;
end;
$$;

-- Organizações do usuário atual (independe de AAL, para roteamento de MFA).
create or replace function public.my_organizations()
returns table (id uuid, name text, slug text, role public.org_role, require_mfa boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.slug::text, m.role, o.require_mfa
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = auth.uid()
  order by o.name;
$$;

create or replace function public.create_organization(p_name text, p_slug text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := app.require_user();
  org public.organizations;
  owned_count int;
begin
  -- Limite anti-abuso de organizações criadas por usuário.
  select count(*) into owned_count from public.organizations where created_by = uid;
  if owned_count >= 10 then
    raise exception 'organization limit reached' using errcode = 'P0001', hint = 'org_limit';
  end if;

  begin
    insert into public.organizations (name, slug, created_by)
    values (btrim(p_name), lower(btrim(p_slug)), uid)
    returning * into org;
  exception when unique_violation then
    raise exception 'slug already in use' using errcode = '23505', hint = 'slug_taken';
  end;

  insert into public.organization_members (organization_id, user_id, role)
  values (org.id, uid, 'admin');

  perform app.audit(org.id, 'organization.created', 'organization', org.id::text,
                    jsonb_build_object('name', org.name, 'slug', org.slug));
  return org;
end;
$$;

create or replace function public.update_organization(p_org uuid, p_name text, p_require_mfa boolean)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_row public.organizations;
  org public.organizations;
begin
  perform app.require_role(p_org, '{admin}');
  select * into before_row from public.organizations where id = p_org;
  -- Ativar exigência de MFA só é permitido a partir de uma sessão AAL2,
  -- evitando que o admin se tranque fora da organização.
  if p_require_mfa and not before_row.require_mfa and app.current_aal() <> 'aal2' then
    raise exception 'enable mfa first' using errcode = '42501', hint = 'mfa_required';
  end if;
  update public.organizations
     set name = btrim(p_name), require_mfa = p_require_mfa
   where id = p_org
  returning * into org;
  perform app.audit(p_org, 'organization.updated', 'organization', p_org::text,
                    jsonb_build_object(
                      'name', jsonb_build_object('from', before_row.name, 'to', org.name),
                      'require_mfa', jsonb_build_object('from', before_row.require_mfa, 'to', org.require_mfa)));
  return org;
end;
$$;

-- Retorna o token em texto claro UMA única vez; apenas o hash é persistido.
create or replace function public.create_invitation(p_org uuid, p_email text, p_role public.org_role)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_token text := encode(extensions.gen_random_bytes(32), 'hex');
  inv public.organization_invitations;
  normalized_email text := lower(btrim(p_email));
  pending_count int;
begin
  perform app.require_role(p_org, '{admin}');

  if exists (
    select 1
    from public.organization_members m
    join public.profiles p on p.id = m.user_id
    where m.organization_id = p_org and p.email = normalized_email::extensions.citext
  ) then
    raise exception 'already a member' using errcode = 'P0001', hint = 'already_member';
  end if;

  select count(*) into pending_count
  from public.organization_invitations i
  where i.organization_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
  if pending_count >= 100 then
    raise exception 'too many pending invitations' using errcode = 'P0001', hint = 'invitation_limit';
  end if;

  -- Substitui convite pendente anterior para o mesmo e-mail.
  update public.organization_invitations i
     set revoked_at = now()
   where i.organization_id = p_org and i.email = normalized_email::extensions.citext
     and i.accepted_at is null and i.revoked_at is null;

  insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by, expires_at)
  values (p_org, normalized_email, p_role, extensions.digest(raw_token, 'sha256'), auth.uid(), now() + interval '7 days')
  returning * into inv;

  perform app.audit(p_org, 'invitation.created', 'invitation', inv.id::text,
                    jsonb_build_object('email', normalized_email, 'role', p_role));

  return query select inv.id, raw_token, inv.expires_at;
end;
$$;

create or replace function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.organization_invitations;
begin
  select * into inv from public.organization_invitations where id = p_invitation;
  if not found then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(inv.organization_id, '{admin}');
  if inv.accepted_at is not null or inv.revoked_at is not null then
    raise exception 'invitation is not pending' using errcode = 'P0001', hint = 'invitation_not_pending';
  end if;
  update public.organization_invitations set revoked_at = now() where id = p_invitation;
  perform app.audit(inv.organization_id, 'invitation.revoked', 'invitation', inv.id::text,
                    jsonb_build_object('email', inv.email));
end;
$$;

-- Dados públicos mínimos do convite para a tela de aceite (sem autenticação de org).
create or replace function public.get_invitation(p_token text)
returns table (organization_name text, email text, role public.org_role, expires_at timestamptz, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name,
         i.email::text,
         i.role,
         i.expires_at,
         case
           when i.accepted_at is not null then 'accepted'
           when i.revoked_at is not null then 'revoked'
           when i.expires_at <= now() then 'expired'
           else 'pending'
         end
  from public.organization_invitations i
  join public.organizations o on o.id = i.organization_id
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and auth.uid() is not null;
$$;

create or replace function public.accept_invitation(p_token text)
returns table (organization_id uuid, slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := app.require_user();
  inv public.organization_invitations;
  user_email text;
  confirmed timestamptz;
begin
  select * into inv
  from public.organization_invitations
  where token_hash = extensions.digest(p_token, 'sha256')
  for update;

  if not found or inv.revoked_at is not null then
    raise exception 'invalid invitation' using errcode = 'P0002', hint = 'invitation_invalid';
  end if;
  if inv.accepted_at is not null then
    raise exception 'invitation already used' using errcode = 'P0001', hint = 'invitation_used';
  end if;
  if inv.expires_at <= now() then
    raise exception 'invitation expired' using errcode = 'P0001', hint = 'invitation_expired';
  end if;

  select u.email, u.email_confirmed_at into user_email, confirmed from auth.users u where u.id = uid;
  if confirmed is null then
    raise exception 'email not verified' using errcode = '42501', hint = 'email_not_verified';
  end if;
  if lower(user_email) <> lower(inv.email::text) then
    raise exception 'invitation belongs to another email' using errcode = '42501', hint = 'invitation_email_mismatch';
  end if;

  insert into public.organization_members (organization_id, user_id, role, invited_by)
  values (inv.organization_id, uid, inv.role, inv.invited_by)
  on conflict on constraint organization_members_pkey do nothing;

  update public.organization_invitations
     set accepted_at = now(), accepted_by = uid
   where id = inv.id;

  perform app.audit(inv.organization_id, 'invitation.accepted', 'invitation', inv.id::text,
                    jsonb_build_object('role', inv.role));

  return query select o.id, o.slug::text from public.organizations o where o.id = inv.organization_id;
end;
$$;

create or replace function public.update_member_role(p_org uuid, p_user uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous public.org_role;
begin
  perform app.require_role(p_org, '{admin}');
  select role into previous from public.organization_members where organization_id = p_org and user_id = p_user;
  if not found then
    raise exception 'member not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if previous = p_role then
    return;
  end if;
  update public.organization_members set role = p_role where organization_id = p_org and user_id = p_user;
  perform app.audit(p_org, 'member.role_changed', 'member', p_user::text,
                    jsonb_build_object('from', previous, 'to', p_role));
end;
$$;

-- Admin remove qualquer membro; qualquer membro pode sair da organização.
create or replace function public.remove_member(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := app.require_user();
begin
  if p_user <> uid then
    perform app.require_role(p_org, '{admin}');
  elsif not app.is_member(p_org) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  delete from public.organization_members where organization_id = p_org and user_id = p_user;
  if not found then
    raise exception 'member not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.audit(p_org, case when p_user = uid then 'member.left' else 'member.removed' end,
                    'member', p_user::text, '{}'::jsonb);
end;
$$;

create or replace function public.delete_organization(p_org uuid, p_confirm_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_slug text;
begin
  perform app.require_role(p_org, '{admin}');
  select slug::text into org_slug from public.organizations where id = p_org;
  if lower(btrim(p_confirm_slug)) <> org_slug then
    raise exception 'confirmation does not match' using errcode = 'P0001', hint = 'confirmation_mismatch';
  end if;
  -- Registro fora da organização (sobrevive à exclusão em cascata).
  perform app.audit(null, 'organization.deleted', 'organization', p_org::text, jsonb_build_object('slug', org_slug));
  delete from public.organizations where id = p_org;
end;
$$;

-- Eventos de conta registrados pela aplicação (lista fechada de ações).
create or replace function public.log_account_event(p_action text, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  if p_action not in (
    'auth.signed_in', 'auth.signed_out', 'auth.password_changed', 'auth.password_reset',
    'auth.mfa_enrolled', 'auth.mfa_unenrolled', 'auth.mfa_verified',
    'auth.sessions_revoked', 'auth.session_revoked', 'profile.updated'
  ) then
    raise exception 'invalid action' using errcode = '22023', hint = 'invalid_action';
  end if;
  if pg_column_size(p_metadata) > 4096 then
    raise exception 'metadata too large' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  perform app.audit(null, p_action, 'user', auth.uid()::text, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Gestão de sessões (auth.sessions não é exposta pela API do Supabase Auth).
-- Revogar uma sessão invalida seus refresh tokens; o access token já emitido
-- permanece válido até expirar (configurado para curta duração).
-- -----------------------------------------------------------------------------
create or replace function public.list_my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip text,
  aal text,
  is_current boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.created_at,
         coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
         s.user_agent,
         host(s.ip),
         s.aal::text,
         s.id::text = (auth.jwt() ->> 'session_id')
  from auth.sessions s
  where s.user_id = auth.uid()
  order by coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) desc;
$$;

create or replace function public.revoke_my_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  if not found then
    raise exception 'session not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.audit(null, 'auth.session_revoked', 'session', p_session::text, '{}'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilégios das funções: nada para anon; RPCs para authenticated.
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.my_organizations(),
  public.create_organization(text, text),
  public.update_organization(uuid, text, boolean),
  public.create_invitation(uuid, text, public.org_role),
  public.revoke_invitation(uuid),
  public.get_invitation(text),
  public.accept_invitation(text),
  public.update_member_role(uuid, uuid, public.org_role),
  public.remove_member(uuid, uuid),
  public.delete_organization(uuid, text),
  public.log_account_event(text, jsonb),
  public.list_my_sessions(),
  public.revoke_my_session(uuid)
to authenticated;

revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated, service_role;

alter default privileges in schema public revoke execute on functions from public, anon;

-- Funções internas que não devem ser chamadas diretamente por usuários.
revoke execute on function app.audit(uuid, text, text, text, jsonb) from authenticated;
revoke execute on function app.handle_auth_user_change() from authenticated;
