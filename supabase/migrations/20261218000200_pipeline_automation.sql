-- =============================================================================
-- Pipeline automático: os cartões andam sozinhos com o que acontece no sistema.
--   geração com IA pedida ............ Protótipo em criação
--   protótipo criado/concluído ....... Protótipo pronto
--   link de compartilhamento criado .. Proposta enviada
--   site publicado ................... Site no ar
-- Só avança (nunca puxa um lead para trás do que a equipe já marcou) e não
-- mexe em lead "Perdido", exceto ao publicar o site. Volta quando o evento é
-- desfeito: geração falhou sem protótipo, protótipo excluído, site tirado do ar.
-- A equipe continua podendo mover à mão; cada mudança automática entra no
-- histórico do lead com "auto": true.
-- =============================================================================

-- Fase "Site no ar" para as organizações existentes (depois de "Convertido").
update public.pipeline_stages set position = position + 1 where kind = 'lost';
insert into public.pipeline_stages (organization_id, kind, name, position, color)
select s.organization_id, 'site_published', 'Site no ar', s.position + 1, 'success'
  from public.pipeline_stages s
 where s.kind = 'won'
on conflict (organization_id, kind) do nothing;

create or replace function app.seed_pipeline_stages(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.pipeline_stages (organization_id, kind, name, position, color)
  values
    (p_org, 'new', 'Novo lead', 1, 'neutral'),
    (p_org, 'analysis', 'Em análise', 2, 'neutral'),
    (p_org, 'qualified', 'Qualificado', 3, 'primary'),
    (p_org, 'prototype_in_progress', 'Protótipo em criação', 4, 'violet'),
    (p_org, 'prototype_done', 'Protótipo pronto', 5, 'violet'),
    (p_org, 'proposal_ready', 'Proposta preparada', 6, 'warning'),
    (p_org, 'proposal_sent', 'Proposta enviada', 7, 'warning'),
    (p_org, 'negotiation', 'Em negociação', 8, 'primary'),
    (p_org, 'won', 'Convertido', 9, 'success'),
    (p_org, 'site_published', 'Site no ar', 10, 'success'),
    (p_org, 'lost', 'Perdido', 11, 'danger')
  on conflict (organization_id, kind) do nothing;
$$;

-- Ordem fixa do funil (independe da posição visual das colunas).
create or replace function app.stage_rank(p_kind public.stage_kind)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'new' then 1 when 'analysis' then 2 when 'qualified' then 3
    when 'prototype_in_progress' then 4 when 'prototype_done' then 5
    when 'proposal_ready' then 6 when 'proposal_sent' then 7 when 'negotiation' then 8
    when 'won' then 9 when 'site_published' then 10 else 0 end;
$$;

-- Move o cartão do lead para a fase `p_kind`.
--   p_mode 'advance': só se a fase nova estiver à frente (e o lead não estiver perdido,
--                     a não ser que a fase seja "Site no ar");
--   p_mode 'revert':  só se o cartão estiver exatamente em uma das fases `p_from`.
create or replace function app.auto_move_lead(
  p_lead uuid, p_kind public.stage_kind, p_reason text,
  p_mode text default 'advance', p_from public.stage_kind[] default null, p_log boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  card public.pipeline_cards;
  cur public.pipeline_stages;
  target public.pipeline_stages;
begin
  if p_lead is null then return false; end if;
  select c.* into card from public.pipeline_cards c join public.leads l on l.id = c.lead_id
   where c.lead_id = p_lead and l.deleted_at is null for update of c;
  if not found then return false; end if;
  select * into cur from public.pipeline_stages where id = card.stage_id;
  select * into target from public.pipeline_stages where organization_id = card.organization_id and kind = p_kind;
  if not found or cur.id = target.id then return false; end if;

  if p_mode = 'advance' then
    if cur.kind = 'lost' and p_kind <> 'site_published' then return false; end if;
    if cur.kind <> 'lost' and app.stage_rank(cur.kind) >= app.stage_rank(p_kind) then return false; end if;
  elsif p_mode = 'revert' then
    if p_from is null or not (cur.kind = any (p_from)) then return false; end if;
  else
    return false;
  end if;

  update public.pipeline_cards
     set stage_id = target.id,
         position = coalesce((select max(c.position) from public.pipeline_cards c where c.stage_id = target.id), 0) + 1024,
         entered_stage_at = now(),
         updated_at = now()
   where id = card.id;
  if p_log then
    perform app.lead_activity(card.organization_id, card.lead_id, 'stage_changed',
      jsonb_build_object('from', cur.kind, 'to', target.kind, 'from_name', cur.name, 'to_name', target.name, 'auto', true, 'reason', p_reason));
  end if;
  return true;
end;
$$;

-- Lead ainda tem algum protótipo (não excluído)?
create or replace function app.lead_has_prototype(p_lead uuid, p_except uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.prototypes p
                  where p.lead_id = p_lead and p.deleted_at is null and p.status <> 'generating'
                    and (p_except is null or p.id <> p_except));
$$;

-- Geração com IA: pedida → "Protótipo em criação"; falhou sem protótipo → volta para "Qualificado".
create or replace function app.pipeline_on_generation_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.status in ('queued', 'running') then
    perform app.auto_move_lead(new.lead_id, 'prototype_in_progress', 'generation_started');
  elsif tg_op = 'UPDATE' and new.status in ('failed', 'canceled') and old.status is distinct from new.status
        and not app.lead_has_prototype(new.lead_id) then
    perform app.auto_move_lead(new.lead_id, 'qualified', 'generation_failed', 'revert', array['prototype_in_progress']::public.stage_kind[]);
  end if;
  return null;
end;
$$;
create trigger generation_jobs_pipeline
  after insert or update of status on public.generation_jobs
  for each row execute function app.pipeline_on_generation_job();

-- Protótipo: criado/concluído → "Protótipo pronto"; publicado → "Site no ar";
-- tirado do ar → "Convertido"; excluído (último do lead) → "Qualificado".
create or replace function app.pipeline_on_prototype()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lead_id is null then return null; end if;

  if new.deleted_at is not null then
    if tg_op = 'UPDATE' and old.deleted_at is null and not app.lead_has_prototype(new.lead_id, new.id) then
      perform app.auto_move_lead(new.lead_id, 'qualified', 'prototype_deleted', 'revert',
        array['prototype_in_progress', 'prototype_done', 'site_published']::public.stage_kind[]);
    end if;
    return null;
  end if;

  if new.published_version_id is not null
     and (tg_op = 'INSERT' or old.published_version_id is null) then
    perform app.auto_move_lead(new.lead_id, 'site_published', 'site_published');
  elsif new.published_version_id is null and tg_op = 'UPDATE' and old.published_version_id is not null then
    perform app.auto_move_lead(new.lead_id, 'won', 'site_unpublished', 'revert', array['site_published']::public.stage_kind[]);
  elsif new.status <> 'generating'
        and (tg_op = 'INSERT' or old.status = 'generating' or old.lead_id is distinct from new.lead_id) then
    perform app.auto_move_lead(new.lead_id, 'prototype_done', 'prototype_ready');
  end if;
  return null;
end;
$$;
create trigger prototypes_pipeline
  after insert or update of status, published_version_id, deleted_at, lead_id on public.prototypes
  for each row execute function app.pipeline_on_prototype();

-- Link de compartilhamento criado → "Proposta enviada".
create or replace function app.pipeline_on_share_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.auto_move_lead((select p.lead_id from public.prototypes p where p.id = new.prototype_id and p.deleted_at is null),
                             'proposal_sent', 'share_link_created');
  return null;
end;
$$;
create trigger prototype_share_links_pipeline
  after insert on public.prototype_share_links
  for each row execute function app.pipeline_on_share_link();

revoke execute on function app.stage_rank(public.stage_kind) from public;
revoke execute on function app.auto_move_lead(uuid, public.stage_kind, text, text, public.stage_kind[], boolean) from public;
revoke execute on function app.lead_has_prototype(uuid, uuid) from public;
revoke execute on function app.pipeline_on_generation_job() from public;
revoke execute on function app.pipeline_on_prototype() from public;
revoke execute on function app.pipeline_on_share_link() from public;

-- Acerta os cartões que ficaram para trás (só avança; sem poluir o histórico).
do $$
declare r record;
begin
  for r in
    select l.id,
           case
             when exists (select 1 from public.prototypes p where p.lead_id = l.id and p.deleted_at is null and p.published_version_id is not null) then 'site_published'
             when exists (select 1 from public.prototype_share_links s join public.prototypes p on p.id = s.prototype_id
                           where p.lead_id = l.id and p.deleted_at is null) then 'proposal_sent'
             when app.lead_has_prototype(l.id) then 'prototype_done'
             when exists (select 1 from public.generation_jobs j where j.lead_id = l.id and j.status in ('queued', 'running')) then 'prototype_in_progress'
           end as kind
      from public.leads l
     where l.deleted_at is null
  loop
    if r.kind is not null then
      perform app.auto_move_lead(r.id, r.kind::public.stage_kind, 'backfill', 'advance', null, false);
    end if;
  end loop;
end $$;

-- Dashboard: "Site no ar" também conta como cliente convertido.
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
      'won', (select count(*) from cards where kind in ('won', 'site_published')),
      'lost', (select count(*) from cards where kind = 'lost'),
      'won_in_range', (select count(*) from cards where kind in ('won', 'site_published') and entered_stage_at >= since)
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
