-- Globo de acessos: coordenadas aproximadas (cidade) nas métricas dos sites.
-- Vêm da hospedagem (cabeçalhos de geolocalização por IP), arredondadas a
-- 0,1° (~11 km); o IP continua não sendo gravado.

alter table public.site_events
  add column lat real check (lat between -90 and 90),
  add column lon real check (lon between -180 and 180);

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
                                    utm_source, utm_medium, utm_campaign, device, browser, os, country, region, city, lat, lon,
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
      -- Coordenadas aproximadas (cidade, ~11 km): arredondadas aqui, nunca o ponto exato.
      case when (p_ctx->>'lat') ~ '^-?[0-9]{1,2}(\.[0-9]+)?$' and abs((p_ctx->>'lat')::numeric) <= 90 then round((p_ctx->>'lat')::numeric, 1)::real end,
      case when (p_ctx->>'lon') ~ '^-?[0-9]{1,3}(\.[0-9]+)?$' and abs((p_ctx->>'lon')::numeric) <= 180 then round((p_ctx->>'lon')::numeric, 1)::real end,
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

-- Acessos por local (globo do painel). SECURITY INVOKER: a RLS da tabela se aplica.
create or replace function public.site_places(p_prototype uuid, p_days integer default 30)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with period as (
    select visitor, country, region, city, lat, lon, occurred_at
      from public.site_events
     where prototype_id = p_prototype
       and kind = 'pageview'
       and occurred_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 400)))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'lat', lat, 'lon', lon, 'country', country, 'region', region, 'city', city,
           'visitors', visitors, 'live', live) order by visitors desc), '[]'::jsonb)
    from (
      select round(lat::numeric, 1)::real as lat, round(lon::numeric, 1)::real as lon,
             max(country) as country, max(region) as region, max(city) as city,
             count(distinct visitor) as visitors,
             count(distinct visitor) filter (where occurred_at > now() - interval '5 minutes') as live
        from period
       group by 1, 2, case when lat is null then country end, case when lat is null then region end
       order by 6 desc
       limit 300
    ) p
   where p.lat is not null or p.country is not null;
$$;
revoke all on function public.site_places(uuid, integer) from public, anon;
grant execute on function public.site_places(uuid, integer) to authenticated;
