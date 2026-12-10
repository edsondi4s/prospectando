-- =============================================================================
-- Painel do cliente
--
-- A agência libera o acesso de um cliente (pelo e-mail) a UM site. O cliente
-- cria a própria conta com esse e-mail, aceita o convite e passa a editar só
-- aquele site: catálogo, textos, fotos e dados do negócio, e ver as visitas.
-- Ele não vira membro da organização: não vê leads, outros sites nem o
-- financeiro. Modelo, cores, estrutura, domínio, SEO e cobrança continuam só
-- com a equipe.
-- =============================================================================

create table public.site_clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  email extensions.citext not null check (char_length(email::text) <= 254 and email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text not null default '' check (char_length(name) <= 120),
  user_id uuid references auth.users (id) on delete set null,
  invited_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create unique index site_clients_active_uniq on public.site_clients (prototype_id, email) where revoked_at is null;
create index site_clients_user_idx on public.site_clients (user_id) where revoked_at is null;
create index site_clients_email_idx on public.site_clients (email) where revoked_at is null and accepted_at is null;

alter table public.site_clients enable row level security;
alter table public.site_clients force row level security;
revoke all on public.site_clients from anon, authenticated;
grant all on public.site_clients to service_role;
grant select on public.site_clients to authenticated;
create policy site_clients_select on public.site_clients for select to authenticated
  using (app.can_access(organization_id) or user_id = auth.uid());

-- O usuário logado tem acesso de cliente (aceito e não revogado) a este site?
create or replace function app.is_site_client(proto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
      from public.site_clients c
      join public.prototypes p on p.id = c.prototype_id and p.organization_id = c.organization_id
     where c.prototype_id = proto and c.user_id = auth.uid()
       and c.accepted_at is not null and c.revoked_at is null and p.deleted_at is null
  );
$$;
revoke all on function app.is_site_client(uuid) from public, anon;
grant execute on function app.is_site_client(uuid) to authenticated;

-- Conteúdo do site (catálogo, fotos): equipe ou o cliente daquele site.
create or replace function app.can_edit_site_content(org uuid, proto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.prototypes p where p.id = proto and p.organization_id = org and p.deleted_at is null)
     and (app.can_act(org, '{admin,manager,developer}') or app.is_site_client(proto));
$$;
revoke all on function app.can_edit_site_content(uuid, uuid) from public;

-- Leitura do catálogo, das fotos enviadas e das visitas pelo cliente.
drop policy catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using (app.can_access(organization_id) or app.is_site_client(prototype_id));

drop policy prototype_assets_select on public.prototype_assets;
create policy prototype_assets_select on public.prototype_assets for select to authenticated
  using (app.can_access(organization_id) or app.is_site_client(prototype_id));

drop policy site_events_select on public.site_events;
create policy site_events_select on public.site_events for select to authenticated
  using (app.can_access(organization_id) or app.is_site_client(prototype_id));

-- Envio de fotos ao Storage: equipe ou cliente do site.
create or replace function app.can_write_asset(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_name is null or not app.asset_path_ok(p_name) then
    return false;
  end if;
  return app.can_edit_site_content(split_part(p_name, '/', 2)::uuid, split_part(p_name, '/', 4)::uuid);
end;
$$;

create or replace function public.register_prototype_asset(p_path text, p_width integer, p_height integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  obj record;
  org uuid;
  proto uuid;
  asset_id uuid;
begin
  if not app.asset_path_ok(p_path) then
    raise exception 'invalid path' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  org := split_part(p_path, '/', 2)::uuid;
  proto := split_part(p_path, '/', 4)::uuid;
  perform app.require_user();
  if not app.can_edit_site_content(org, proto) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_width is null or p_height is null or p_width not between 1 and 10000 or p_height not between 1 and 10000 then
    raise exception 'invalid size' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as bytes into obj
    from storage.objects o where o.bucket_id = 'site-assets' and o.name = p_path;
  if not found then
    raise exception 'object not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  insert into public.prototype_assets (organization_id, prototype_id, storage_path, mime, bytes, width, height, created_by)
  values (org, proto, p_path, obj.mime, obj.bytes, p_width, p_height, auth.uid())
  on conflict (storage_path) do update set width = excluded.width, height = excluded.height
  returning id into asset_id;
  return asset_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Equipe: liberar e revogar o acesso do cliente
-- -----------------------------------------------------------------------------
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
revoke all on function public.invite_site_client(uuid, text, text) from public, anon;
grant execute on function public.invite_site_client(uuid, text, text) to authenticated;

create or replace function public.revoke_site_client(p_client uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.site_clients;
begin
  select * into c from public.site_clients s where s.id = p_client;
  if not found or c.revoked_at is not null then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(c.organization_id, '{admin,manager}');
  update public.site_clients set revoked_at = now() where id = c.id;
  perform app.audit(c.organization_id, 'site_client.revoked', 'prototype', c.prototype_id::text, jsonb_build_object('email', c.email));
end;
$$;
revoke all on function public.revoke_site_client(uuid) from public, anon;
grant execute on function public.revoke_site_client(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Cliente: convites e sites
-- -----------------------------------------------------------------------------
-- Sites liberados para o usuário logado e convites pendentes para o e-mail
-- verificado dele.
create or replace function public.my_client_sites()
returns table (
  client_id uuid, prototype_id uuid, organization_id uuid, site_name text, agency_name text,
  status text, site_slug text, published boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, p.id, p.organization_id, p.name, o.name,
         case when c.accepted_at is null then 'pending' else 'active' end,
         p.site_slug::text, p.published_version_id is not null
    from public.site_clients c
    join public.prototypes p on p.id = c.prototype_id and p.organization_id = c.organization_id and p.deleted_at is null
    join public.organizations o on o.id = c.organization_id
   where c.revoked_at is null
     and (
       c.user_id = auth.uid()
       or (c.accepted_at is null and c.email = (
         select u.email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
       )::extensions.citext)
     )
   order by c.accepted_at nulls first, p.name;
$$;
revoke all on function public.my_client_sites() from public, anon;
grant execute on function public.my_client_sites() to authenticated;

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
  update public.site_clients set accepted_at = now(), user_id = uid where id = c.id;
  perform app.audit(c.organization_id, 'site_client.accepted', 'prototype', c.prototype_id::text, jsonb_build_object('email', c.email));
  return c.prototype_id;
end;
$$;
revoke all on function public.accept_site_client(uuid) from public, anon;
grant execute on function public.accept_site_client(uuid) to authenticated;

-- Dados do site para o painel do cliente: o documento PUBLICADO (é o que ele
-- edita) e a versão, usada para detectar edições simultâneas.
create or replace function public.client_site(p_prototype uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select jsonb_build_object(
           'prototypeId', p.id,
           'organizationId', p.organization_id,
           'name', p.name,
           'agencyName', o.name,
           'siteSlug', p.site_slug,
           'publishedVersionId', p.published_version_id,
           'publishedAt', p.published_at,
           'document', case when v.id is null then null
                            else v.snapshot - 'settings' - 'integrations' - 'scripts' end
         )
    into result
    from public.prototypes p
    join public.organizations o on o.id = p.organization_id
    left join public.prototype_versions v on v.id = p.published_version_id and v.prototype_id = p.id
   where p.id = p_prototype;
  return result;
end;
$$;
revoke all on function public.client_site(uuid) from public, anon;
grant execute on function public.client_site(uuid) to authenticated;

-- Publica as edições de texto, fotos e dados do negócio feitas pelo cliente.
-- Só o servidor (chave secreta) chama: ele valida que o documento mudou apenas
-- conteúdo permitido e então repassa o usuário já autenticado. O rascunho da
-- equipe é guardado numa versão automática antes de ser substituído.
create or replace function public.client_publish_site(p_user uuid, p_prototype uuid, p_version uuid, p_document jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  published jsonb;
  next_number integer;
  version_id uuid;
  page jsonb;
  pos smallint := 0;
begin
  if not exists (
    select 1 from public.site_clients c
     where c.prototype_id = p_prototype and c.user_id = p_user and c.accepted_at is not null and c.revoked_at is null
  ) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null for update;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if proto.published_version_id is null then
    raise exception 'not published' using errcode = 'P0001', hint = 'not_published';
  end if;
  if proto.published_version_id is distinct from p_version then
    raise exception 'revision conflict' using errcode = 'P0001', hint = 'revision_conflict';
  end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' or pg_column_size(p_document) > 4194304
     or jsonb_typeof(p_document->'business') is distinct from 'object'
     or jsonb_typeof(p_document->'globals') is distinct from 'object'
     or jsonb_typeof(p_document->'pages') is distinct from 'array'
     or jsonb_array_length(p_document->'pages') not between 1 and 12 then
    raise exception 'invalid document' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  select v.snapshot into published from public.prototype_versions v where v.id = proto.published_version_id;

  -- 1) Guarda o rascunho atual da equipe.
  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_document(p_prototype), proto.schema_version, 'autosave', p_user);

  -- 2) Rascunho passa a ser o site publicado com as edições do cliente.
  update public.prototypes
     set business = p_document->'business',
         globals = jsonb_build_object('header', p_document->'globals'->'header', 'footer', p_document->'globals'->'footer'),
         theme = coalesce(published->'theme', theme),
         draft_revision = draft_revision + 1
   where id = p_prototype;
  delete from public.prototype_pages where prototype_id = p_prototype and organization_id = proto.organization_id;
  for page in select * from jsonb_array_elements(p_document->'pages') loop
    insert into public.prototype_pages (organization_id, prototype_id, path, title, position, content, seo, revision)
    values (proto.organization_id, p_prototype, page->>'path', page->>'title', pos, page->'root',
            coalesce(page->'seo', '{}'::jsonb), proto.draft_revision + 1);
    pos := pos + 1;
  end loop;

  -- 3) Nova versão publicada: mesma configuração publicada, conteúdo novo.
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number + 1,
          published || jsonb_build_object('business', p_document->'business', 'globals', p_document->'globals', 'pages', p_document->'pages'),
          proto.schema_version, 'publish', p_user)
  returning id into version_id;
  update public.prototypes set published_version_id = version_id, published_at = now() where id = p_prototype;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, p_user, 'site_client.published', 'prototype', p_prototype::text,
          jsonb_build_object('number', next_number + 1));
  return version_id;
end;
$$;
revoke all on function public.client_publish_site(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.client_publish_site(uuid, uuid, uuid, jsonb) to service_role;
