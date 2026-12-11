-- O site vai para o ar sozinho quando o cliente assina: não depende da agência
-- clicar em "Publicar". O endereço (site_slug) vem do nome do site; se já existir
-- um reservado, ele é mantido. Sites tirados do ar de propósito pela agência não
-- voltam sozinhos em renovações (só no início da assinatura ou quando o cliente
-- conecta um domínio).

create or replace function app.site_slug_from(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(btrim(regexp_replace(lower(extensions.unaccent(coalesce(p_text, ''))), '[^a-z0-9]+', '-', 'g'), '-'), 30);
$$;

create or replace function app.free_site_slug(p_prototype uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text := app.site_slug_from(p_name);
  candidate text;
  i integer := 1;
begin
  if length(base) < 3 or app.site_slug_reserved(base) then
    base := 'site-' || left(replace(p_prototype::text, '-', ''), 6);
  end if;
  base := btrim(base, '-');
  candidate := base;
  while exists (select 1 from public.prototypes p where p.site_slug = candidate::extensions.citext and p.id <> p_prototype) loop
    i := i + 1;
    candidate := btrim(left(base, 36), '-') || '-' || i;
    if i > 50 then
      candidate := btrim(left(base, 30), '-') || '-' || left(replace(extensions.gen_random_uuid()::text, '-', ''), 6);
      exit;
    end if;
  end loop;
  return candidate;
end;
$$;
revoke all on function app.free_site_slug(uuid, text) from public, anon, authenticated;

-- Publica a versão atual do rascunho, sem checar papel (só chamada por gatilhos
-- e funções que já autorizaram). Não faz nada se já estiver no ar.
create or replace function app.auto_publish_site(p_prototype uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  slug text;
  next_number integer;
  version_id uuid;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null for update;
  if not found or proto.published_version_id is not null then
    return false;
  end if;
  if not app.site_billing_ok(p_prototype) then
    return false;
  end if;
  if not exists (select 1 from public.prototype_pages pg where pg.prototype_id = p_prototype and pg.path = '/') then
    return false;
  end if;
  slug := coalesce(proto.site_slug::text, app.free_site_slug(p_prototype, proto.name));

  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_publish_snapshot(p_prototype), proto.schema_version, 'publish', null)
  returning id into version_id;

  update public.prototypes
     set site_slug = slug, published_version_id = version_id, published_at = now(), status = 'published', billing_required = true
   where id = p_prototype;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, null, 'prototype.published', 'prototype', p_prototype::text,
          jsonb_build_object('number', next_number, 'slug', slug, 'auto', true));
  return true;
end;
$$;
revoke all on function app.auto_publish_site(uuid) from public, anon, authenticated;

create or replace function app.subscriptions_auto_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.prototype_id is not null
     and new.status in ('active', 'trialing')
     and (tg_op = 'INSERT' or (old.status not in ('active', 'trialing') and old.activated_at is null)) then
    begin
      perform app.auto_publish_site(new.prototype_id);
    exception when others then
      -- Publicar é um bônus: nunca derruba a sincronização do pagamento.
      raise warning 'auto publish failed for %: %', new.prototype_id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists subscriptions_auto_publish on public.subscriptions;
create trigger subscriptions_auto_publish after insert or update of status on public.subscriptions
  for each row execute function app.subscriptions_auto_publish();

-- O cliente que conecta um domínio com a assinatura em dia também põe o site no ar.
create or replace function public.client_add_domain(p_prototype uuid, p_hostname text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  host text := lower(rtrim(btrim(coalesce(p_hostname, '')), '.'));
  row_id uuid;
begin
  perform app.require_user();
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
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
  returning id into row_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, auth.uid(), 'prototype.domain_added', 'prototype', p_prototype::text, jsonb_build_object('hostname', host, 'by', 'client'));
  perform app.notify(proto.organization_id, 'domain.client_added', 'Cliente adicionou um domínio',
    format('%s foi adicionado ao site %s. Falta configurar o DNS.', host, proto.name), 'prototypes/' || proto.id);
  perform app.auto_publish_site(p_prototype);
  return row_id;
end;
$$;

-- Sites já assinados que nunca foram publicados (nem tirados do ar pela agência).
do $$
declare
  r record;
begin
  for r in
    select distinct p.id
      from public.prototypes p
      join public.subscriptions s on s.prototype_id = p.id and s.status in ('active', 'trialing')
     where p.deleted_at is null
       and p.published_version_id is null
       and not exists (select 1 from public.audit_logs a where a.entity_id = p.id::text and a.action = 'prototype.unpublished')
  loop
    begin
      perform app.auto_publish_site(r.id);
    exception when others then
      raise warning 'auto publish backfill failed for %: %', r.id, sqlerrm;
    end;
  end loop;
end;
$$;
