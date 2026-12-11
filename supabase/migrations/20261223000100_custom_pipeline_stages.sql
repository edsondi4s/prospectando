-- Etapas do pipeline personalizáveis: a equipe cria, renomeia, reordena e exclui
-- etapas na própria página do pipeline. Só "Novo lead" (kind = 'new') é fixa,
-- porque todo lead novo entra nela. Etapas criadas pela equipe não têm `kind`
-- (as automações só movem leads para etapas de sistema que ainda existam).

alter table public.pipeline_stages alter column kind drop not null;

-- Organizações novas começam só com "Novo lead".
create or replace function app.seed_pipeline_stages(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.pipeline_stages (organization_id, kind, name, position, color)
  values (p_org, 'new', 'Novo lead', 1, 'neutral')
  on conflict (organization_id, kind) do nothing;
$$;

-- Organizações existentes: remove as etapas padrão vazias (as que têm leads ficam,
-- e a equipe decide para onde movê-los ao excluir).
delete from public.pipeline_stages s
 where s.kind is distinct from 'new'
   and not exists (select 1 from public.pipeline_cards c where c.stage_id = s.id);

with ordered as (
  select id, row_number() over (partition by organization_id order by (kind = 'new') desc, position, created_at) rn
    from public.pipeline_stages
)
update public.pipeline_stages s set position = o.rn from ordered o where o.id = s.id;

-- Criar etapa ---------------------------------------------------------------------
create or replace function public.create_pipeline_stage(p_org uuid, p_name text, p_color text default 'neutral')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
  clean text := btrim(coalesce(p_name, ''));
begin
  if not app.can_act(p_org, '{admin}') then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if char_length(clean) not between 1 and 40 then
    raise exception 'invalid name' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if (select count(*) from public.pipeline_stages where organization_id = p_org) >= 20 then
    raise exception 'too many stages' using errcode = '22023', hint = 'stage_limit';
  end if;
  insert into public.pipeline_stages (organization_id, kind, name, position, color)
  values (p_org, null, clean,
          coalesce((select max(position) from public.pipeline_stages where organization_id = p_org), 0) + 1,
          coalesce(nullif(p_color, ''), 'neutral'))
  returning id into new_id;
  perform app.audit(p_org, 'pipeline.stage_created', 'pipeline_stage', new_id::text, jsonb_build_object('name', clean));
  return new_id;
end;
$$;

-- Excluir etapa (os leads dela vão para `p_target`) --------------------------------
create or replace function public.delete_pipeline_stage(p_stage uuid, p_target uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  stage public.pipeline_stages;
  target public.pipeline_stages;
  moved integer;
  base numeric;
  card record;
begin
  select * into stage from public.pipeline_stages where id = p_stage for update;
  if not found or not app.can_act(stage.organization_id, '{admin}') then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if stage.kind = 'new' then
    raise exception 'protected stage' using errcode = '22023', hint = 'protected_stage';
  end if;

  if exists (select 1 from public.pipeline_cards where stage_id = stage.id) then
    select * into target from public.pipeline_stages
     where id = p_target and organization_id = stage.organization_id and id <> stage.id;
    if not found then
      raise exception 'target required' using errcode = '22023', hint = 'target_required';
    end if;
    base := coalesce((select max(position) from public.pipeline_cards where stage_id = target.id), 0);
    moved := 0;
    for card in select c.id, c.lead_id from public.pipeline_cards c where c.stage_id = stage.id order by c.position loop
      moved := moved + 1;
      update public.pipeline_cards
         set stage_id = target.id, position = base + moved * 1024, entered_stage_at = now(), updated_at = now()
       where id = card.id;
      perform app.lead_activity(stage.organization_id, card.lead_id, 'stage_changed',
        jsonb_build_object('from', stage.kind, 'to', target.kind, 'from_name', stage.name, 'to_name', target.name, 'reason', 'stage_deleted'));
    end loop;
  end if;

  delete from public.pipeline_stages where id = stage.id;
  update public.pipeline_stages set position = position - 1
   where organization_id = stage.organization_id and position > stage.position;
  perform app.audit(stage.organization_id, 'pipeline.stage_deleted', 'pipeline_stage', stage.id::text,
    jsonb_build_object('name', stage.name, 'moved_to', target.name, 'moved', coalesce(moved, 0)));
end;
$$;

-- Reordenar etapas ("Novo lead" fica sempre em primeiro) ---------------------------
create or replace function public.reorder_pipeline_stages(p_org uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.can_act(p_org, '{admin}') then
    raise exception 'forbidden' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.pipeline_stages where organization_id = p_org)
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x where not exists (
          select 1 from public.pipeline_stages s where s.id = x and s.organization_id = p_org)) then
    raise exception 'invalid order' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if (select kind from public.pipeline_stages where id = p_ids[1]) is distinct from 'new' then
    raise exception 'new stage must be first' using errcode = '22023', hint = 'protected_stage';
  end if;
  update public.pipeline_stages s set position = o.ord
    from unnest(p_ids) with ordinality o(id, ord)
   where s.id = o.id and s.organization_id = p_org;
end;
$$;

revoke execute on function public.create_pipeline_stage(uuid, text, text) from public, anon;
revoke execute on function public.delete_pipeline_stage(uuid, uuid) from public, anon;
revoke execute on function public.reorder_pipeline_stages(uuid, uuid[]) from public, anon;
grant execute on function public.create_pipeline_stage(uuid, text, text) to authenticated;
grant execute on function public.delete_pipeline_stage(uuid, uuid) to authenticated;
grant execute on function public.reorder_pipeline_stages(uuid, uuid[]) to authenticated;

-- Métricas: etapas contadas por id (etapas da equipe não têm kind).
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
    select c.lead_id, s.id stage_id, s.kind, s.name, s.position, c.entered_stage_at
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
      'won', (select count(*) from cards where kind in ('won', 'site_published')),
      'lost', (select count(*) from cards where kind = 'lost'),
      'won_in_range', (select count(*) from cards where kind in ('won', 'site_published') and entered_stage_at >= since)
    ),
    'stages', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', coalesce(s.kind::text, 'custom'), 'name', s.name, 'count', coalesce(x.n, 0)) order by s.position), '[]'::jsonb)
        from public.pipeline_stages s
        left join (select stage_id, count(*) n from cards group by stage_id) x on x.stage_id = s.id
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
