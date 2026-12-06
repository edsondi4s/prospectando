-- =============================================================================
-- Etapa 6 — Métricas próprias dos sites publicados (sem cookies)
-- 4. Métricas próprias (sem cookies)
-- -----------------------------------------------------------------------------
create table app.site_salts (
  day date primary key,
  salt bytea not null
);
revoke all on app.site_salts from public, anon, authenticated;

create or replace function app.site_salt(p_day date)
returns bytea
language plpgsql
security definer
set search_path = ''
as $$
declare
  s bytea;
begin
  select salt into s from app.site_salts where day = p_day;
  if s is null then
    insert into app.site_salts (day, salt) values (p_day, extensions.gen_random_bytes(32))
    on conflict (day) do nothing;
    select salt into s from app.site_salts where day = p_day;
  end if;
  return s;
end;
$$;

-- Origem do visitante a partir do referer e da UTM.
create or replace function app.classify_source(p_ref text, p_utm text)
returns text
language sql
immutable
set search_path = ''
as $$
  with s as (select lower(coalesce(nullif(btrim(p_utm), ''), nullif(btrim(p_ref), ''), '')) as v)
  select case
    when v = '' then 'direct'
    when v ~ '(^|\.)google\.|^google$|^gads$|^adwords$' then 'google'
    when v ~ 'instagram|^ig$' then 'instagram'
    when v ~ 'facebook|^fb$|^meta$|fb\.me$' then 'facebook'
    when v ~ 'whatsapp|wa\.me$|^wa$' then 'whatsapp'
    when v ~ 'tiktok' then 'tiktok'
    when v ~ 'youtube|youtu\.be$' then 'youtube'
    when v ~ '(^|\.)bing\.|^bing$' then 'bing'
    when v ~ 'linkedin|lnkd\.in$' then 'linkedin'
    when v ~ '^t\.co$|twitter|(^|\.)x\.com$|^x$' then 'x'
    when v ~ 'duckduckgo|yahoo|ecosia|brave' then 'other_search'
    when v ~ '^(email|e-mail|newsletter|mail)$|mail\.' then 'email'
    else left(regexp_replace(v, '^www\.', ''), 60)
  end
  from s;
$$;

create table public.site_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  occurred_at timestamptz not null default now(),
  kind text not null check (kind in ('pageview', 'engagement', 'click', 'conversion')),
  visitor text not null check (visitor ~ '^[0-9a-f]{16}$'),
  path text not null check (char_length(path) between 1 and 300),
  source text check (char_length(source) <= 60),
  referrer_host text check (char_length(referrer_host) <= 253),
  utm_source text check (char_length(utm_source) <= 100),
  utm_medium text check (char_length(utm_medium) <= 100),
  utm_campaign text check (char_length(utm_campaign) <= 100),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  browser text check (char_length(browser) <= 30),
  os text check (char_length(os) <= 30),
  country text check (country ~ '^[A-Z]{2}$'),
  region text check (char_length(region) <= 80),
  city text check (char_length(city) <= 80),
  viewport_w smallint check (viewport_w between 0 and 10000),
  duration_ms integer check (duration_ms between 0 and 86400000),
  scroll_pct smallint check (scroll_pct between 0 and 100),
  x real check (x between 0 and 1),
  y integer check (y between 0 and 100000),
  page_h integer check (page_h between 0 and 100000),
  target text check (char_length(target) <= 120),
  conversion text check (conversion in ('whatsapp', 'phone', 'email', 'form', 'cta', 'map')),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index site_events_proto_time_idx on public.site_events (prototype_id, occurred_at desc);
create index site_events_clicks_idx on public.site_events (prototype_id, path, device, occurred_at desc) where kind = 'click';
create index site_events_visitor_idx on public.site_events (prototype_id, visitor, occurred_at desc);

alter table public.site_events enable row level security;
alter table public.site_events force row level security;
revoke all on public.site_events from anon, authenticated;
grant all on public.site_events to service_role;
grant select on public.site_events to authenticated;
create policy site_events_select on public.site_events for select to authenticated
  using (app.can_access(organization_id));

create or replace function app.clip(p_value text, p_max integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(btrim(p_value), p_max), '');
$$;

-- Ingestão (endpoint do site publicado). O IP e o user agent só entram no hash
-- diário do visitante e não são gravados. Até 25 eventos por chamada e 600 por
-- visitante por hora; o excesso é ignorado.
create or replace function public.track_site_events(p_site uuid, p_ip text, p_ua text, p_ctx jsonb, p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  vis text;
  recent integer;
  e jsonb;
  inserted integer := 0;
  k text;
  conv text;
  ref text;
  usrc text;
begin
  if p_site is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    return 0;
  end if;
  select * into proto from public.prototypes p where p.id = p_site;
  if not found or proto.deleted_at is not null or proto.published_version_id is null then
    return 0;
  end if;
  vis := left(encode(extensions.digest(app.site_salt((now() at time zone 'UTC')::date) || convert_to(coalesce(p_ip, '') || '|' || left(coalesce(p_ua, ''), 400) || '|' || p_site::text, 'UTF8'), 'sha256'), 'hex'), 16);
  select count(*) into recent from public.site_events s
   where s.prototype_id = p_site and s.visitor = vis and s.occurred_at > now() - interval '1 hour';
  if recent >= 600 then
    return 0;
  end if;

  for e in select value from jsonb_array_elements(p_events) limit 25 loop
    if jsonb_typeof(e) <> 'object' then
      continue;
    end if;
    k := e->>'k';
    if k is null or k not in ('pageview', 'engagement', 'click', 'conversion') then
      continue;
    end if;
    conv := case when k = 'conversion' and e->>'c' in ('whatsapp', 'phone', 'email', 'form', 'cta', 'map') then e->>'c' end;
    if k = 'conversion' and conv is null then
      continue;
    end if;
    ref := case when k = 'pageview' then lower(app.clip(e->>'r', 253)) end;
    usrc := case when k = 'pageview' then app.clip(e->>'us', 100) end;
    insert into public.site_events (organization_id, prototype_id, kind, visitor, path, source, referrer_host,
                                    utm_source, utm_medium, utm_campaign, device, browser, os, country, region, city,
                                    viewport_w, duration_ms, scroll_pct, x, y, page_h, target, conversion)
    values (
      proto.organization_id, p_site, k, vis,
      coalesce(app.clip(e->>'p', 300), '/'),
      case when k = 'pageview' then app.classify_source(ref, usrc) end,
      ref, usrc,
      case when k = 'pageview' then app.clip(e->>'um', 100) end,
      case when k = 'pageview' then app.clip(e->>'uc', 100) end,
      case when p_ctx->>'device' in ('mobile', 'tablet', 'desktop') then p_ctx->>'device' end,
      app.clip(p_ctx->>'browser', 30), app.clip(p_ctx->>'os', 30),
      case when upper(p_ctx->>'country') ~ '^[A-Z]{2}$' then upper(p_ctx->>'country') end,
      app.clip(p_ctx->>'region', 80), app.clip(p_ctx->>'city', 80),
      case when (e->>'vw') ~ '^[0-9]{1,5}$' and (e->>'vw')::int <= 10000 then (e->>'vw')::smallint end,
      case when k = 'engagement' and (e->>'d') ~ '^[0-9]{1,8}$' and (e->>'d')::int <= 86400000 then (e->>'d')::int end,
      case when k = 'engagement' and (e->>'s') ~ '^[0-9]{1,3}$' and (e->>'s')::int <= 100 then (e->>'s')::smallint end,
      case when k = 'click' and (e->>'x') ~ '^0(\.[0-9]+)?$|^1(\.0+)?$' then (e->>'x')::real end,
      case when k = 'click' and (e->>'y') ~ '^[0-9]{1,6}$' and (e->>'y')::int <= 100000 then (e->>'y')::int end,
      case when k = 'click' and (e->>'h') ~ '^[0-9]{1,6}$' and (e->>'h')::int <= 100000 then (e->>'h')::int end,
      case when k in ('click', 'conversion') then app.clip(e->>'t', 120) end,
      conv
    );
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$$;
revoke all on function public.track_site_events(uuid, text, text, jsonb, jsonb) from public;
grant execute on function public.track_site_events(uuid, text, text, jsonb, jsonb) to anon, authenticated;

-- Painel de insights de um site (a RLS da tabela se aplica: SECURITY INVOKER).
-- Sessão = visitas do mesmo visitante sem pausa maior que 30 minutos.
create or replace function public.site_insights(p_prototype uuid, p_days integer default 30, p_tz text default 'America/Sao_Paulo')
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  days integer := greatest(1, least(coalesce(p_days, 30), 400));
  t_to timestamptz := now();
  t_from timestamptz := now() - make_interval(days => days);
  p_from timestamptz := now() - make_interval(days => days * 2);
  tz text := case when exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then p_tz else 'America/Sao_Paulo' end;
  result jsonb;
begin
  with ev as (
    select * from public.site_events s
     where s.prototype_id = p_prototype and s.occurred_at >= p_from and s.occurred_at <= t_to
  ),
  pv as (
    select ev.*, ev.occurred_at >= t_from as cur,
           case when lag(ev.occurred_at) over (partition by ev.visitor order by ev.occurred_at) is null
                  or ev.occurred_at - lag(ev.occurred_at) over (partition by ev.visitor order by ev.occurred_at) > interval '30 minutes'
                then 1 else 0 end as starts
      from ev where ev.kind = 'pageview'
  ),
  pv2 as (
    select pv.*, sum(pv.starts) over (partition by pv.visitor order by pv.occurred_at) as sess from pv
  ),
  sessions as (
    select visitor, sess, bool_or(cur) as cur, count(*) as views, min(occurred_at) as started, max(occurred_at) as ended
      from pv2 group by visitor, sess
  ),
  period as (
    select ev.*, ev.occurred_at >= t_from as cur from ev
  ),
  totals as (
    select cur,
           count(distinct visitor) filter (where kind = 'pageview') as visitors,
           count(*) filter (where kind = 'pageview') as pageviews,
           count(*) filter (where kind = 'conversion') as conversions,
           count(distinct visitor) filter (where kind = 'conversion') as converters,
           avg(duration_ms) filter (where kind = 'engagement') as avg_engaged_ms,
           avg(scroll_pct) filter (where kind = 'engagement') as avg_scroll
      from period group by cur
  ),
  sess_totals as (
    select cur, count(*) as sessions, count(*) filter (where views = 1) as bounces from sessions group by cur
  )
  select jsonb_build_object(
    'days', days,
    'tz', tz,
    'live', (select count(distinct s.visitor) from public.site_events s where s.prototype_id = p_prototype and s.occurred_at > now() - interval '5 minutes'),
    'totals', (
      select jsonb_object_agg(case when t.cur then 'current' else 'previous' end, jsonb_build_object(
        'visitors', t.visitors, 'pageviews', t.pageviews, 'conversions', t.conversions, 'converters', t.converters,
        'sessions', coalesce(st.sessions, 0), 'bounces', coalesce(st.bounces, 0),
        'avgEngagedSeconds', round(coalesce(t.avg_engaged_ms, 0) / 1000.0, 1),
        'avgScroll', round(coalesce(t.avg_scroll, 0))))
        from totals t left join sess_totals st on st.cur = t.cur
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'visitors', coalesce(x.visitors, 0), 'pageviews', coalesce(x.pageviews, 0), 'conversions', coalesce(x.conversions, 0)) order by d.day)
        from generate_series(((t_from at time zone tz)::date), ((t_to at time zone tz)::date), interval '1 day') as d(day)
        left join (
          select (occurred_at at time zone tz)::date as day,
                 count(distinct visitor) filter (where kind = 'pageview') as visitors,
                 count(*) filter (where kind = 'pageview') as pageviews,
                 count(*) filter (where kind = 'conversion') as conversions
            from period where cur group by 1
        ) x on x.day = d.day::date
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visitors', visitors, 'paid', paid) order by visitors desc)
        from (select coalesce(source, 'direct') as source, count(distinct visitor) as visitors,
                     bool_or(lower(coalesce(utm_medium, '')) ~ '^(cpc|ppc|paid|ads?|paidsocial|paid_social)$') as paid
                from period where cur and kind = 'pageview' group by 1 order by 2 desc limit 12) s
    ), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('campaign', utm_campaign, 'source', utm_source, 'visitors', visitors) order by visitors desc)
        from (select utm_campaign, max(utm_source) as utm_source, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' and utm_campaign is not null group by 1 order by 3 desc limit 10) c
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'pageviews', pageviews, 'visitors', visitors) order by pageviews desc)
        from (select path, count(*) as pageviews, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' group by 1 order by 2 desc limit 15) p
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', device, 'visitors', visitors) order by visitors desc)
        from (select coalesce(device, 'desktop') as device, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' group by 1) d
    ), '[]'::jsonb),
    'browsers', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'visitors', visitors) order by visitors desc)
        from (select coalesce(browser, 'Outro') as name, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' group by 1 order by 2 desc limit 6) b
    ), '[]'::jsonb),
    'systems', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'visitors', visitors) order by visitors desc)
        from (select coalesce(os, 'Outro') as name, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' group by 1 order by 2 desc limit 6) o
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'region', region, 'country', country, 'visitors', visitors) order by visitors desc)
        from (select city, max(region) as region, max(country) as country, count(distinct visitor) as visitors
                from period where cur and kind = 'pageview' and city is not null group by 1 order by 4 desc limit 10) c
    ), '[]'::jsonb),
    'conversions', coalesce((
      select jsonb_agg(jsonb_build_object('kind', conversion, 'count', n, 'visitors', visitors) order by n desc)
        from (select conversion, count(*) as n, count(distinct visitor) as visitors
                from period where cur and kind = 'conversion' group by 1) c
    ), '[]'::jsonb),
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h, 'pageviews', coalesce(n, 0)) order by h)
        from generate_series(0, 23) as h
        left join (select extract(hour from occurred_at at time zone tz)::int as hr, count(*) as n
                     from period where cur and kind = 'pageview' group by 1) x on x.hr = h
    ), '[]'::jsonb),
    'weekdays', coalesce((
      select jsonb_agg(jsonb_build_object('weekday', w, 'pageviews', coalesce(n, 0)) order by w)
        from generate_series(0, 6) as w
        left join (select extract(dow from occurred_at at time zone tz)::int as wd, count(*) as n
                     from period where cur and kind = 'pageview' group by 1) x on x.wd = w
    ), '[]'::jsonb),
    'clickTargets', coalesce((
      select jsonb_agg(jsonb_build_object('target', target, 'clicks', n) order by n desc)
        from (select target, count(*) as n from period where cur and kind = 'click' and target is not null group by 1 order by 2 desc limit 10) t
    ), '[]'::jsonb),
    'newVisitors', (
      select count(*) from (
        select visitor from period where kind = 'pageview' group by visitor having bool_and(cur)
      ) n
    )
  ) into result;
  return result;
end;
$$;
revoke all on function public.site_insights(uuid, integer, text) from public, anon;
grant execute on function public.site_insights(uuid, integer, text) to authenticated;

-- Mapa de calor: cliques de uma página e tipo de tela + profundidade de rolagem.
create or replace function public.site_heatmap(p_prototype uuid, p_path text, p_device text, p_days integer default 30)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with clicks as (
    select s.x, s.y, s.page_h from public.site_events s
     where s.prototype_id = p_prototype and s.kind = 'click' and s.path = p_path
       and s.device = p_device and s.occurred_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 400)))
       and s.x is not null and s.y is not null
     order by s.occurred_at desc
     limit 5000
  ),
  scroll as (
    select s.scroll_pct from public.site_events s
     where s.prototype_id = p_prototype and s.kind = 'engagement' and s.path = p_path and s.device = p_device
       and s.scroll_pct is not null and s.occurred_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 400)))
  )
  select jsonb_build_object(
    'total', (select count(*) from clicks),
    'pageHeight', (select percentile_disc(0.5) within group (order by page_h) from clicks where page_h > 0),
    'points', coalesce((select jsonb_agg(jsonb_build_array(round(x::numeric, 4), y)) from clicks), '[]'::jsonb),
    'scrollReach', coalesce((
      select jsonb_agg(jsonb_build_object('depth', r.d, 'share', r.share) order by r.d)
        from (select d, round(100.0 * count(*) filter (where scroll_pct >= d) / nullif(count(*), 0)) as share
                from generate_series(0, 100, 10) as d, scroll group by d) r
    ), '[]'::jsonb),
    'sessions', (select count(*) from scroll)
  );
$$;
revoke all on function public.site_heatmap(uuid, text, text, integer) from public, anon;
grant execute on function public.site_heatmap(uuid, text, text, integer) to authenticated;

-- Retenção: eventos por 13 meses; sais antigos apagados (hash irreversível).
create or replace function public.purge_site_analytics()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.site_events where occurred_at < now() - interval '400 days';
  get diagnostics removed = row_count;
  delete from app.site_salts where day < (now() at time zone 'UTC')::date - 1;
  return removed;
end;
$$;
revoke all on function public.purge_site_analytics() from public, anon, authenticated;
grant execute on function public.purge_site_analytics() to service_role;
