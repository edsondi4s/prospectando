-- =============================================================================
-- Diretrizes de geração (skills da agência)
--
-- Textos de orientação escritos pela equipe ou enviados como arquivo de skill
-- (.md). A geração por IA lê as diretrizes ativas que se aplicam ao segmento do
-- lead. Elas nunca substituem as regras fixas do pipeline (veracidade, dados
-- reais, catálogo fechado de seções). Scripts ou anexos de uma skill não são
-- importados nem executados: só o texto.
--
-- Cada job guarda uma cópia das diretrizes ativas no momento do pedido, para
-- que retomadas usem o mesmo conteúdo e o protótipo registre o que foi usado.
-- =============================================================================

create table public.generation_guidelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 300),
  content text not null check (char_length(btrim(content)) between 1 and 50000),
  -- Vazio = todos os segmentos.
  segments text[] not null default '{}'
    check (cardinality(segments) <= 13 and segments <@ array['food', 'beauty', 'health', 'fitness', 'automotive', 'home_services',
      'professional_services', 'education', 'retail', 'pets', 'hospitality', 'events', 'other']::text[]),
  enabled boolean not null default true,
  source text not null default 'text' check (source in ('text', 'file')),
  source_filename text check (source_filename is null or char_length(source_filename) between 1 and 200),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index generation_guidelines_org_idx on public.generation_guidelines (organization_id, created_at);

create trigger generation_guidelines_immutable
  before update on public.generation_guidelines
  for each row execute function app.prevent_column_change('id', 'organization_id', 'created_by', 'created_at');

alter table public.generation_guidelines enable row level security;
alter table public.generation_guidelines force row level security;
revoke all on public.generation_guidelines from anon, authenticated;
-- Escrita só pelas RPCs abaixo (limites, normalização e auditoria).
grant select on public.generation_guidelines to authenticated;
grant all on public.generation_guidelines to service_role;

create policy generation_guidelines_select on public.generation_guidelines
  for select to authenticated
  using (app.can_access(organization_id));

-- Limites por organização: quantidade de diretrizes e tamanho total das ativas
-- (todas entram nos prompts de cada geração, então pesam no custo).
create or replace function app.check_guideline_limits(p_org uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.generation_guidelines g where g.organization_id = p_org) > 30 then
    raise exception 'too many guidelines' using errcode = 'P0001', hint = 'guidelines_limit';
  end if;
  if (select coalesce(sum(char_length(g.content)), 0) from public.generation_guidelines g
       where g.organization_id = p_org and g.enabled) > 60000 then
    raise exception 'active guidelines too large' using errcode = 'P0001', hint = 'guidelines_size_limit';
  end if;
end;
$$;

-- Cria (p_id nulo) ou atualiza uma diretriz. Retorna o id.
create or replace function public.save_generation_guideline(
  p_org uuid,
  p_id uuid,
  p_title text,
  p_description text,
  p_content text,
  p_segments text[],
  p_enabled boolean,
  p_source text,
  p_source_filename text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
  segs text[] := coalesce((select array_agg(distinct s order by s) from unnest(coalesce(p_segments, '{}')) s), '{}');
begin
  perform app.require_role(p_org, '{admin,manager}');
  if p_source is null or p_source not in ('text', 'file') then
    raise exception 'invalid source' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  -- Serializa as alterações da organização (limites consistentes).
  perform 1 from public.organizations o where o.id = p_org for update;

  if p_id is null then
    insert into public.generation_guidelines (organization_id, title, description, content, segments, enabled, source,
                                              source_filename, created_by, updated_by)
    values (p_org, btrim(p_title), nullif(btrim(p_description), ''), p_content, segs, coalesce(p_enabled, true), p_source,
            case when p_source = 'file' then nullif(btrim(p_source_filename), '') end, auth.uid(), auth.uid())
    returning id into gid;
    perform app.audit(p_org, 'guideline.created', 'generation_guideline', gid::text,
                      jsonb_build_object('title', btrim(p_title), 'source', p_source, 'chars', char_length(p_content)));
  else
    update public.generation_guidelines g
       set title = btrim(p_title),
           description = nullif(btrim(p_description), ''),
           content = p_content,
           segments = segs,
           enabled = coalesce(p_enabled, g.enabled),
           source = p_source,
           source_filename = case when p_source = 'file' then coalesce(nullif(btrim(p_source_filename), ''), g.source_filename) end,
           updated_by = auth.uid(),
           updated_at = now()
     where g.id = p_id and g.organization_id = p_org
    returning g.id into gid;
    if gid is null then
      raise exception 'guideline not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    perform app.audit(p_org, 'guideline.updated', 'generation_guideline', gid::text,
                      jsonb_build_object('title', btrim(p_title), 'source', p_source, 'chars', char_length(p_content)));
  end if;

  perform app.check_guideline_limits(p_org);
  return gid;
end;
$$;

create or replace function public.set_generation_guideline_enabled(p_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.generation_guidelines;
begin
  select * into g from public.generation_guidelines where id = p_id;
  if not found then
    raise exception 'guideline not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(g.organization_id, '{admin,manager}');
  if p_enabled is null then
    raise exception 'invalid value' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  perform 1 from public.organizations o where o.id = g.organization_id for update;
  if g.enabled is distinct from p_enabled then
    update public.generation_guidelines set enabled = p_enabled, updated_by = auth.uid(), updated_at = now() where id = g.id;
    perform app.audit(g.organization_id, case when p_enabled then 'guideline.enabled' else 'guideline.disabled' end,
                      'generation_guideline', g.id::text, jsonb_build_object('title', g.title));
    perform app.check_guideline_limits(g.organization_id);
  end if;
end;
$$;

create or replace function public.delete_generation_guideline(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.generation_guidelines;
begin
  select * into g from public.generation_guidelines where id = p_id;
  if not found then
    raise exception 'guideline not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(g.organization_id, '{admin,manager}');
  delete from public.generation_guidelines where id = g.id;
  perform app.audit(g.organization_id, 'guideline.deleted', 'generation_guideline', g.id::text, jsonb_build_object('title', g.title));
end;
$$;

revoke all on function app.check_guideline_limits(uuid) from public, anon, authenticated;
revoke all on function public.save_generation_guideline(uuid, uuid, text, text, text, text[], boolean, text, text) from public, anon;
revoke all on function public.set_generation_guideline_enabled(uuid, boolean) from public, anon;
revoke all on function public.delete_generation_guideline(uuid) from public, anon;
grant execute on function public.save_generation_guideline(uuid, uuid, text, text, text, text[], boolean, text, text) to authenticated;
grant execute on function public.set_generation_guideline_enabled(uuid, boolean) to authenticated;
grant execute on function public.delete_generation_guideline(uuid) to authenticated;

-- =============================================================================
-- Cópia das diretrizes no job
-- =============================================================================
alter table public.generation_jobs
  add column guidelines jsonb not null default '[]'::jsonb check (jsonb_typeof(guidelines) = 'array');

drop trigger generation_jobs_immutable on public.generation_jobs;
create trigger generation_jobs_immutable
  before update on public.generation_jobs
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'kind', 'idempotency_key', 'created_at',
                                                          'engine', 'guidelines');

-- Igual à versão anterior, mais a cópia das diretrizes ativas no job criado.
create or replace function public.request_site_generation(
  p_org uuid,
  p_lead uuid,
  p_input jsonb,
  p_idempotency_key text
)
returns table (job_id uuid, status public.generation_status, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  budget bigint;
  existing public.generation_jobs;
  new_id uuid;
  snapshot jsonb;
begin
  perform app.require_role(p_org, '{admin,manager,developer,sales}');
  if p_input is null or jsonb_typeof(p_input) <> 'object' or pg_column_size(p_input) > 4096 then
    raise exception 'invalid input' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  -- Serializa solicitações da organização (orçamento e unicidade por lead).
  select o.ai_monthly_budget_micros into budget from public.organizations o where o.id = p_org for update;

  if not exists (select 1 from public.leads l where l.id = p_lead and l.organization_id = p_org and l.deleted_at is null) then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  select * into existing from public.generation_jobs j
   where j.organization_id = p_org and j.idempotency_key = p_idempotency_key;
  if found then
    return query select existing.id, existing.status, false;
    return;
  end if;

  select * into existing from public.generation_jobs j
   where j.lead_id = p_lead and j.organization_id = p_org and j.status in ('queued', 'running');
  if found then
    return query select existing.id, existing.status, false;
    return;
  end if;

  if app.ai_cost_this_month(p_org) >= budget then
    raise exception 'monthly ai budget exceeded' using errcode = 'P0001', hint = 'ai_budget_exceeded';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'segments', to_jsonb(g.segments), 'content', g.content)
                            order by g.created_at, g.id), '[]'::jsonb)
    into snapshot
    from public.generation_guidelines g
   where g.organization_id = p_org and g.enabled;

  insert into public.generation_jobs (organization_id, lead_id, input, guidelines, idempotency_key, requested_by)
  values (p_org, p_lead, p_input, snapshot, p_idempotency_key, auth.uid())
  returning id into new_id;

  perform app.lead_activity(p_org, p_lead, 'generation_requested', jsonb_build_object('job_id', new_id));
  perform app.audit(p_org, 'generation.requested', 'generation_job', new_id::text,
                    jsonb_build_object('lead_id', p_lead, 'guidelines', jsonb_array_length(snapshot)));

  return query select new_id, 'queued'::public.generation_status, true;
end;
$$;

create or replace function public.worker_generation_context(p_job uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'job', jsonb_build_object('id', j.id, 'organization_id', j.organization_id, 'status', j.status,
                              'steps', j.steps, 'input', j.input, 'guidelines', j.guidelines,
                              'attempts', j.attempts, 'prototype_id', j.prototype_id),
    'lead', jsonb_build_object(
      'name', l.name, 'category', l.category, 'niche', l.niche, 'website_url', l.website_url,
      'phone_display', l.phone_display, 'email', l.email, 'address', l.address, 'city', l.city, 'state', l.state,
      'rating', l.rating, 'ratings_count', l.ratings_count),
    'organization', jsonb_build_object('name', o.name)
  )
  from public.generation_jobs j
  join public.leads l on l.id = j.lead_id and l.organization_id = j.organization_id
  join public.organizations o on o.id = j.organization_id
  where j.id = p_job;
$$;

-- create or replace mantém os privilégios existentes; reforçado por clareza.
revoke all on function public.request_site_generation(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.request_site_generation(uuid, uuid, jsonb, text) to authenticated;
revoke all on function public.worker_generation_context(uuid) from public, anon, authenticated;
grant execute on function public.worker_generation_context(uuid) to service_role;
