-- =============================================================================
-- Prospecção via OpenStreetMap (2/2).
-- A busca passa a usar dados abertos do OSM (Overpass/Nominatim) em vez do
-- Google Places (ADR-011 revisada):
--   - novas buscas e leads importados registram o provedor 'openstreetmap';
--   - uso registrado como 'osm.search' (custo 0); a quota mensal continua valendo
--     como proteção de uso justo das instâncias públicas;
--   - dados do OSM (ODbL) não têm expiração obrigatória: lead_sources.expires_at nulo;
--   - e-mail do estabelecimento passa a ser importado quando válido.
-- Leads antigos do Google Places continuam válidos (valor do enum mantido).
-- =============================================================================

alter table public.prospecting_searches alter column provider set default 'openstreetmap';

-- Quota: conta buscas dos dois provedores no mês corrente.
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
     and u.created_at >= app.month_start();
$$;

create or replace function public.begin_prospecting_search(
  p_org uuid,
  p_params jsonb,
  p_from_cache boolean,
  p_cost_micros bigint
)
returns table (search_id uuid, used integer, monthly_limit integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer;
  current_used integer;
  new_id uuid;
begin
  perform app.require_role(p_org, '{admin,manager,sales}');
  if p_cost_micros is null or p_cost_micros < 0 or p_cost_micros > 1000000 then
    raise exception 'invalid cost' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  select o.prospecting_monthly_limit into lim from public.organizations o where o.id = p_org for update;
  current_used := app.places_units_this_month(p_org);

  if not p_from_cache and current_used >= lim then
    raise exception 'monthly prospecting quota exceeded' using errcode = 'P0001', hint = 'quota_exceeded';
  end if;

  insert into public.prospecting_searches (organization_id, user_id, provider, params, from_cache)
  values (p_org, auth.uid(), 'openstreetmap', coalesce(p_params, '{}'::jsonb), coalesce(p_from_cache, false))
  returning id into new_id;

  if not p_from_cache then
    insert into public.usage_records (organization_id, user_id, kind, units, cost_micros, reference_id)
    values (p_org, auth.uid(), 'osm.search', 1, p_cost_micros, new_id);
    current_used := current_used + 1;
  end if;

  return query select new_id, current_used, lim;
end;
$$;

-- Deduplicação: o identificador externo (ex.: "node/123") vale para qualquer provedor.
create or replace function app.find_duplicate_lead(
  p_org uuid,
  p_place_id text,
  p_phone text,
  p_name text,
  p_lat double precision,
  p_lng double precision
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  found_id uuid;
  norm text := app.normalize_text(p_name);
begin
  if p_place_id is not null then
    select s.lead_id into found_id from public.lead_sources s
     where s.organization_id = p_org and s.external_id = p_place_id
     limit 1;
    if found_id is not null then return found_id; end if;
  end if;

  if p_phone is not null then
    select l.id into found_id from public.leads l
     where l.organization_id = p_org and l.phone_e164 = p_phone and l.deleted_at is null
     limit 1;
    if found_id is not null then return found_id; end if;
  end if;

  if norm is not null and p_lat is not null and p_lng is not null then
    -- ~0,00135° de latitude ≈ 150 m; longitude corrigida pelo cosseno da latitude.
    select l.id into found_id from public.leads l
     where l.organization_id = p_org
       and l.deleted_at is null
       and l.normalized_name = norm
       and l.latitude between p_lat - 0.00135 and p_lat + 0.00135
       and l.longitude between p_lng - 0.00135 / greatest(cos(radians(p_lat)), 0.01)
                           and p_lng + 0.00135 / greatest(cos(radians(p_lat)), 0.01)
     limit 1;
  end if;
  return found_id;
end;
$$;

-- Importação transacional de resultados da prospecção (OpenStreetMap).
-- O nome da função é mantido por compatibilidade com o app.
create or replace function public.import_places_leads(p_org uuid, p_search uuid, p_items jsonb)
returns table (place_id text, lead_id uuid, status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  dup uuid;
  new_id uuid;
  created integer := 0;
  item_email text;
begin
  perform app.require_role(p_org, '{admin,manager,sales}');
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 60 then
    raise exception 'invalid items' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_search is not null and not exists (
    select 1 from public.prospecting_searches s where s.id = p_search and s.organization_id = p_org
  ) then
    raise exception 'search not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    if coalesce(item->>'place_id', '') = '' or coalesce(btrim(item->>'name'), '') = '' then
      raise exception 'invalid item' using errcode = '22023', hint = 'invalid_metadata';
    end if;

    dup := app.find_duplicate_lead(p_org, item->>'place_id', item->>'phone_e164', item->>'name',
      (item->>'latitude')::double precision, (item->>'longitude')::double precision);

    if dup is not null then
      place_id := item->>'place_id'; lead_id := dup; status := 'duplicate';
      return next;
      continue;
    end if;

    -- E-mail inválido é descartado em vez de abortar a importação inteira.
    item_email := lower(btrim(item->>'email'));
    if item_email is null or char_length(item_email) > 254 or item_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      item_email := null;
    end if;

    insert into public.leads (
      organization_id, name, category, niche, website_url, phone_e164, phone_display, email, address, city, state,
      latitude, longitude, source, opportunity_score, score_breakdown, score_version, owner_id
    ) values (
      p_org,
      left(btrim(item->>'name'), 200),
      left(item->>'category', 120),
      left(item->>'niche', 80),
      item->>'website_url',
      item->>'phone_e164',
      left(item->>'phone_display', 40),
      item_email,
      left(item->>'address', 400),
      left(item->>'city', 120),
      left(item->>'state', 80),
      (item->>'latitude')::double precision,
      (item->>'longitude')::double precision,
      'openstreetmap',
      coalesce((item->>'opportunity_score')::smallint, 0),
      coalesce(item->'score_breakdown', '[]'::jsonb),
      coalesce((item->>'score_version')::smallint, 2),
      case when app.has_role(p_org, '{sales}') then auth.uid() end
    )
    returning id into new_id;

    insert into public.lead_sources (organization_id, lead_id, provider, external_id, raw_payload, expires_at)
    values (p_org, new_id, 'openstreetmap', item->>'place_id', coalesce(item->'raw', '{}'::jsonb), null);

    created := created + 1;
    place_id := item->>'place_id'; lead_id := new_id; status := 'created';
    return next;
  end loop;

  if p_search is not null then
    update public.prospecting_searches s set imported_count = s.imported_count + created where s.id = p_search;
  end if;
  if created > 0 then
    perform app.audit(p_org, 'leads.imported', 'prospecting_search', p_search::text,
      jsonb_build_object('created', created, 'received', jsonb_array_length(p_items)));
  end if;
end;
$$;
