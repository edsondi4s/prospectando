-- =============================================================================
-- Etapa 4 — Geração de websites por IA: jobs (fonte da verdade do processamento,
-- ADR-004), chamadas ao LLM (observabilidade/custo, ADR-009), protótipos,
-- páginas e versões imutáveis (SiteDocument, ADR-005) e orçamento mensal de IA.
--
-- Escritas do processamento ocorrem SOMENTE pelo worker (service_role) através
-- de RPCs restritas a esse papel; usuários apenas solicitam, cancelam e
-- retomam gerações via RPCs que validam papel, MFA e orçamento.
-- =============================================================================

create type public.generation_status as enum ('queued', 'running', 'succeeded', 'failed', 'canceled');
create type public.prototype_status as enum ('generating', 'draft', 'published', 'archived');

-- -----------------------------------------------------------------------------
-- Correção: colunas de autoria com FK "on delete set null" não podem estar na
-- lista de imutáveis — a ação da FK é um UPDATE e o trigger impedia excluir o
-- usuário. A imutabilidade dessas colunas para usuários já é garantida pelos
-- GRANTs de UPDATE por coluna (não incluem autoria).
-- -----------------------------------------------------------------------------
drop trigger organizations_immutable on public.organizations;
create trigger organizations_immutable
  before update on public.organizations
  for each row execute function app.prevent_column_change('id', 'created_at');

drop trigger leads_immutable on public.leads;
create trigger leads_immutable
  before update on public.leads
  for each row execute function app.prevent_column_change('id', 'organization_id', 'created_at', 'source');

drop trigger lead_notes_immutable on public.lead_notes;
create trigger lead_notes_immutable
  before update on public.lead_notes
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'created_at');

drop trigger reminders_immutable on public.reminders;
create trigger reminders_immutable
  before update on public.reminders
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'created_at');

-- Tabelas append-only com autoria "on delete set null": a exclusão do usuário
-- anonimiza a autoria (UPDATE que apenas zera a coluna). Qualquer outra
-- alteração continua proibida.
create or replace function app.audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and old.organization_id is not null
     and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    return new;
  end if;
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create or replace function app.activities_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (
    select 1 from public.leads l where l.id = old.lead_id and l.organization_id = old.organization_id
  ) then
    return old; -- cascata da exclusão do lead/organização
  end if;
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    return new;
  end if;
  raise exception 'lead_activities is append-only' using errcode = '42501';
end;
$$;

create or replace function app.usage_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  if tg_op = 'UPDATE' and old.user_id is not null and new.user_id is null
     and (to_jsonb(new) - 'user_id') = (to_jsonb(old) - 'user_id') then
    return new;
  end if;
  raise exception 'usage_records is append-only' using errcode = '42501';
end;
$$;

-- Orçamento mensal de IA (micro-dólares). Definido pelo operador da plataforma.
alter table public.organizations
  add column ai_monthly_budget_micros bigint not null default 20000000
    check (ai_monthly_budget_micros between 0 and 10000000000);

-- Etapas do pipeline (ordem fixa; ver packages/ai).
create or replace function app.generation_steps()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['analyze_lead', 'segment', 'positioning', 'site_plan', 'page_structure',
               'copywriting', 'visual_identity', 'composition', 'validation', 'persist'];
$$;

-- -----------------------------------------------------------------------------
-- prototypes / prototype_pages / prototype_versions
-- -----------------------------------------------------------------------------
create table public.prototypes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  status public.prototype_status not null default 'draft',
  schema_version smallint not null,
  theme jsonb not null check (pg_column_size(theme) <= 32768),
  globals jsonb not null default '{}'::jsonb check (pg_column_size(globals) <= 262144),
  draft_revision integer not null default 1,
  current_version_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete set null (lead_id)
);
create index prototypes_org_created_idx on public.prototypes (organization_id, created_at desc) where deleted_at is null;
create index prototypes_lead_idx on public.prototypes (lead_id);

create trigger prototypes_updated_at
  before update on public.prototypes
  for each row execute function app.set_updated_at();
create trigger prototypes_immutable
  before update on public.prototypes
  for each row execute function app.prevent_column_change('id', 'organization_id', 'created_at');

create table public.prototype_pages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  path text not null check (path ~ '^/([a-z0-9-]+(/[a-z0-9-]+)*)?$' and char_length(path) <= 120),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  position smallint not null,
  content jsonb not null check (pg_column_size(content) <= 1048576),
  seo jsonb not null default '{}'::jsonb check (pg_column_size(seo) <= 16384),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (prototype_id, path),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index prototype_pages_org_proto_idx on public.prototype_pages (organization_id, prototype_id, position);

create trigger prototype_pages_updated_at
  before update on public.prototype_pages
  for each row execute function app.set_updated_at();

create table public.prototype_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  number integer not null check (number >= 1),
  snapshot jsonb not null check (pg_column_size(snapshot) <= 4194304),
  schema_version smallint not null,
  reason text not null check (reason in ('generation', 'manual', 'autosave', 'publish', 'restore')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (prototype_id, number),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index prototype_versions_org_proto_idx on public.prototype_versions (organization_id, prototype_id, number desc);

alter table public.prototypes
  add constraint prototypes_current_version_fkey
  foreign key (organization_id, current_version_id)
  references public.prototype_versions (organization_id, id) on delete set null (current_version_id);

create or replace function app.versions_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (
    select 1 from public.prototypes p where p.id = old.prototype_id and p.organization_id = old.organization_id
  ) then
    return old; -- cascata da exclusão do protótipo/organização
  end if;
  if tg_op = 'UPDATE' and old.created_by is not null and new.created_by is null
     and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by') then
    return new; -- anonimização na exclusão do usuário
  end if;
  raise exception 'prototype_versions is immutable' using errcode = '42501';
end;
$$;

create trigger prototype_versions_immutable
  before update or delete on public.prototype_versions
  for each row execute function app.versions_append_only();

-- -----------------------------------------------------------------------------
-- generation_jobs (fonte da verdade do processamento)
-- -----------------------------------------------------------------------------
create table public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  prototype_id uuid,
  kind text not null default 'site' check (kind in ('site')),
  status public.generation_status not null default 'queued',
  current_step text check (current_step is null or current_step = any (app.generation_steps())),
  -- Checkpoints por etapa: { "<etapa>": { "output": ..., "finished_at": ... } }
  steps jsonb not null default '{}'::jsonb check (pg_column_size(steps) <= 2097152),
  -- Instruções opcionais do usuário (tratadas pela IA como dados, nunca como regras).
  input jsonb not null default '{}'::jsonb check (pg_column_size(input) <= 4096),
  attempts integer not null default 0 check (attempts >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  error_code text check (char_length(error_code) <= 64),
  error_message text check (char_length(error_message) <= 500),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 80),
  requested_by uuid references auth.users (id) on delete set null,
  heartbeat_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete set null (prototype_id),
  foreign key (requested_by) references public.profiles (id) on delete set null
);
create index generation_jobs_org_created_idx on public.generation_jobs (organization_id, created_at desc);
create index generation_jobs_lead_idx on public.generation_jobs (organization_id, lead_id, created_at desc);
create index generation_jobs_active_idx on public.generation_jobs (status, heartbeat_at) where status in ('queued', 'running');
-- Uma geração ativa por lead.
create unique index generation_jobs_one_active_per_lead
  on public.generation_jobs (lead_id) where status in ('queued', 'running');

create trigger generation_jobs_updated_at
  before update on public.generation_jobs
  for each row execute function app.set_updated_at();
create trigger generation_jobs_immutable
  before update on public.generation_jobs
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'kind', 'idempotency_key', 'created_at');

-- -----------------------------------------------------------------------------
-- ai_generations (uma linha por chamada ao provedor; append-only)
-- -----------------------------------------------------------------------------
create table public.ai_generations (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  step text not null check (step = any (app.generation_steps())),
  attempt smallint not null default 1 check (attempt between 1 and 10),
  provider text not null check (char_length(provider) <= 40),
  model text not null check (char_length(model) <= 80),
  prompt_id text not null check (char_length(prompt_id) <= 80),
  prompt_version smallint not null,
  prompt_hash text not null check (prompt_hash ~ '^[0-9a-f]{64}$'),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  stop_reason text check (char_length(stop_reason) <= 40),
  output jsonb check (pg_column_size(output) <= 1048576),
  validation_errors jsonb check (pg_column_size(validation_errors) <= 65536),
  created_at timestamptz not null default now(),
  foreign key (organization_id, job_id) references public.generation_jobs (organization_id, id) on delete cascade
);
create index ai_generations_org_job_idx on public.ai_generations (organization_id, job_id, created_at);

create or replace function app.ai_generations_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (
    select 1 from public.generation_jobs j where j.id = old.job_id and j.organization_id = old.organization_id
  ) then
    return old;
  end if;
  raise exception 'ai_generations is append-only' using errcode = '42501';
end;
$$;

create trigger ai_generations_append_only
  before update or delete on public.ai_generations
  for each row execute function app.ai_generations_append_only();

-- =============================================================================
-- RLS: leitura por membros; nenhuma escrita direta por usuários nesta etapa
-- (o editor da Etapa 5 adicionará as políticas de edição).
-- =============================================================================
alter table public.prototypes enable row level security;
alter table public.prototypes force row level security;
alter table public.prototype_pages enable row level security;
alter table public.prototype_pages force row level security;
alter table public.prototype_versions enable row level security;
alter table public.prototype_versions force row level security;
alter table public.generation_jobs enable row level security;
alter table public.generation_jobs force row level security;
alter table public.ai_generations enable row level security;
alter table public.ai_generations force row level security;

revoke all on public.prototypes, public.prototype_pages, public.prototype_versions,
  public.generation_jobs, public.ai_generations from anon, authenticated;
grant all on public.prototypes, public.prototype_pages, public.prototype_versions,
  public.generation_jobs, public.ai_generations to service_role;

grant select on public.prototypes, public.prototype_pages, public.prototype_versions to authenticated;
grant select on public.generation_jobs to authenticated;
grant select on public.ai_generations to authenticated;

create policy prototypes_select on public.prototypes for select to authenticated
  using (app.can_access(organization_id) and (deleted_at is null or app.has_role(organization_id, '{admin,manager}')));
create policy prototype_pages_select on public.prototype_pages for select to authenticated
  using (app.can_access(organization_id));
create policy prototype_versions_select on public.prototype_versions for select to authenticated
  using (app.can_access(organization_id));
create policy generation_jobs_select on public.generation_jobs for select to authenticated
  using (app.can_access(organization_id));
-- Custos e saídas brutas do LLM: somente admin/gestor.
create policy ai_generations_select on public.ai_generations for select to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));

-- Atualizações em tempo real do status (Supabase Realtime respeita a RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.generation_jobs';
  end if;
end $$;

-- =============================================================================
-- Orçamento de IA
-- =============================================================================
create or replace function app.ai_cost_this_month(p_org uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.cost_micros), 0)::bigint
    from public.usage_records u
   where u.organization_id = p_org and u.kind like 'ai.%' and u.created_at >= app.month_start();
$$;

create or replace function public.ai_budget_status(p_org uuid)
returns table (used_micros bigint, budget_micros bigint, resets_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_role(p_org, '{admin,manager,developer,sales}');
  return query
    select app.ai_cost_this_month(p_org), o.ai_monthly_budget_micros, app.month_start() + interval '1 month'
      from public.organizations o where o.id = p_org;
end;
$$;

-- =============================================================================
-- RPCs do usuário
-- =============================================================================

-- Solicita a geração do site de um lead. Idempotente por (org, chave) e por
-- lead (retorna o job ativo existente). O servidor enfileira o job no BullMQ
-- após o retorno; se o enfileiramento falhar, o reconciliador do worker o recupera.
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

  insert into public.generation_jobs (organization_id, lead_id, input, idempotency_key, requested_by)
  values (p_org, p_lead, p_input, p_idempotency_key, auth.uid())
  returning id into new_id;

  perform app.lead_activity(p_org, p_lead, 'generation_requested', jsonb_build_object('job_id', new_id));
  perform app.audit(p_org, 'generation.requested', 'generation_job', new_id::text, jsonb_build_object('lead_id', p_lead));

  return query select new_id, 'queued'::public.generation_status, true;
end;
$$;

-- Cancela uma geração em andamento (o worker verifica o status entre etapas).
create or replace function public.cancel_generation(p_job uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
begin
  select * into job from public.generation_jobs where id = p_job for update;
  if not found then
    raise exception 'job not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if job.requested_by is distinct from auth.uid() then
    perform app.require_role(job.organization_id, '{admin,manager}');
  else
    perform app.require_role(job.organization_id, '{admin,manager,developer,sales}');
  end if;
  if job.status not in ('queued', 'running') then
    raise exception 'job is not active' using errcode = 'P0001', hint = 'generation_not_active';
  end if;
  update public.generation_jobs
     set status = 'canceled', finished_at = now(), error_code = 'canceled', error_message = null
   where id = p_job;
  perform app.audit(job.organization_id, 'generation.canceled', 'generation_job', p_job::text, '{}'::jsonb);
end;
$$;

-- Retoma uma geração falha/cancelada a partir da última etapa concluída.
create or replace function public.retry_generation(p_job uuid)
returns table (job_id uuid, status public.generation_status)
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
  budget bigint;
begin
  select * into job from public.generation_jobs where id = p_job;
  if not found then
    raise exception 'job not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(job.organization_id, '{admin,manager,developer,sales}');

  select o.ai_monthly_budget_micros into budget from public.organizations o where o.id = job.organization_id for update;
  select * into job from public.generation_jobs where id = p_job for update;

  if job.status not in ('failed', 'canceled') then
    raise exception 'job cannot be retried' using errcode = 'P0001', hint = 'generation_not_retryable';
  end if;
  if exists (
    select 1 from public.generation_jobs j
     where j.lead_id = job.lead_id and j.status in ('queued', 'running') and j.id <> job.id
  ) then
    raise exception 'another generation is active' using errcode = 'P0001', hint = 'generation_active';
  end if;
  if app.ai_cost_this_month(job.organization_id) >= budget then
    raise exception 'monthly ai budget exceeded' using errcode = 'P0001', hint = 'ai_budget_exceeded';
  end if;

  update public.generation_jobs
     set status = 'queued', error_code = null, error_message = null, finished_at = null, heartbeat_at = null
   where id = p_job;
  perform app.audit(job.organization_id, 'generation.retried', 'generation_job', p_job::text,
    jsonb_build_object('from_step', job.current_step));
  return query select job.id, 'queued'::public.generation_status;
end;
$$;

-- =============================================================================
-- RPCs do worker (somente service_role)
-- =============================================================================

-- Reivindica o job para execução. Retorna null se não houver o que executar
-- (cancelado, concluído ou em execução por outro worker com heartbeat recente).
create or replace function public.worker_claim_generation(p_job uuid, p_stale_after_seconds integer default 120)
returns public.generation_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
begin
  update public.generation_jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         started_at = coalesce(j.started_at, now()),
         heartbeat_at = now()
   where j.id = p_job
     and (j.status = 'queued'
          or (j.status = 'running' and (j.heartbeat_at is null
               or j.heartbeat_at < now() - make_interval(secs => p_stale_after_seconds))))
  returning * into job;
  if not found then
    return null;
  end if;
  return job;
end;
$$;

-- Grava o checkpoint de uma etapa (idempotente) e renova o heartbeat.
-- Retorna o status atual para o worker detectar cancelamento.
create or replace function public.worker_checkpoint_generation(p_job uuid, p_step text, p_output jsonb)
returns public.generation_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.generation_status;
begin
  if not (p_step = any (app.generation_steps())) then
    raise exception 'invalid step' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  update public.generation_jobs j
     set steps = case
           when p_output is null then j.steps
           else j.steps || jsonb_build_object(p_step, jsonb_build_object('output', p_output, 'finished_at', now()))
         end,
         current_step = p_step,
         heartbeat_at = now()
   where j.id = p_job and j.status = 'running'
  returning j.status into st;
  if not found then
    select j.status into st from public.generation_jobs j where j.id = p_job;
  end if;
  return st;
end;
$$;

-- Registra uma chamada ao LLM e o custo correspondente (atômico).
create or replace function public.worker_record_ai_call(p_job uuid, p_call jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
  cost bigint := coalesce((p_call->>'cost_micros')::bigint, 0);
  new_id bigint;
begin
  select * into job from public.generation_jobs where id = p_job;
  if not found then
    raise exception 'job not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  insert into public.ai_generations (
    organization_id, job_id, step, attempt, provider, model, prompt_id, prompt_version, prompt_hash,
    input_tokens, output_tokens, cache_read_tokens, cost_micros, latency_ms, stop_reason, output, validation_errors
  ) values (
    job.organization_id, job.id, p_call->>'step', coalesce((p_call->>'attempt')::smallint, 1),
    p_call->>'provider', p_call->>'model', p_call->>'prompt_id', (p_call->>'prompt_version')::smallint, p_call->>'prompt_hash',
    coalesce((p_call->>'input_tokens')::int, 0), coalesce((p_call->>'output_tokens')::int, 0),
    coalesce((p_call->>'cache_read_tokens')::int, 0), cost, coalesce((p_call->>'latency_ms')::int, 0),
    p_call->>'stop_reason', p_call->'output', p_call->'validation_errors'
  ) returning id into new_id;

  if cost > 0 then
    insert into public.usage_records (organization_id, user_id, kind, units, cost_micros, reference_id)
    values (job.organization_id, job.requested_by, 'ai.llm_call',
            coalesce((p_call->>'input_tokens')::int, 0) + coalesce((p_call->>'output_tokens')::int, 0), cost, job.id);
    update public.generation_jobs set cost_micros = cost_micros + cost where id = job.id;
  end if;
  return new_id;
end;
$$;

-- Verdadeiro se a organização ainda tem orçamento (verificado entre etapas).
create or replace function public.worker_ai_budget_ok(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.ai_cost_this_month(p_org) < (select o.ai_monthly_budget_micros from public.organizations o where o.id = p_org);
$$;

-- Persiste o protótipo gerado (protótipo + páginas + versão 1) e conclui o job.
-- Idempotente: se o job já tem protótipo, apenas o retorna.
-- p_document: SiteDocument validado pelo worker (packages/site-schema).
create or replace function public.worker_persist_prototype(p_job uuid, p_document jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
  lead_name text;
  proto_id uuid;
  version_id uuid;
  page jsonb;
  pos smallint := 0;
begin
  select * into job from public.generation_jobs where id = p_job for update;
  if not found then
    raise exception 'job not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if job.prototype_id is not null then
    return job.prototype_id;
  end if;
  if job.status <> 'running' then
    raise exception 'job is not running' using errcode = 'P0001', hint = 'generation_not_active';
  end if;
  if jsonb_typeof(p_document->'pages') <> 'array' or jsonb_array_length(p_document->'pages') = 0 then
    raise exception 'invalid document' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  select l.name into lead_name from public.leads l where l.id = job.lead_id and l.organization_id = job.organization_id;

  insert into public.prototypes (organization_id, lead_id, name, status, schema_version, theme, globals, created_by)
  values (job.organization_id, job.lead_id, left(coalesce(lead_name, 'Protótipo'), 120), 'draft',
          (p_document->>'schemaVersion')::smallint, p_document->'theme', coalesce(p_document->'globals', '{}'::jsonb),
          job.requested_by)
  returning id into proto_id;

  for page in select * from jsonb_array_elements(p_document->'pages') loop
    insert into public.prototype_pages (organization_id, prototype_id, path, title, position, content, seo)
    values (job.organization_id, proto_id, page->>'path', page->>'title', pos, page->'root', coalesce(page->'seo', '{}'::jsonb));
    pos := pos + 1;
  end loop;

  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (job.organization_id, proto_id, 1, p_document, (p_document->>'schemaVersion')::smallint, 'generation', job.requested_by)
  returning id into version_id;

  update public.prototypes set current_version_id = version_id where id = proto_id;

  update public.generation_jobs
     set prototype_id = proto_id, status = 'succeeded', current_step = 'persist', finished_at = now(),
         heartbeat_at = now(), error_code = null, error_message = null
   where id = job.id;

  insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
  values (job.organization_id, job.lead_id, null, 'generation_succeeded',
          jsonb_build_object('job_id', job.id, 'prototype_id', proto_id));
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (job.organization_id, null, 'generation.succeeded', 'prototype', proto_id::text,
          jsonb_build_object('job_id', job.id, 'cost_micros', job.cost_micros));
  return proto_id;
end;
$$;

-- Marca o job como falho (somente se ainda ativo).
create or replace function public.worker_fail_generation(p_job uuid, p_error_code text, p_error_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
begin
  update public.generation_jobs
     set status = 'failed', finished_at = now(), error_code = left(p_error_code, 64), error_message = left(p_error_message, 500)
   where id = p_job and status in ('queued', 'running')
  returning * into job;
  if found then
    insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
    values (job.organization_id, job.lead_id, null, 'generation_failed',
            jsonb_build_object('job_id', job.id, 'error_code', job.error_code));
  end if;
end;
$$;

-- Renova o heartbeat durante chamadas longas; devolve o status (detecta cancelamento).
create or replace function public.worker_heartbeat_generation(p_job uuid)
returns public.generation_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.generation_status;
begin
  update public.generation_jobs j set heartbeat_at = now()
   where j.id = p_job and j.status = 'running'
  returning j.status into st;
  if not found then
    select j.status into st from public.generation_jobs j where j.id = p_job;
  end if;
  return st;
end;
$$;

-- Devolve o job à fila após erro transitório (o worker tenta de novo com
-- backoff). Mantém os checkpoints; só age sobre jobs em execução.
create or replace function public.worker_release_generation(p_job uuid, p_error_code text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.generation_jobs
     set status = 'queued', heartbeat_at = null, error_code = left(p_error_code, 64), error_message = null
   where id = p_job and status = 'running';
$$;

-- Jobs a re-enfileirar: queued antigos (enfileiramento perdido) ou running sem heartbeat.
create or replace function public.worker_orphan_generations(p_stale_after_seconds integer default 120, p_limit integer default 50)
returns table (job_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id
    from public.generation_jobs j
   where (j.status = 'queued' and j.updated_at < now() - make_interval(secs => p_stale_after_seconds))
      or (j.status = 'running' and coalesce(j.heartbeat_at, j.updated_at) < now() - make_interval(secs => p_stale_after_seconds))
   order by j.created_at
   limit least(greatest(p_limit, 1), 500);
$$;

-- Dados do lead usados pelo pipeline (somente campos necessários).
create or replace function public.worker_generation_context(p_job uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'job', jsonb_build_object('id', j.id, 'organization_id', j.organization_id, 'status', j.status,
                              'steps', j.steps, 'input', j.input, 'attempts', j.attempts, 'prototype_id', j.prototype_id),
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

-- =============================================================================
-- Privilégios
-- =============================================================================
revoke execute on function
  public.ai_budget_status(uuid),
  public.request_site_generation(uuid, uuid, jsonb, text),
  public.cancel_generation(uuid),
  public.retry_generation(uuid),
  public.worker_claim_generation(uuid, integer),
  public.worker_checkpoint_generation(uuid, text, jsonb),
  public.worker_record_ai_call(uuid, jsonb),
  public.worker_ai_budget_ok(uuid),
  public.worker_persist_prototype(uuid, jsonb),
  public.worker_fail_generation(uuid, text, text),
  public.worker_heartbeat_generation(uuid),
  public.worker_release_generation(uuid, text),
  public.worker_orphan_generations(integer, integer),
  public.worker_generation_context(uuid)
from public, anon, authenticated;

grant execute on function
  public.ai_budget_status(uuid),
  public.request_site_generation(uuid, uuid, jsonb, text),
  public.cancel_generation(uuid),
  public.retry_generation(uuid)
to authenticated;

grant execute on function
  public.worker_claim_generation(uuid, integer),
  public.worker_checkpoint_generation(uuid, text, jsonb),
  public.worker_record_ai_call(uuid, jsonb),
  public.worker_ai_budget_ok(uuid),
  public.worker_persist_prototype(uuid, jsonb),
  public.worker_fail_generation(uuid, text, text),
  public.worker_heartbeat_generation(uuid),
  public.worker_release_generation(uuid, text),
  public.worker_orphan_generations(integer, integer),
  public.worker_generation_context(uuid)
to service_role;

revoke execute on function
  app.versions_append_only(), app.ai_generations_append_only(), app.ai_cost_this_month(uuid)
from public, anon, authenticated;
-- generation_steps é usada em CHECKs avaliados com o papel do chamador.
revoke execute on function app.generation_steps() from public, anon;
grant execute on function app.generation_steps() to authenticated, service_role;
