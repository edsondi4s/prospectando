-- =============================================================================
-- Etapa 3 — Prospecção (quota, histórico, custo), importação transacional,
-- deduplicação e métricas do dashboard.
-- =============================================================================

-- Quota mensal de requisições ao Places, definida pelo operador da plataforma
-- (chaves da plataforma; ADR-009/R-06). Não é editável pela organização.
alter table public.organizations
  add column prospecting_monthly_limit integer not null default 300
    check (prospecting_monthly_limit between 0 and 100000);

-- -----------------------------------------------------------------------------
-- prospecting_searches
-- -----------------------------------------------------------------------------
create table public.prospecting_searches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  provider public.lead_source not null default 'google_places',
  params jsonb not null check (pg_column_size(params) <= 4096),
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed')),
  from_cache boolean not null default false,
  results_count integer check (results_count >= 0),
  imported_count integer not null default 0 check (imported_count >= 0),
  error_code text check (char_length(error_code) <= 64),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organization_id, id),
  foreign key (user_id) references public.profiles (id) on delete set null
);
create index prospecting_searches_org_idx on public.prospecting_searches (organization_id, created_at desc);

-- -----------------------------------------------------------------------------
-- usage_records (append-only; base para quota e custos)
-- -----------------------------------------------------------------------------
create table public.usage_records (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind ~ '^[a-z_]+(\.[a-z_]+)+$'),
  units integer not null check (units >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  reference_id uuid,
  created_at timestamptz not null default now()
);
create index usage_records_org_kind_idx on public.usage_records (organization_id, kind, created_at desc);

create or replace function app.usage_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  raise exception 'usage_records is append-only' using errcode = '42501';
end;
$$;

create trigger usage_records_append_only
  before update or delete on public.usage_records
  for each row execute function app.usage_append_only();

alter table public.prospecting_searches enable row level security;
alter table public.prospecting_searches force row level security;
alter table public.usage_records enable row level security;
alter table public.usage_records force row level security;

revoke all on public.prospecting_searches, public.usage_records from anon, authenticated;
grant all on public.prospecting_searches, public.usage_records to service_role;
grant select on public.prospecting_searches, public.usage_records to authenticated;

create policy prospecting_searches_select on public.prospecting_searches for select to authenticated
  using (app.can_access(organization_id));
create policy usage_records_select on public.usage_records for select to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));

-- Início do mês corrente (UTC) — janela da quota.
create or replace function app.month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'utc') at time zone 'utc';
$$;

create or replace function app.places_units_this_month(p_org uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.units), 0)::int
    from public.usage_records u
   where u.organization_id = p_org and u.kind = 'places.text_search' and u.created_at >= app.month_start();
$$;

-- Situação da quota para a UI.
create or replace function public.prospecting_quota(p_org uuid)
returns table (used integer, monthly_limit integer, resets_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_role(p_org, '{admin,manager,developer,sales}');
  return query
    select app.places_units_this_month(p_org), o.prospecting_monthly_limit, app.month_start() + interval '1 month'
      from public.organizations o where o.id = p_org;
end;
$$;

-- Reserva uma requisição: valida papel e quota (com lock por organização para
-- serializar chamadas concorrentes), registra a busca e o uso. Chamado pelo
-- servidor ANTES da requisição ao provedor. Respostas vindas do cache não consomem quota.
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

  insert into public.prospecting_searches (organization_id, user_id, params, from_cache)
  values (p_org, auth.uid(), coalesce(p_params, '{}'::jsonb), coalesce(p_from_cache, false))
  returning id into new_id;

  if not p_from_cache then
    insert into public.usage_records (organization_id, user_id, kind, units, cost_micros, reference_id)
    values (p_org, auth.uid(), 'places.text_search', 1, p_cost_micros, new_id);
    current_used := current_used + 1;
  end if;

  return query select new_id, current_used, lim;
end;
$$;

-- Conclui a busca (somente o autor; somente a partir de "pending").
create or replace function public.complete_prospecting_search(
  p_search uuid,
  p_status text,
  p_results integer,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_user();
  if p_status not in ('completed', 'failed') then
    raise exception 'invalid status' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  update public.prospecting_searches s
     set status = p_status,
         results_count = case when p_status = 'completed' then greatest(coalesce(p_results, 0), 0) end,
         error_code = left(p_error_code, 64),
         completed_at = now()
   where s.id = p_search and s.user_id = auth.uid() and s.status = 'pending';
  if not found then
    raise exception 'search not found' using errcode = 'P0002', hint = 'not_found';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Deduplicação
-- -----------------------------------------------------------------------------
-- Ordem: place_id → telefone (E.164) → nome normalizado a até ~150 m.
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
     where s.organization_id = p_org and s.provider = 'google_places' and s.external_id = p_place_id;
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

-- Marca, para a prévia da prospecção, quais resultados já existem como lead.
create or replace function public.check_lead_duplicates(p_org uuid, p_items jsonb)
returns table (place_id text, lead_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_role(p_org, '{admin,manager,developer,sales}');
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'invalid items' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  return query
    select i->>'place_id',
           app.find_duplicate_lead(p_org, i->>'place_id', i->>'phone_e164', i->>'name',
             (i->>'latitude')::double precision, (i->>'longitude')::double precision)
      from jsonb_array_elements(p_items) i;
end;
$$;

-- -----------------------------------------------------------------------------
-- Importação transacional de resultados do Places
-- -----------------------------------------------------------------------------
-- Cada item já vem normalizado e pontuado pelo servidor (score versionado, ver
-- packages/core). Restrições das colunas validam formato; dados do Google
-- recebem expiração (R-01) em lead_sources.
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

    insert into public.leads (
      organization_id, name, category, niche, website_url, phone_e164, phone_display, address, city, state,
      latitude, longitude, rating, ratings_count, google_maps_url, source, opportunity_score, score_breakdown,
      score_version, owner_id
    ) values (
      p_org,
      left(btrim(item->>'name'), 200),
      left(item->>'category', 120),
      left(item->>'niche', 80),
      item->>'website_url',
      item->>'phone_e164',
      left(item->>'phone_display', 40),
      left(item->>'address', 400),
      left(item->>'city', 120),
      left(item->>'state', 80),
      (item->>'latitude')::double precision,
      (item->>'longitude')::double precision,
      (item->>'rating')::numeric(2, 1),
      (item->>'ratings_count')::integer,
      item->>'google_maps_url',
      'google_places',
      coalesce((item->>'opportunity_score')::smallint, 0),
      coalesce(item->'score_breakdown', '[]'::jsonb),
      coalesce((item->>'score_version')::smallint, 1),
      case when app.has_role(p_org, '{sales}') then auth.uid() end
    )
    returning id into new_id;

    insert into public.lead_sources (organization_id, lead_id, provider, external_id, raw_payload, expires_at)
    values (p_org, new_id, 'google_places', item->>'place_id', coalesce(item->'raw', '{}'::jsonb), now() + interval '30 days');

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

-- -----------------------------------------------------------------------------
-- Métricas do dashboard (SECURITY INVOKER: a RLS das tabelas se aplica)
-- -----------------------------------------------------------------------------
create or replace function public.dashboard_metrics(p_org uuid, p_days integer default 30)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  since timestamptz;
  result jsonb;
begin
  if not app.can_access(p_org) then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_days not between 7 and 365 then
    raise exception 'invalid range' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  since := date_trunc('day', now()) - make_interval(days => p_days - 1);

  with active as (
    select l.* from public.leads l where l.organization_id = p_org and l.deleted_at is null
  ),
  cards as (
    select c.lead_id, s.kind, s.name, s.position, c.entered_stage_at
      from public.pipeline_cards c
      join public.pipeline_stages s on s.id = c.stage_id
      join active a on a.id = c.lead_id
  )
  select jsonb_build_object(
    'range_days', p_days,
    'totals', jsonb_build_object(
      'leads', (select count(*) from active),
      'new_in_range', (select count(*) from active where created_at >= since),
      'without_website', (select count(*) from active where not has_website),
      'avg_score', (select coalesce(round(avg(opportunity_score)), 0) from active),
      'won', (select count(*) from cards where kind = 'won'),
      'lost', (select count(*) from cards where kind = 'lost'),
      'won_in_range', (select count(*) from cards where kind = 'won' and entered_stage_at >= since)
    ),
    'stages', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'name', s.name, 'count', coalesce(x.n, 0)) order by s.position), '[]'::jsonb)
        from public.pipeline_stages s
        left join (select kind, count(*) n from cards group by kind) x on x.kind = s.kind
       where s.organization_id = p_org
    ),
    'niches', (
      select coalesce(jsonb_agg(jsonb_build_object('niche', n.niche, 'count', n.c) order by n.c desc, n.niche), '[]'::jsonb)
        from (select coalesce(niche, 'Sem nicho') niche, count(*) c from active group by 1 order by 2 desc, 1 limit 8) n
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.dt::date, 'created', coalesce(x.n, 0)) order by d.dt), '[]'::jsonb)
        from generate_series(since, date_trunc('day', now()), interval '1 day') d(dt)
        left join (select date_trunc('day', created_at) dt, count(*) n from active where created_at >= since group by 1) x
          on x.dt = d.dt
    ),
    'sources', (
      select coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'count', s.c) order by s.c desc), '[]'::jsonb)
        from (select source, count(*) c from active group by 1) s
    )
  ) into result;

  return result;
end;
$$;

revoke execute on function public.prospecting_quota(uuid) from public, anon;
revoke execute on function public.begin_prospecting_search(uuid, jsonb, boolean, bigint) from public, anon;
revoke execute on function public.complete_prospecting_search(uuid, text, integer, text) from public, anon;
revoke execute on function public.check_lead_duplicates(uuid, jsonb) from public, anon;
revoke execute on function public.import_places_leads(uuid, uuid, jsonb) from public, anon;
revoke execute on function public.dashboard_metrics(uuid, integer) from public, anon;
grant execute on function public.prospecting_quota(uuid) to authenticated;
grant execute on function public.begin_prospecting_search(uuid, jsonb, boolean, bigint) to authenticated;
grant execute on function public.complete_prospecting_search(uuid, text, integer, text) to authenticated;
grant execute on function public.check_lead_duplicates(uuid, jsonb) to authenticated;
grant execute on function public.import_places_leads(uuid, uuid, jsonb) to authenticated;
grant execute on function public.dashboard_metrics(uuid, integer) to authenticated;
revoke execute on function
  app.find_duplicate_lead(uuid, text, text, text, double precision, double precision),
  app.places_units_this_month(uuid), app.month_start(), app.usage_append_only()
from public, anon, authenticated;
