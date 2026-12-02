-- =============================================================================
-- Identidade e organizações (multi-tenancy).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- organizations
-- -----------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  slug extensions.citext not null unique
    check (slug::text ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  require_mfa boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger organizations_updated_at
  before update on public.organizations
  for each row execute function app.set_updated_at();

create trigger organizations_immutable
  before update on public.organizations
  for each row execute function app.prevent_column_change('id', 'created_by', 'created_at');

-- -----------------------------------------------------------------------------
-- profiles (1:1 com auth.users). Não pertence a uma organização: um usuário
-- pode participar de várias.
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext not null,
  full_name text check (full_name is null or char_length(full_name) <= 120),
  avatar_path text check (avatar_path is null or char_length(avatar_path) <= 512),
  locale text not null default 'pt-BR' check (locale in ('pt-BR', 'en-US', 'es-ES')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function app.set_updated_at();

create trigger profiles_immutable
  before update on public.profiles
  for each row execute function app.prevent_column_change('id', 'created_at');

-- Sincroniza profiles com auth.users (criação e troca de e-mail).
create or replace function app.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (id, email, full_name)
    values (
      new.id,
      coalesce(new.email, ''),
      nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), '')
    )
    on conflict (id) do nothing;
  elsif tg_op = 'UPDATE' and new.email is distinct from old.email then
    update public.profiles set email = coalesce(new.email, '') where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_auth_user_change();

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function app.handle_auth_user_change();

-- -----------------------------------------------------------------------------
-- organization_members
-- -----------------------------------------------------------------------------
create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_members_user_idx on public.organization_members (user_id);

create trigger organization_members_updated_at
  before update on public.organization_members
  for each row execute function app.set_updated_at();

create trigger organization_members_immutable
  before update on public.organization_members
  for each row execute function app.prevent_column_change('organization_id', 'user_id', 'created_at');

-- Invariante: toda organização existente mantém ao menos um administrador.
create or replace function app.ensure_org_has_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'admin' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' then
    return new;
  end if;
  -- Exclusão em cascata da própria organização: nada a proteger.
  if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1
    from public.organization_members m
    where m.organization_id = old.organization_id
      and m.role = 'admin'
      and m.user_id <> old.user_id
  ) then
    raise exception 'organization must keep at least one admin'
      using errcode = 'P0001', hint = 'last_admin';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger organization_members_keep_admin
  before update or delete on public.organization_members
  for each row execute function app.ensure_org_has_admin();

-- -----------------------------------------------------------------------------
-- Funções de autorização usadas pelas políticas RLS.
-- SECURITY DEFINER para evitar recursão de RLS em organization_members.
-- -----------------------------------------------------------------------------
create or replace function app.is_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = org
      and m.user_id = auth.uid()
  );
$$;

create or replace function app.has_role(org uuid, roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = org
      and m.user_id = auth.uid()
      and m.role = any (roles)
  );
$$;

-- Verdadeiro quando a organização não exige MFA ou a sessão está em AAL2.
create or replace function app.mfa_ok(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select not o.require_mfa or app.current_aal() = 'aal2'
     from public.organizations o
     where o.id = org),
    false
  );
$$;

-- Acesso efetivo: membro + MFA quando exigido.
create or replace function app.can_access(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_member(org) and app.mfa_ok(org);
$$;

create or replace function app.can_act(org uuid, roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role(org, roles) and app.mfa_ok(org);
$$;

-- Usuários que compartilham ao menos uma organização com o usuário atual.
create or replace function app.shares_org_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members a
    join public.organization_members b on b.organization_id = a.organization_id
    where a.user_id = auth.uid()
      and b.user_id = other
      and app.mfa_ok(a.organization_id)
  );
$$;

grant execute on all functions in schema app to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.organizations force row level security;
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.organization_members enable row level security;
alter table public.organization_members force row level security;

revoke all on public.organizations, public.profiles, public.organization_members from anon, authenticated;

-- organizations: leitura por membros; atualização por admin. Criação e exclusão
-- somente via funções (create_organization / delete_organization).
grant select on public.organizations to authenticated;
grant update (name, require_mfa) on public.organizations to authenticated;

create policy organizations_select on public.organizations
  for select to authenticated
  using (app.can_access(id));

create policy organizations_update on public.organizations
  for update to authenticated
  using (app.can_act(id, '{admin}'))
  with check (app.can_act(id, '{admin}'));

-- profiles: o próprio usuário, ou colegas de organização (somente leitura).
grant select on public.profiles to authenticated;
grant update (full_name, avatar_path, locale) on public.profiles to authenticated;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or app.shares_org_with(id));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- organization_members: leitura por membros; mutações via funções.
grant select on public.organization_members to authenticated;

create policy organization_members_select on public.organization_members
  for select to authenticated
  using (app.can_access(organization_id));

grant all on public.organizations, public.profiles, public.organization_members to service_role;
