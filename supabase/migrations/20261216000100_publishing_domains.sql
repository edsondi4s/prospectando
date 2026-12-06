-- =============================================================================
-- Etapa 6 — Publicação e domínios personalizados
-- =============================================================================
-- 1. Publicação: cada protótipo ganha um endereço (subdomínio) e um ponteiro
--    para a versão publicada (snapshot imutável em prototype_versions).
-- 2. Domínios personalizados: o dono prova o controle pelo DNS (registro TXT)
--    e o worker (service_role) marca o domínio como ativo.
-- 3. Métricas próprias sem cookies: o visitante vira um hash diário (sal que
--    troca todo dia e é apagado), nunca o IP. Leitura só pela organização.

-- -----------------------------------------------------------------------------
-- 1. Publicação
-- -----------------------------------------------------------------------------
alter table public.prototypes
  add column site_slug extensions.citext,
  add column published_version_id uuid,
  add column published_at timestamptz;

alter table public.prototypes
  add constraint prototypes_site_slug_format
  check (site_slug is null or site_slug::text ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  add constraint prototypes_published_version_fkey
  foreign key (organization_id, published_version_id)
  references public.prototype_versions (organization_id, id) on delete set null (published_version_id);

create unique index prototypes_site_slug_key on public.prototypes (site_slug) where site_slug is not null;

-- Subdomínios reservados (infraestrutura e termos confusos).
create or replace function app.site_slug_reserved(p_slug text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(p_slug) = any (array['www', 'app', 'api', 'admin', 'painel', 'mail', 'email', 'smtp', 'ftp', 'static', 'assets',
    'cdn', 'status', 'docs', 'help', 'ajuda', 'suporte', 'support', 'login', 'auth', 'dashboard', 'leadstudio', 'ns1', 'ns2', 'test']);
$$;

-- Snapshot publicado: documento + SEO/velocidade + pixels e scripts aprovados
-- no momento da publicação (o que vai ao ar é exatamente o que foi publicado).
create or replace function app.prototype_publish_snapshot(p_prototype uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app.prototype_document(p.id) || jsonb_build_object(
    'settings', p.settings,
    'integrations', coalesce((
      select jsonb_agg(jsonb_build_object('provider', i.provider, 'id', i.config->>'id') order by i.provider)
        from public.prototype_integrations i
       where i.prototype_id = p.id and i.organization_id = p.organization_id and i.enabled
    ), '[]'::jsonb),
    'scripts', coalesce((
      select jsonb_agg(jsonb_build_object('placement', s.placement, 'content', s.content, 'origins', to_jsonb(s.allowed_origins)) order by s.created_at)
        from public.prototype_scripts s
       where s.prototype_id = p.id and s.organization_id = p.organization_id and s.enabled and s.approved_at is not null
    ), '[]'::jsonb)
  )
  from public.prototypes p
  where p.id = p_prototype;
$$;

-- Endereço livre? (para o formulário; não reserva nada)
create or replace function public.site_slug_available(p_slug text, p_prototype uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  if p_slug is null or lower(p_slug) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' or app.site_slug_reserved(p_slug) then
    return false;
  end if;
  return not exists (
    select 1 from public.prototypes p
     where p.site_slug = p_slug::extensions.citext and (p_prototype is null or p.id <> p_prototype)
  );
end;
$$;
revoke all on function public.site_slug_available(text, uuid) from public, anon;
grant execute on function public.site_slug_available(text, uuid) to authenticated;

create or replace function public.publish_prototype(p_prototype uuid, p_slug text)
returns table (version_number integer, site_slug text, published_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  slug text := lower(btrim(coalesce(p_slug, '')));
  next_number integer;
  version_id uuid;
  now_ts timestamptz := now();
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  if slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' or app.site_slug_reserved(slug) then
    raise exception 'invalid slug' using errcode = '22023', hint = 'invalid_slug';
  end if;
  perform 1 from public.prototypes p where p.id = p_prototype for update;
  if exists (select 1 from public.prototypes p where p.site_slug = slug::extensions.citext and p.id <> p_prototype) then
    raise exception 'slug taken' using errcode = '23505', hint = 'slug_taken';
  end if;
  if not exists (select 1 from public.prototype_pages pg where pg.prototype_id = p_prototype and pg.path = '/') then
    raise exception 'home page required' using errcode = '22023', hint = 'home_required';
  end if;

  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_publish_snapshot(p_prototype), proto.schema_version, 'publish', auth.uid())
  returning id into version_id;

  update public.prototypes
     set site_slug = slug, published_version_id = version_id, published_at = now_ts, status = 'published'
   where id = p_prototype;
  perform app.audit(proto.organization_id, 'prototype.published', 'prototype', p_prototype::text,
                    jsonb_build_object('number', next_number, 'slug', slug));
  return query select next_number, slug, now_ts;
end;
$$;
revoke all on function public.publish_prototype(uuid, text) from public, anon;
grant execute on function public.publish_prototype(uuid, text) to authenticated;

-- Tira do ar na hora; o endereço continua reservado para republicar.
create or replace function public.unpublish_prototype(p_prototype uuid)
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
  update public.prototypes set published_version_id = null, published_at = null, status = 'draft' where id = p_prototype;
  perform app.audit(proto.organization_id, 'prototype.unpublished', 'prototype', p_prototype::text, '{}'::jsonb);
end;
$$;
revoke all on function public.unpublish_prototype(uuid) from public, anon;
grant execute on function public.unpublish_prototype(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Domínios personalizados
-- -----------------------------------------------------------------------------
create or replace function app.hostname_ok(p_host text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_host is not null
     and char_length(p_host) between 4 and 253
     and p_host ~ '^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$'
     and p_host !~ '^[0-9.]+$';
$$;

create table public.prototype_domains (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  hostname extensions.citext not null check (app.hostname_ok(hostname::text)),
  status text not null default 'pending' check (status in ('pending', 'verifying', 'active', 'failed')),
  verification_token text not null default encode(extensions.gen_random_bytes(16), 'hex') check (verification_token ~ '^[0-9a-f]{32}$'),
  verified_at timestamptz,
  last_checked_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (hostname),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index prototype_domains_proto_idx on public.prototype_domains (organization_id, prototype_id);
create trigger prototype_domains_updated_at
  before update on public.prototype_domains
  for each row execute function app.set_updated_at();
create trigger prototype_domains_immutable
  before update on public.prototype_domains
  for each row execute function app.prevent_column_change('id', 'organization_id', 'prototype_id', 'hostname', 'verification_token', 'created_at');

alter table public.prototype_domains enable row level security;
alter table public.prototype_domains force row level security;
revoke all on public.prototype_domains from anon, authenticated;
grant all on public.prototype_domains to service_role;
grant select on public.prototype_domains to authenticated;
create policy prototype_domains_select on public.prototype_domains for select to authenticated
  using (app.can_access(organization_id));

create or replace function public.add_prototype_domain(p_prototype uuid, p_hostname text)
returns table (domain_id uuid, hostname text, verification_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  host text := lower(rtrim(btrim(coalesce(p_hostname, '')), '.'));
  row_id uuid;
  token text;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  if not app.hostname_ok(host) then
    raise exception 'invalid hostname' using errcode = '22023', hint = 'invalid_hostname';
  end if;
  if (select count(*) from public.prototype_domains d where d.prototype_id = p_prototype) >= 5 then
    raise exception 'too many domains' using errcode = '54000', hint = 'domain_limit';
  end if;
  if exists (select 1 from public.prototype_domains d where d.hostname = host::extensions.citext) then
    raise exception 'domain taken' using errcode = '23505', hint = 'domain_taken';
  end if;
  insert into public.prototype_domains (organization_id, prototype_id, hostname, created_by)
  values (proto.organization_id, p_prototype, host, auth.uid())
  returning id, prototype_domains.verification_token into row_id, token;
  perform app.audit(proto.organization_id, 'prototype.domain_added', 'prototype', p_prototype::text, jsonb_build_object('hostname', host));
  return query select row_id, host, token;
end;
$$;
revoke all on function public.add_prototype_domain(uuid, text) from public, anon;
grant execute on function public.add_prototype_domain(uuid, text) to authenticated;

create or replace function public.remove_prototype_domain(p_domain uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dom public.prototype_domains;
begin
  select * into dom from public.prototype_domains d where d.id = p_domain;
  if not found then
    raise exception 'domain not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(dom.organization_id, '{admin,manager,developer}');
  delete from public.prototype_domains where id = p_domain;
  perform app.audit(dom.organization_id, 'prototype.domain_removed', 'prototype', dom.prototype_id::text, jsonb_build_object('hostname', dom.hostname::text));
end;
$$;
revoke all on function public.remove_prototype_domain(uuid) from public, anon;
grant execute on function public.remove_prototype_domain(uuid) to authenticated;

-- Pedido de verificação (o worker consulta o DNS e grava o resultado).
create or replace function public.request_domain_check(p_domain uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dom public.prototype_domains;
begin
  select * into dom from public.prototype_domains d where d.id = p_domain;
  if not found then
    raise exception 'domain not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(dom.organization_id, '{admin,manager,developer}');
  update public.prototype_domains set status = case when status = 'active' then 'active' else 'verifying' end where id = p_domain;
end;
$$;
revoke all on function public.request_domain_check(uuid) from public, anon;
grant execute on function public.request_domain_check(uuid) to authenticated;

-- Resultado da consulta ao DNS: só o worker (service_role) grava.
create or replace function public.set_domain_check_result(p_domain uuid, p_ok boolean, p_error text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  dom public.prototype_domains;
  next_status text;
begin
  select * into dom from public.prototype_domains d where d.id = p_domain for update;
  if not found then
    return null;
  end if;
  -- Um domínio ativo só cai depois de falhar com o DNS apontando para outro lugar.
  next_status := case when p_ok then 'active' else 'failed' end;
  update public.prototype_domains
     set status = next_status,
         verified_at = case when p_ok then coalesce(verified_at, now()) else verified_at end,
         last_checked_at = now(),
         last_error = case when p_ok then null else left(p_error, 300) end
   where id = p_domain;
  if p_ok and dom.status <> 'active' then
    perform app.audit(dom.organization_id, 'prototype.domain_verified', 'prototype', dom.prototype_id::text, jsonb_build_object('hostname', dom.hostname::text));
  end if;
  return next_status;
end;
$$;
revoke all on function public.set_domain_check_result(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.set_domain_check_result(uuid, boolean, text) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Leitura pública do site publicado (sem login)
-- -----------------------------------------------------------------------------
-- Por subdomínio (p_slug) ou domínio personalizado ativo (p_host). Retorna só
-- o snapshot publicado, o id do site (para as métricas) e o domínio principal.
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
  select v.snapshot into snap from public.prototype_versions v where v.id = proto.published_version_id and v.organization_id = proto.organization_id;
  select d.hostname::text into primary_host from public.prototype_domains d
   where d.prototype_id = proto.id and d.status = 'active' order by d.verified_at, d.created_at limit 1;
  return jsonb_build_object('siteId', proto.id, 'slug', proto.site_slug::text, 'publishedAt', proto.published_at,
                            'primaryHost', primary_host, 'snapshot', snap);
end;
$$;
revoke all on function public.public_site(text, text) from public;
grant execute on function public.public_site(text, text) to anon, authenticated;

-- Para o TLS sob demanda (ex.: Caddy "ask"): emitir certificado só para domínios ativos.
create or replace function public.domain_is_served(p_host text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.prototype_domains d
      join public.prototypes p on p.id = d.prototype_id
     where d.hostname = lower(p_host)::extensions.citext and d.status = 'active'
       and p.deleted_at is null and p.published_version_id is not null
  );
$$;
revoke all on function public.domain_is_served(text) from public;
grant execute on function public.domain_is_served(text) to anon, authenticated;

