-- =============================================================================
-- Landing page do LeadStudio: pixels, scripts e métricas próprias
-- =============================================================================
-- A landing pertence a uma organização escolhida no servidor (variável
-- LANDING_ORG_SLUG). Por isso tudo aqui é só do service_role: o servidor do
-- app confere que o usuário é Admin dessa organização antes de ler ou gravar.
-- Nenhum usuário consegue mexer nisso direto pela API do banco.
--
-- As métricas usam o mesmo formato dos sites publicados (sem cookies, IP só
-- no hash diário). As funções landing_* são geradas a partir das funções dos
-- sites (site_insights, site_heatmap, site_places, track_site_events), para
-- os dois relatórios continuarem iguais.
-- =============================================================================

create table public.landing_settings (
  id boolean primary key default true check (id),
  integrations jsonb not null default '[]'::jsonb check (jsonb_typeof(integrations) = 'array'),
  scripts jsonb not null default '[]'::jsonb check (jsonb_typeof(scripts) = 'array' and pg_column_size(scripts) <= 262144),
  analytics boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.landing_settings enable row level security;
alter table public.landing_settings force row level security;
revoke all on public.landing_settings from public, anon, authenticated;
grant all on public.landing_settings to service_role;

create or replace function public.save_landing_settings(
  p_org uuid, p_actor uuid, p_integrations jsonb, p_scripts jsonb, p_analytics boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_integrations) <> 'array' or jsonb_array_length(p_integrations) > 10
     or jsonb_typeof(p_scripts) <> 'array' or jsonb_array_length(p_scripts) > 10 then
    raise exception 'invalid settings' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  insert into public.landing_settings (id, integrations, scripts, analytics, updated_by, updated_at)
  values (true, p_integrations, p_scripts, coalesce(p_analytics, true), p_actor, now())
  on conflict (id) do update set
    integrations = excluded.integrations, scripts = excluded.scripts, analytics = excluded.analytics,
    updated_by = excluded.updated_by, updated_at = now();
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform app.audit(p_org, 'landing.settings_updated', 'landing', null,
                    jsonb_build_object('integrations', jsonb_array_length(p_integrations),
                                       'scripts', jsonb_array_length(p_scripts), 'analytics', coalesce(p_analytics, true)));
end;
$$;
revoke all on function public.save_landing_settings(uuid, uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_landing_settings(uuid, uuid, jsonb, jsonb, boolean) to service_role;

-- Eventos: mesmas colunas e regras de site_events, sem organização/protótipo.
create table public.landing_events (like public.site_events including defaults including constraints including identity);
alter table public.landing_events drop column organization_id, drop column prototype_id;
alter table public.landing_events add primary key (id);
create index landing_events_time_idx on public.landing_events (occurred_at desc);
create index landing_events_clicks_idx on public.landing_events (path, device, occurred_at desc) where kind = 'click';
create index landing_events_visitor_idx on public.landing_events (visitor, occurred_at desc);
alter table public.landing_events enable row level security;
alter table public.landing_events force row level security;
revoke all on public.landing_events from public, anon, authenticated;
grant all on public.landing_events to service_role;

-- Funções da landing derivadas das dos sites.
do $$
declare
  d text;
begin
  -- Relatório.
  d := pg_get_functiondef('public.site_insights(uuid, integer, text)'::regprocedure);
  d := replace(d, 'public.site_insights(p_prototype uuid, ', 'public.landing_insights(');
  d := regexp_replace(d, '(s\.)?prototype_id = p_prototype\s+and\s+', '', 'g');
  d := replace(d, 'public.site_events', 'public.landing_events');
  if position('p_prototype' in d) > 0 or position('prototype_id' in d) > 0 then
    raise exception 'landing_insights: transformação incompleta';
  end if;
  execute d;

  -- Mapa de calor.
  d := pg_get_functiondef('public.site_heatmap(uuid, text, text, integer)'::regprocedure);
  d := replace(d, 'public.site_heatmap(p_prototype uuid, ', 'public.landing_heatmap(');
  d := regexp_replace(d, '(s\.)?prototype_id = p_prototype\s+and\s+', '', 'g');
  d := replace(d, 'public.site_events', 'public.landing_events');
  if position('p_prototype' in d) > 0 or position('prototype_id' in d) > 0 then
    raise exception 'landing_heatmap: transformação incompleta';
  end if;
  execute d;

  -- Lugares (mapa de visitantes).
  d := pg_get_functiondef('public.site_places(uuid, integer)'::regprocedure);
  d := replace(d, 'public.site_places(p_prototype uuid, ', 'public.landing_places(');
  d := regexp_replace(d, '(s\.)?prototype_id = p_prototype\s+and\s+', '', 'g');
  d := replace(d, 'public.site_events', 'public.landing_events');
  if position('p_prototype' in d) > 0 or position('prototype_id' in d) > 0 then
    raise exception 'landing_places: transformação incompleta';
  end if;
  execute d;

  -- Coleta.
  d := pg_get_functiondef('public.track_site_events(uuid, text, text, jsonb, jsonb)'::regprocedure);
  d := replace(d, 'public.track_site_events(p_site uuid, ', 'public.track_landing_events(');
  d := regexp_replace(d, '\s+proto public\.prototypes;', '');
  d := replace(d, 'p_site is null or ', '');
  d := regexp_replace(d, 'select \* into proto from public\.prototypes p where p\.id = p_site;\s+if not found or proto\.deleted_at is not null or proto\.published_version_id is null then\s+return 0;\s+end if;\s+',
                      'if not coalesce((select ls.analytics from public.landing_settings ls where ls.id), true) then return 0; end if;' || chr(10) || '  ');
  d := replace(d, 'p_site::text', '''landing''');
  d := regexp_replace(d, 's\.prototype_id = p_site and ', '');
  d := replace(d, 'public.site_events (organization_id, prototype_id, kind,', 'public.landing_events (kind,');
  d := replace(d, 'proto.organization_id, p_site, k, vis,', 'k, vis,');
  d := replace(d, 'from public.site_events s', 'from public.landing_events s');
  if position('p_site' in d) > 0 or position('proto' in d) > 0 or position('site_events' in d) > 0 then
    raise exception 'track_landing_events: transformação incompleta';
  end if;
  execute d;
end;
$$;

revoke all on function public.landing_insights(integer, text) from public, anon, authenticated;
revoke all on function public.landing_heatmap(text, text, integer) from public, anon, authenticated;
revoke all on function public.landing_places(integer) from public, anon, authenticated;
revoke all on function public.track_landing_events(text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.landing_insights(integer, text) to service_role;
grant execute on function public.landing_heatmap(text, text, integer) to service_role;
grant execute on function public.landing_places(integer) to service_role;
grant execute on function public.track_landing_events(text, text, jsonb, jsonb) to service_role;

-- Mesma retenção dos sites (13 meses).
create or replace function public.purge_landing_analytics()
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.landing_events where occurred_at < now() - interval '13 months' returning 1)
  select count(*)::integer from d;
$$;
revoke all on function public.purge_landing_analytics() from public, anon, authenticated;
grant execute on function public.purge_landing_analytics() to service_role;
