-- 1) Assinatura cancelada de vez: o site sai do ar e volta a ser protótipo.
-- 2) Editor avançado do cliente: com o aceite dele ("por sua conta e risco"),
--    o cliente usa o mesmo editor da agência no próprio site. Scripts, pixels,
--    SEO e domínio da agência continuam só com a equipe.

-- ---------------------------------------------------------------------------
-- 1) Cancelamento tira o site do ar
-- ---------------------------------------------------------------------------
create or replace function app.subscriptions_auto_unpublish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.prototype_id is not null and new.status = 'canceled' and old.status is distinct from 'canceled'
     and not app.site_billing_ok(new.prototype_id) then
    update public.prototypes
       set published_version_id = null, published_at = null, status = 'draft'
     where id = new.prototype_id and published_version_id is not null;
    if found then
      insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
      values (new.organization_id, app.current_actor(), 'prototype.auto_unpublished', 'prototype', new.prototype_id::text,
              jsonb_build_object('subscription', new.id));
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists subscriptions_auto_unpublish on public.subscriptions;
create trigger subscriptions_auto_unpublish after update of status on public.subscriptions
  for each row execute function app.subscriptions_auto_unpublish();

-- Sites com assinatura já cancelada que continuavam marcados como publicados.
update public.prototypes p
   set published_version_id = null, published_at = null, status = 'draft'
 where p.published_version_id is not null
   and p.billing_required
   and exists (select 1 from public.subscriptions s where s.prototype_id = p.id and s.status = 'canceled')
   and not app.site_billing_ok(p.id);

-- ---------------------------------------------------------------------------
-- 2) Editor avançado do cliente
-- ---------------------------------------------------------------------------
alter table public.prototypes
  add column if not exists client_advanced_editor_at timestamptz,
  add column if not exists client_advanced_editor_by uuid references auth.users (id) on delete set null;

create or replace function app.client_advanced_ok(p_prototype uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_site_client(p_prototype)
     and exists (select 1 from public.prototypes p where p.id = p_prototype and p.client_advanced_editor_at is not null);
$$;
revoke all on function app.client_advanced_ok(uuid) from public, anon;
grant execute on function app.client_advanced_ok(uuid) to authenticated;

-- Usado pelo servidor do painel antes de abrir o editor ou buscar fotos.
create or replace function public.client_advanced_editor_ok(p_org uuid, p_prototype uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_prototype is null then exists (
      select 1 from public.prototypes p where p.organization_id = p_org and p.deleted_at is null and app.client_advanced_ok(p.id))
    else exists (
      select 1 from public.prototypes p where p.id = p_prototype and p.organization_id = p_org and app.client_advanced_ok(p.id))
  end;
$$;
revoke all on function public.client_advanced_editor_ok(uuid, uuid) from public, anon;
grant execute on function public.client_advanced_editor_ok(uuid, uuid) to authenticated;

create or replace function public.set_client_advanced_editor(p_prototype uuid, p_enable boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
begin
  perform app.require_user();
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  update public.prototypes
     set client_advanced_editor_at = case when p_enable then coalesce(client_advanced_editor_at, now()) end,
         client_advanced_editor_by = case when p_enable then coalesce(client_advanced_editor_by, auth.uid()) end
   where id = p_prototype;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, auth.uid(), case when p_enable then 'client.advanced_editor_on' else 'client.advanced_editor_off' end,
          'prototype', p_prototype::text, jsonb_build_object('accepted_risk', p_enable));
  if p_enable and proto.client_advanced_editor_at is null then
    perform app.notify(proto.organization_id, 'editor.client_advanced', 'Cliente liberou o editor avançado',
      format('O cliente do site %s passou a usar o editor completo, por conta e risco dele.', proto.name), 'prototypes/' || proto.id);
  end if;
end;
$$;
revoke all on function public.set_client_advanced_editor(uuid, boolean) from public, anon;
grant execute on function public.set_client_advanced_editor(uuid, boolean) to authenticated;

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
  if not app.client_advanced_ok(p_prototype) then
    perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  end if;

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
         settings = case when app.has_role(proto.organization_id, '{admin,manager,developer}') then coalesce(p_settings, settings) else settings end,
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
  if not app.client_advanced_ok(p_prototype) then
    perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  end if;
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

-- Cliente com editor avançado publica o rascunho inteiro (assinatura em dia).
create or replace function public.client_publish_draft(p_prototype uuid)
returns integer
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
  perform app.require_user();
  if not app.client_advanced_ok(p_prototype) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if not app.site_billing_ok(p_prototype) then
    raise exception 'subscription required' using errcode = 'P0001', hint = 'subscription_required';
  end if;
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null for update;
  if not exists (select 1 from public.prototype_pages pg where pg.prototype_id = p_prototype and pg.path = '/') then
    raise exception 'home page required' using errcode = '22023', hint = 'home_required';
  end if;
  slug := coalesce(proto.site_slug::text, app.free_site_slug(p_prototype, proto.name));
  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_publish_snapshot(p_prototype), proto.schema_version, 'publish', auth.uid())
  returning id into version_id;
  update public.prototypes
     set site_slug = slug, published_version_id = version_id, published_at = now(), status = 'published', billing_required = true
   where id = p_prototype;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, auth.uid(), 'prototype.published', 'prototype', p_prototype::text,
          jsonb_build_object('number', next_number, 'slug', slug, 'by', 'client_advanced'));
  return next_number;
end;
$$;
revoke all on function public.client_publish_draft(uuid) from public, anon;
grant execute on function public.client_publish_draft(uuid) to authenticated;
