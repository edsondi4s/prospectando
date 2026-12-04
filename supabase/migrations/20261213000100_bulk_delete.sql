-- Exclusão em lote: vários leads (com os sites deles) ou vários protótipos de
-- uma vez. Mesmas regras da exclusão individual: só Admin/Gerente, só dentro
-- da organização, auditoria por item e devolução dos caminhos das imagens no
-- Storage para o app removê-las. No máximo 100 itens por chamada.

-- Leads ------------------------------------------------------------------------------
create or replace function public.delete_leads(p_org uuid, p_leads uuid[])
returns table (leads integer, prototypes integer, asset_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  removed_leads integer;
  removed_protos integer;
  paths text[];
  item record;
begin
  perform app.require_role(p_org, '{admin,manager}');
  if p_leads is null or cardinality(p_leads) = 0 then
    return query select 0, 0, '{}'::text[];
    return;
  end if;
  if cardinality(p_leads) > 100 then
    raise exception 'too many items' using errcode = '22023', hint = 'too_many';
  end if;

  -- Só leads da organização (ids de outra organização são ignorados).
  select coalesce(array_agg(l.id), '{}') into ids
    from (select l.id from public.leads l
           where l.organization_id = p_org and l.id = any(p_leads)
           order by l.id for update) l;
  if cardinality(ids) = 0 then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  select coalesce(array_agg(a.storage_path), '{}') into paths
    from public.prototype_assets a
    join public.prototypes p on p.id = a.prototype_id and p.organization_id = a.organization_id
   where p.organization_id = p_org and p.lead_id = any(ids);

  -- Auditoria por lead (sem o nome: dado de terceiro), com a contagem de sites.
  for item in
    select l.id, (select count(*)::int from public.prototypes p where p.organization_id = p_org and p.lead_id = l.id) as sites
      from unnest(ids) as l(id)
  loop
    perform app.audit(p_org, 'lead.deleted', 'lead', item.id::text, jsonb_build_object('prototypes', item.sites, 'bulk', true));
  end loop;

  delete from public.prototypes p where p.organization_id = p_org and p.lead_id = any(ids);
  get diagnostics removed_protos = row_count;
  delete from public.leads l where l.organization_id = p_org and l.id = any(ids);
  get diagnostics removed_leads = row_count;

  return query select removed_leads, removed_protos, paths;
end;
$$;

revoke all on function public.delete_leads(uuid, uuid[]) from public, anon;
grant execute on function public.delete_leads(uuid, uuid[]) to authenticated;

-- Protótipos -------------------------------------------------------------------------
-- Remove o site com páginas, versões, links, imagens, integrações e scripts
-- (em cascata). O lead continua; gerações antigas ficam sem o vínculo.
create or replace function public.delete_prototypes(p_org uuid, p_prototypes uuid[])
returns table (prototypes integer, asset_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  removed integer;
  paths text[];
  pid uuid;
begin
  perform app.require_role(p_org, '{admin,manager}');
  if p_prototypes is null or cardinality(p_prototypes) = 0 then
    return query select 0, '{}'::text[];
    return;
  end if;
  if cardinality(p_prototypes) > 100 then
    raise exception 'too many items' using errcode = '22023', hint = 'too_many';
  end if;

  select coalesce(array_agg(p.id), '{}') into ids
    from (select p.id from public.prototypes p
           where p.organization_id = p_org and p.id = any(p_prototypes)
           order by p.id for update) p;
  if cardinality(ids) = 0 then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  select coalesce(array_agg(a.storage_path), '{}') into paths
    from public.prototype_assets a
   where a.organization_id = p_org and a.prototype_id = any(ids);

  foreach pid in array ids loop
    perform app.audit(p_org, 'prototype.deleted', 'prototype', pid::text, '{}'::jsonb);
  end loop;

  delete from public.prototypes p where p.organization_id = p_org and p.id = any(ids);
  get diagnostics removed = row_count;
  return query select removed, paths;
end;
$$;

revoke all on function public.delete_prototypes(uuid, uuid[]) from public, anon;
grant execute on function public.delete_prototypes(uuid, uuid[]) to authenticated;
