-- =============================================================================
-- Catálogo do cliente: a agência só cadastra ou vê os produtos e serviços se o
-- cliente permitir. Por padrão, não permite.
--
-- Enquanto o site não tem cliente com acesso ativo (fase de protótipo), a
-- agência monta o catálogo normalmente. A partir do momento em que um cliente
-- ativa o painel, o catálogo passa a ser dele: a equipe só acessa com
-- prototypes.catalog_agency_access = true, que só o cliente liga/desliga.
-- O site publicado continua mostrando o catálogo (é público).
-- =============================================================================

alter table public.prototypes add column catalog_agency_access boolean not null default false;

-- A equipe pode mexer no catálogo deste site?
create or replace function app.agency_catalog_ok(proto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.catalog_agency_access from public.prototypes p where p.id = proto), false)
      or not exists (
        select 1 from public.site_clients c
         where c.prototype_id = proto and c.user_id is not null and c.accepted_at is not null and c.revoked_at is null);
$$;
revoke all on function app.agency_catalog_ok(uuid) from public, anon;
grant execute on function app.agency_catalog_ok(uuid) to authenticated;

create or replace function app.can_edit_catalog(org uuid, proto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.prototypes p where p.id = proto and p.organization_id = org and p.deleted_at is null)
     and (app.is_site_client(proto)
          or (app.can_act(org, '{admin,manager,developer}') and app.agency_catalog_ok(proto)));
$$;
revoke all on function app.can_edit_catalog(uuid, uuid) from public, anon;

drop policy catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items for select to authenticated
  using (app.is_site_client(prototype_id) or (app.can_access(organization_id) and app.agency_catalog_ok(prototype_id)));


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
  if org is null or not app.can_edit_catalog(org, p_prototype) then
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
  if item.id is null or not app.can_edit_catalog(item.organization_id, item.prototype_id) then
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
  if org is null or not app.can_edit_catalog(org, p_prototype) then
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


-- Situação do catálogo para a equipe: 'open' (sem cliente ativo), 'allowed'
-- (cliente permitiu) ou 'locked' (cliente não permitiu).
create or replace function public.catalog_agency_status(p_prototype uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from public.prototypes p where p.id = p_prototype and app.can_access(p.organization_id)) then null
    when not exists (
      select 1 from public.site_clients c
       where c.prototype_id = p_prototype and c.user_id is not null and c.accepted_at is not null and c.revoked_at is null) then 'open'
    when (select p.catalog_agency_access from public.prototypes p where p.id = p_prototype) then 'allowed'
    else 'locked' end;
$$;
revoke all on function public.catalog_agency_status(uuid) from public, anon;
grant execute on function public.catalog_agency_status(uuid) to authenticated;

-- O cliente liga ou desliga o acesso da agência ao catálogo.
create or replace function public.set_catalog_agency_access(p_prototype uuid, p_allow boolean)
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
  select * into proto from public.prototypes p where p.id = p_prototype for update;
  if proto.catalog_agency_access = coalesce(p_allow, false) then
    return;
  end if;
  update public.prototypes set catalog_agency_access = coalesce(p_allow, false) where id = p_prototype;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, auth.uid(), 'catalog.agency_access', 'prototype', proto.id::text, jsonb_build_object('allow', coalesce(p_allow, false)));
  perform app.notify(proto.organization_id,
    case when p_allow then 'catalog.access_granted' else 'catalog.access_revoked' end,
    case when p_allow then 'Cliente liberou o catálogo' else 'Cliente fechou o catálogo' end,
    case when p_allow then format('Sua equipe já pode cadastrar produtos e serviços em %s.', proto.name)
         else format('Sua equipe não pode mais ver nem alterar o catálogo de %s.', proto.name) end,
    'prototypes/' || proto.id || '/catalog');
end;
$$;
revoke all on function public.set_catalog_agency_access(uuid, boolean) from public, anon;
grant execute on function public.set_catalog_agency_access(uuid, boolean) to authenticated;

-- Ativação após o pagamento passa a receber a escolha do cliente (padrão: não).
drop function public.client_claim_checkout(uuid, text, text, text, uuid);
create or replace function public.client_claim_checkout(p_prototype uuid, p_session text, p_email text, p_name text, p_user uuid, p_allow_catalog boolean default false)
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

  -- Catálogo: a agência só acessa se o cliente marcou que permite.
  if coalesce(p_allow_catalog, false) then
    update public.prototypes set catalog_agency_access = true where id = proto.id;
  end if;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, p_user, 'site_client.claimed', 'prototype', proto.id::text,
          jsonb_build_object('email', normalized_email, 'new_account', p_user is not null, 'catalog_agency_access', coalesce(p_allow_catalog, false)));
  return proto.id;
end;
$$;
revoke all on function public.client_claim_checkout(uuid, text, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.client_claim_checkout(uuid, text, text, text, uuid, boolean) to service_role;

-- O cliente vê se a agência tem acesso ao catálogo do site dele.
create or replace function public.client_catalog_access(p_prototype uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  return (select p.catalog_agency_access from public.prototypes p where p.id = p_prototype);
end;
$$;
revoke all on function public.client_catalog_access(uuid) from public, anon;
grant execute on function public.client_catalog_access(uuid) to authenticated;
