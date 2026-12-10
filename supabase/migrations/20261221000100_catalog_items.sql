-- =============================================================================
-- Catálogo de produtos e serviços do site
--
-- Os itens ficam fora do documento do site: o editor só escolhe o visual da
-- seção "catálogo", e o cadastro é feito por formulário (equipe e, depois, o
-- próprio cliente). O site publicado e a prévia compartilhada leem os itens
-- visíveis na hora, sem precisar publicar de novo.
-- =============================================================================

create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  category text not null default '' check (char_length(category) <= 40),
  summary text not null check (char_length(btrim(summary)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  price text not null default '' check (char_length(price) <= 40),
  image_asset_id uuid,
  visible boolean not null default true,
  position integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade,
  foreign key (organization_id, image_asset_id) references public.prototype_assets (organization_id, id) on delete set null (image_asset_id)
);
create index catalog_items_proto_idx on public.catalog_items (organization_id, prototype_id, position);
create index catalog_items_asset_idx on public.catalog_items (organization_id, image_asset_id) where image_asset_id is not null;

create trigger catalog_items_updated_at
  before update on public.catalog_items
  for each row execute function app.set_updated_at();

alter table public.catalog_items enable row level security;
alter table public.catalog_items force row level security;
revoke all on public.catalog_items from anon, authenticated;
grant all on public.catalog_items to service_role;
grant select on public.catalog_items to authenticated;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using (app.can_access(organization_id));

-- Quem pode alterar o conteúdo do site (catálogo). A Etapa do painel do
-- cliente amplia esta função para o cliente com acesso ao próprio site.
create or replace function app.can_edit_site_content(org uuid, proto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.can_act(org, '{admin,manager,developer}')
     and exists (select 1 from public.prototypes p where p.id = proto and p.organization_id = org and p.deleted_at is null);
$$;
revoke all on function app.can_edit_site_content(uuid, uuid) from public;

-- Itens visíveis no formato lido pelo site (sem ids internos além do da foto).
create or replace function app.catalog_json(org uuid, proto uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', c.name, 'category', c.category, 'summary', c.summary, 'description', c.description, 'price', c.price,
           'image', case when a.id is null then null else jsonb_build_object('assetId', a.id, 'path', a.storage_path, 'width', a.width, 'height', a.height) end
         ) order by c.position, c.created_at), '[]'::jsonb)
    from (select * from public.catalog_items ci
           where ci.organization_id = org and ci.prototype_id = proto and ci.visible
           order by ci.position, ci.created_at limit 100) c
    left join public.prototype_assets a on a.id = c.image_asset_id and a.organization_id = org and a.prototype_id = proto;
$$;
revoke all on function app.catalog_json(uuid, uuid) from public;

-- Cria ou atualiza um item (até 100 por site). A foto precisa ser deste site.
create or replace function public.save_catalog_item(
  p_prototype uuid, p_item uuid, p_name text, p_category text, p_summary text,
  p_description text, p_price text, p_image_asset uuid, p_visible boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  item_id uuid;
begin
  select p.organization_id into org from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if org is null or not app.can_edit_site_content(org, p_prototype) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_image_asset is not null and not exists (
    select 1 from public.prototype_assets a where a.id = p_image_asset and a.organization_id = org and a.prototype_id = p_prototype
  ) then
    raise exception 'asset not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_item is null then
    if (select count(*) from public.catalog_items c where c.organization_id = org and c.prototype_id = p_prototype) >= 100 then
      raise exception 'limit' using errcode = '23514', hint = 'limit_reached';
    end if;
    insert into public.catalog_items (organization_id, prototype_id, name, category, summary, description, price, image_asset_id, visible, position, created_by)
    values (org, p_prototype, btrim(p_name), btrim(coalesce(p_category, '')), btrim(p_summary), btrim(coalesce(p_description, '')),
            btrim(coalesce(p_price, '')), p_image_asset, coalesce(p_visible, true),
            coalesce((select max(c.position) + 1 from public.catalog_items c where c.organization_id = org and c.prototype_id = p_prototype), 0),
            auth.uid())
    returning id into item_id;
  else
    update public.catalog_items
       set name = btrim(p_name), category = btrim(coalesce(p_category, '')), summary = btrim(p_summary),
           description = btrim(coalesce(p_description, '')), price = btrim(coalesce(p_price, '')),
           image_asset_id = p_image_asset, visible = coalesce(p_visible, true)
     where id = p_item and organization_id = org and prototype_id = p_prototype
    returning id into item_id;
    if item_id is null then
      raise exception 'item not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(org, 'catalog.item_saved', 'catalog_item', item_id::text, jsonb_build_object('prototype_id', p_prototype));
  return item_id;
end;
$$;
revoke all on function public.save_catalog_item(uuid, uuid, text, text, text, text, text, uuid, boolean) from public, anon;
grant execute on function public.save_catalog_item(uuid, uuid, text, text, text, text, text, uuid, boolean) to authenticated;

create or replace function public.delete_catalog_item(p_item uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item public.catalog_items;
begin
  select * into item from public.catalog_items c where c.id = p_item;
  if item.id is null or not app.can_edit_site_content(item.organization_id, item.prototype_id) then
    raise exception 'item not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.catalog_items where id = item.id;
  perform app.audit(item.organization_id, 'catalog.item_deleted', 'catalog_item', item.id::text, jsonb_build_object('prototype_id', item.prototype_id, 'name', item.name));
end;
$$;
revoke all on function public.delete_catalog_item(uuid) from public, anon;
grant execute on function public.delete_catalog_item(uuid) to authenticated;

-- Nova ordem: os ids na ordem desejada (ids de outros sites são ignorados).
create or replace function public.reorder_catalog_items(p_prototype uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select p.organization_id into org from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if org is null or not app.can_edit_site_content(org, p_prototype) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 100 then
    raise exception 'too many' using errcode = '22023', hint = 'invalid_input';
  end if;
  update public.catalog_items c
     set position = o.ord
    from unnest(p_ids) with ordinality as o(id, ord)
   where c.id = o.id and c.organization_id = org and c.prototype_id = p_prototype;
end;
$$;
revoke all on function public.reorder_catalog_items(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_catalog_items(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Site publicado e prévia compartilhada passam a trazer o catálogo.
-- -----------------------------------------------------------------------------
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
                            'primaryHost', primary_host, 'snapshot', snap,
                            'catalog', app.catalog_json(proto.organization_id, proto.id));
end;
$$;
revoke all on function public.public_site(text, text) from public;
grant execute on function public.public_site(text, text) to anon, authenticated;


create or replace function public.get_shared_prototype(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.prototype_share_links;
  proto public.prototypes;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into link from public.prototype_share_links l
   where l.token_hash = extensions.digest(p_token, 'sha256')
     and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())
   for update;
  if not found then
    return null;
  end if;
  select * into proto from public.prototypes p
   where p.id = link.prototype_id and p.organization_id = link.organization_id and p.deleted_at is null;
  if not found then
    return null;
  end if;

  update public.prototype_share_links
     set view_count = view_count + 1, last_viewed_at = now()
   where id = link.id;
  -- Primeira visualização vira atividade do lead (o vendedor vê que o cliente abriu).
  if link.view_count = 0 and proto.lead_id is not null then
    insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
    values (proto.organization_id, proto.lead_id, null, 'prototype_viewed',
            jsonb_build_object('prototype_id', proto.id, 'link_id', link.id));
  end if;

  return jsonb_build_object(
    'name', proto.name,
    'theme', proto.theme,
    'performance', case when jsonb_typeof(proto.settings->'performance') = 'object' then proto.settings->'performance' else '{}'::jsonb end,
    'globals', proto.globals,
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', pg.path, 'title', pg.title, 'seo', pg.seo, 'content', pg.content) order by pg.position)
        from public.prototype_pages pg
       where pg.prototype_id = proto.id and pg.organization_id = proto.organization_id
    ), '[]'::jsonb),
    'catalog', app.catalog_json(proto.organization_id, proto.id)
  );
end;
$$;

revoke all on function public.get_shared_prototype(text) from public;
grant execute on function public.get_shared_prototype(text) to anon, authenticated;
