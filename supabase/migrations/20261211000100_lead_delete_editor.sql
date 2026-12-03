-- Exclusão definitiva de lead (com os sites dele) e base do editor de sites:
-- rascunho com controle de revisão, versões manuais, imagens enviadas,
-- integrações tipadas (pixels/analytics) e scripts custom com aprovação (ADR-010).

-- =============================================================================
-- 1. Exclusão definitiva do lead
-- =============================================================================
-- Remove o lead e TODOS os protótipos ligados a ele (páginas, versões, links de
-- compartilhamento e imagens em cascata). Gerações do lead também saem (custos
-- continuam contabilizados em usage_records, que é append-only). Devolve os
-- caminhos das imagens no Storage para o app remover os arquivos.
create or replace function public.delete_lead(p_org uuid, p_lead uuid)
returns table (prototypes integer, asset_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
  paths text[];
  lead_name text;
begin
  perform app.require_role(p_org, '{admin,manager}');

  select l.name into lead_name from public.leads l
   where l.id = p_lead and l.organization_id = p_org
   for update;
  if not found then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  select coalesce(array_agg(a.storage_path), '{}') into paths
    from public.prototype_assets a
    join public.prototypes p on p.id = a.prototype_id and p.organization_id = a.organization_id
   where p.organization_id = p_org and p.lead_id = p_lead;

  delete from public.prototypes p where p.organization_id = p_org and p.lead_id = p_lead;
  get diagnostics removed = row_count;

  delete from public.leads l where l.id = p_lead and l.organization_id = p_org;

  -- Sem nome do lead no log (dado de terceiro): só o id e a contagem.
  perform app.audit(p_org, 'lead.deleted', 'lead', p_lead::text, jsonb_build_object('prototypes', removed));
  return query select removed, paths;
end;
$$;

revoke all on function public.delete_lead(uuid, uuid) from public, anon;
grant execute on function public.delete_lead(uuid, uuid) to authenticated;

-- =============================================================================
-- 2. Dados do documento que faltavam no rascunho
-- =============================================================================
-- business/language viviam só no snapshot da versão; o editor precisa deles para
-- remontar seções (contatos, CTAs). settings guarda o SEO do site.
alter table public.prototypes
  add column business jsonb not null default '{}'::jsonb check (pg_column_size(business) <= 8192),
  add column language text not null default 'pt-BR' check (language in ('pt-BR', 'en-US', 'es-ES')),
  add column settings jsonb not null default '{}'::jsonb check (pg_column_size(settings) <= 32768);

update public.prototypes p
   set business = coalesce(v.snapshot->'business', '{}'::jsonb),
       language = coalesce(nullif(v.snapshot->>'language', ''), 'pt-BR')
  from public.prototype_versions v
 where v.id = p.current_version_id and v.organization_id = p.organization_id
   and jsonb_typeof(v.snapshot->'business') = 'object'
   and coalesce(v.snapshot->>'language', 'pt-BR') in ('pt-BR', 'en-US', 'es-ES');

-- Novos protótipos (IA e modelo pronto) já gravam business/language.
create or replace function app.prototype_fill_from_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_version_id is not null and new.current_version_id is distinct from old.current_version_id
     and new.business = '{}'::jsonb then
    select coalesce(v.snapshot->'business', '{}'::jsonb),
           case when v.snapshot->>'language' in ('pt-BR', 'en-US', 'es-ES') then v.snapshot->>'language' else new.language end
      into new.business, new.language
      from public.prototype_versions v
     where v.id = new.current_version_id and v.organization_id = new.organization_id
       and jsonb_typeof(v.snapshot->'business') = 'object';
    new.business := coalesce(new.business, '{}'::jsonb);
  end if;
  return new;
end;
$$;

create trigger prototypes_fill_from_version
  before update of current_version_id on public.prototypes
  for each row execute function app.prototype_fill_from_version();

-- Documento completo (formato SiteDocument) a partir do rascunho.
create or replace function app.prototype_document(p_prototype uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'schemaVersion', p.schema_version,
    'language', p.language,
    'business', p.business,
    'theme', p.theme,
    'globals', jsonb_build_object('header', p.globals->'header', 'footer', p.globals->'footer'),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', 'pg' || left(replace(pg.id::text, '-', ''), 24),
               'path', pg.path, 'title', pg.title, 'seo', pg.seo, 'root', pg.content) order by pg.position)
        from public.prototype_pages pg
       where pg.prototype_id = p.id and pg.organization_id = p.organization_id
    ), '[]'::jsonb)
  )
  from public.prototypes p
  where p.id = p_prototype;
$$;

-- =============================================================================
-- 3. Salvamento do rascunho (editor) com controle de revisão
-- =============================================================================
-- p_revision é a revisão que o editor carregou. Se outra pessoa salvou antes,
-- responde revision_conflict (o app traduz em 409) e nada é gravado.
create or replace function public.save_prototype_draft(
  p_prototype uuid,
  p_revision integer,
  p_document jsonb,
  p_settings jsonb default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  page jsonb;
  pos smallint := 0;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');

  if p_document is null or jsonb_typeof(p_document) <> 'object' or pg_column_size(p_document) > 4194304
     or (p_document->>'schemaVersion') is distinct from '1'
     or (p_document->>'language') not in ('pt-BR', 'en-US', 'es-ES')
     or jsonb_typeof(p_document->'business') is distinct from 'object'
     or jsonb_typeof(p_document->'theme') is distinct from 'object'
     or jsonb_typeof(p_document->'globals') is distinct from 'object'
     or jsonb_typeof(p_document->'pages') is distinct from 'array'
     or jsonb_array_length(p_document->'pages') not between 1 and 12 then
    raise exception 'invalid document' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_settings is not null and (jsonb_typeof(p_settings) <> 'object' or pg_column_size(p_settings) > 32768) then
    raise exception 'invalid settings' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  select * into proto from public.prototypes p where p.id = p_prototype for update;
  if proto.draft_revision <> p_revision then
    raise exception 'revision conflict' using errcode = 'P0001', hint = 'revision_conflict';
  end if;

  update public.prototypes
     set theme = p_document->'theme',
         globals = jsonb_build_object('header', p_document->'globals'->'header', 'footer', p_document->'globals'->'footer'),
         business = p_document->'business',
         language = p_document->>'language',
         settings = coalesce(p_settings, settings),
         draft_revision = draft_revision + 1
   where id = p_prototype;

  delete from public.prototype_pages where prototype_id = p_prototype and organization_id = proto.organization_id;
  for page in select * from jsonb_array_elements(p_document->'pages') loop
    insert into public.prototype_pages (organization_id, prototype_id, path, title, position, content, seo, revision)
    values (proto.organization_id, p_prototype, page->>'path', page->>'title', pos, page->'root',
            coalesce(page->'seo', '{}'::jsonb), proto.draft_revision + 1);
    pos := pos + 1;
  end loop;

  return proto.draft_revision + 1;
end;
$$;

revoke all on function public.save_prototype_draft(uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.save_prototype_draft(uuid, integer, jsonb, jsonb) to authenticated;

-- Versão manual: snapshot imutável do rascunho salvo.
create or replace function public.create_prototype_version(p_prototype uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  next_number integer;
  version_id uuid;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  perform 1 from public.prototypes p where p.id = p_prototype for update;

  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_document(p_prototype), proto.schema_version, 'manual', auth.uid())
  returning id into version_id;
  update public.prototypes set current_version_id = version_id where id = p_prototype;
  perform app.audit(proto.organization_id, 'prototype.version_created', 'prototype', p_prototype::text,
                    jsonb_build_object('number', next_number));
  return next_number;
end;
$$;

revoke all on function public.create_prototype_version(uuid) from public, anon;
grant execute on function public.create_prototype_version(uuid) to authenticated;

-- =============================================================================
-- 4. Imagens enviadas (Storage) — prototype_assets
-- =============================================================================
-- Caminho: org/{org_id}/prototypes/{prototype_id}/{uuid}.{webp|jpg|png}.
-- Bucket público: os sites são públicos; a escrita é restrita por organização.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-assets', 'site-assets', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.asset_path_ok(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name ~ '^org/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/prototypes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$';
$$;

-- Quem pode escrever no caminho: editor da organização dona do protótipo.
create or replace function app.can_write_asset(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid;
  proto uuid;
begin
  if p_name is null or not app.asset_path_ok(p_name) then
    return false;
  end if;
  org := split_part(p_name, '/', 2)::uuid;
  proto := split_part(p_name, '/', 4)::uuid;
  return app.can_act(org, '{admin,manager,developer}')
    and exists (select 1 from public.prototypes p where p.id = proto and p.organization_id = org and p.deleted_at is null);
end;
$$;

create policy site_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-assets' and app.can_write_asset(name));
create policy site_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-assets' and app.can_write_asset(name));

create table public.prototype_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  storage_path text not null unique check (app.asset_path_ok(storage_path)),
  mime text not null check (mime in ('image/webp', 'image/jpeg', 'image/png')),
  bytes integer not null check (bytes between 1 and 5242880),
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index prototype_assets_proto_idx on public.prototype_assets (organization_id, prototype_id, created_at desc);

alter table public.prototype_assets enable row level security;
alter table public.prototype_assets force row level security;
revoke all on public.prototype_assets from anon, authenticated;
grant all on public.prototype_assets to service_role;
grant select on public.prototype_assets to authenticated;
create policy prototype_assets_select on public.prototype_assets for select to authenticated
  using (app.can_access(organization_id));

-- Registra um arquivo já enviado ao Storage (tipo e tamanho lidos do próprio objeto).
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
  perform app.require_role(org, '{admin,manager,developer}');
  if not exists (select 1 from public.prototypes p where p.id = proto and p.organization_id = org and p.deleted_at is null) then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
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

revoke all on function public.register_prototype_asset(text, integer, integer) from public, anon;
grant execute on function public.register_prototype_asset(text, integer, integer) to authenticated;

-- =============================================================================
-- 5. Integrações tipadas (pixels/analytics): só IDs, nunca código (ADR-010)
-- =============================================================================
create or replace function app.integration_id_ok(p_provider text, p_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_provider
    when 'ga4' then p_id ~ '^G-[A-Z0-9]{4,15}$'
    when 'gtm' then p_id ~ '^GTM-[A-Z0-9]{4,12}$'
    when 'google_ads' then p_id ~ '^AW-[0-9]{6,15}$'
    when 'meta_pixel' then p_id ~ '^[0-9]{8,20}$'
    when 'tiktok_pixel' then p_id ~ '^[A-Z0-9]{10,30}$'
    when 'clarity' then p_id ~ '^[a-z0-9]{6,20}$'
    when 'hotjar' then p_id ~ '^[0-9]{5,12}$'
    else false
  end;
$$;

create table public.prototype_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  provider text not null check (provider in ('ga4', 'gtm', 'google_ads', 'meta_pixel', 'tiktok_pixel', 'clarity', 'hotjar')),
  config jsonb not null check (jsonb_typeof(config) = 'object' and app.integration_id_ok(provider, config->>'id')),
  enabled boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (prototype_id, provider),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create trigger prototype_integrations_updated_at
  before update on public.prototype_integrations
  for each row execute function app.set_updated_at();

alter table public.prototype_integrations enable row level security;
alter table public.prototype_integrations force row level security;
revoke all on public.prototype_integrations from anon, authenticated;
grant all on public.prototype_integrations to service_role;
grant select on public.prototype_integrations to authenticated;
create policy prototype_integrations_select on public.prototype_integrations for select to authenticated
  using (app.can_access(organization_id));

-- p_id null/vazio remove a integração.
create or replace function public.set_prototype_integration(p_prototype uuid, p_provider text, p_id text, p_enabled boolean default true)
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
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  if p_provider not in ('ga4', 'gtm', 'google_ads', 'meta_pixel', 'tiktok_pixel', 'clarity', 'hotjar') then
    raise exception 'invalid provider' using errcode = '22023', hint = 'invalid_integration';
  end if;

  if p_id is null or btrim(p_id) = '' then
    delete from public.prototype_integrations where prototype_id = p_prototype and provider = p_provider;
    perform app.audit(proto.organization_id, 'prototype.integration_removed', 'prototype', p_prototype::text,
                      jsonb_build_object('provider', p_provider));
    return;
  end if;
  if not app.integration_id_ok(p_provider, btrim(p_id)) then
    raise exception 'invalid integration id' using errcode = '22023', hint = 'invalid_integration';
  end if;

  insert into public.prototype_integrations (organization_id, prototype_id, provider, config, enabled, updated_by)
  values (proto.organization_id, p_prototype, p_provider, jsonb_build_object('id', btrim(p_id)), coalesce(p_enabled, true), auth.uid())
  on conflict (prototype_id, provider) do update
    set config = excluded.config, enabled = excluded.enabled, updated_by = excluded.updated_by;
  perform app.audit(proto.organization_id, 'prototype.integration_saved', 'prototype', p_prototype::text,
                    jsonb_build_object('provider', p_provider, 'enabled', coalesce(p_enabled, true)));
end;
$$;

revoke all on function public.set_prototype_integration(uuid, text, text, boolean) from public, anon;
grant execute on function public.set_prototype_integration(uuid, text, text, boolean) to authenticated;

-- =============================================================================
-- 6. Scripts custom: Admin/Dev criam; só Admin ativa; qualquer edição desativa
-- =============================================================================
create table public.prototype_scripts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  placement text not null check (placement in ('head', 'body_end')),
  content text not null check (char_length(content) between 1 and 20000),
  allowed_origins text[] not null default '{}' check (cardinality(allowed_origins) <= 10),
  enabled boolean not null default false,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade,
  check (not enabled or approved_at is not null)
);
create index prototype_scripts_proto_idx on public.prototype_scripts (organization_id, prototype_id, created_at);
create trigger prototype_scripts_updated_at
  before update on public.prototype_scripts
  for each row execute function app.set_updated_at();

alter table public.prototype_scripts enable row level security;
alter table public.prototype_scripts force row level security;
revoke all on public.prototype_scripts from anon, authenticated;
grant all on public.prototype_scripts to service_role;
grant select on public.prototype_scripts to authenticated;
create policy prototype_scripts_select on public.prototype_scripts for select to authenticated
  using (app.can_act(organization_id, '{admin,developer}'));

create or replace function app.origins_ok(p_origins text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(o ~ '^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'), true)
    from unnest(coalesce(p_origins, '{}')) o;
$$;

-- Cria (p_script null) ou altera um script. Qualquer alteração exige nova aprovação.
create or replace function public.save_prototype_script(
  p_prototype uuid,
  p_script uuid,
  p_name text,
  p_placement text,
  p_content text,
  p_origins text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  script_id uuid;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,developer}');
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80
     or p_placement not in ('head', 'body_end')
     or p_content is null or char_length(p_content) not between 1 and 20000
     or cardinality(coalesce(p_origins, '{}')) > 10 or not app.origins_ok(p_origins) then
    raise exception 'invalid script' using errcode = '22023', hint = 'invalid_script';
  end if;

  if p_script is null then
    insert into public.prototype_scripts (organization_id, prototype_id, name, placement, content, allowed_origins, created_by)
    values (proto.organization_id, p_prototype, btrim(p_name), p_placement, p_content, coalesce(p_origins, '{}'), auth.uid())
    returning id into script_id;
  else
    update public.prototype_scripts
       set name = btrim(p_name), placement = p_placement, content = p_content, allowed_origins = coalesce(p_origins, '{}'),
           enabled = false, approved_by = null, approved_at = null
     where id = p_script and prototype_id = p_prototype and organization_id = proto.organization_id
    returning id into script_id;
    if script_id is null then
      raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(proto.organization_id, 'prototype.script_saved', 'prototype_script', script_id::text,
                    jsonb_build_object('prototype_id', p_prototype, 'placement', p_placement,
                                       'bytes', octet_length(p_content), 'origins', coalesce(p_origins, '{}')));
  return script_id;
end;
$$;

-- Ativar exige Admin (aprovação); desativar pode Admin ou Dev.
create or replace function public.set_prototype_script_enabled(p_script uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.prototype_scripts;
begin
  select * into s from public.prototype_scripts where id = p_script for update;
  if not found then
    raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_enabled then
    perform app.require_role(s.organization_id, '{admin}');
    update public.prototype_scripts set enabled = true, approved_by = auth.uid(), approved_at = now() where id = p_script;
  else
    perform app.require_role(s.organization_id, '{admin,developer}');
    update public.prototype_scripts set enabled = false where id = p_script;
  end if;
  perform app.audit(s.organization_id, case when p_enabled then 'prototype.script_approved' else 'prototype.script_disabled' end,
                    'prototype_script', p_script::text, jsonb_build_object('prototype_id', s.prototype_id));
end;
$$;

create or replace function public.delete_prototype_script(p_script uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.prototype_scripts;
begin
  select * into s from public.prototype_scripts where id = p_script;
  if not found then
    raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(s.organization_id, '{admin,developer}');
  delete from public.prototype_scripts where id = p_script;
  perform app.audit(s.organization_id, 'prototype.script_deleted', 'prototype_script', p_script::text,
                    jsonb_build_object('prototype_id', s.prototype_id));
end;
$$;

revoke all on function public.save_prototype_script(uuid, uuid, text, text, text, text[]) from public, anon;
revoke all on function public.set_prototype_script_enabled(uuid, boolean) from public, anon;
revoke all on function public.delete_prototype_script(uuid) from public, anon;
grant execute on function public.save_prototype_script(uuid, uuid, text, text, text, text[]) to authenticated;
grant execute on function public.set_prototype_script_enabled(uuid, boolean) to authenticated;
grant execute on function public.delete_prototype_script(uuid) to authenticated;

revoke all on function app.prototype_document(uuid), app.can_write_asset(text), app.prototype_fill_from_version()
  from public, anon;
grant execute on function app.can_write_asset(text) to authenticated;
