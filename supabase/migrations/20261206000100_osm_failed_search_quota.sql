-- Buscas no OpenStreetMap que falharam (servidor público sobrecarregado, timeout)
-- não consomem a quota mensal: a falha é do provedor, não do usuário.
-- usage_records continua append-only; o desconto é feito na contagem.
create or replace function app.places_units_this_month(p_org uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.units), 0)::int
    from public.usage_records u
   where u.organization_id = p_org
     and u.kind in ('places.text_search', 'osm.search')
     and u.created_at >= app.month_start()
     and not (
       u.kind = 'osm.search'
       and exists (
         select 1 from public.prospecting_searches s
          where s.id = u.reference_id and s.organization_id = p_org and s.status = 'failed'
       )
     );
$$;
