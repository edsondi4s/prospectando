-- =============================================================================
-- Geração por modelo pronto (sem IA)
--
-- O app web monta o SiteDocument de forma determinística a partir dos dados
-- reais do lead e de um modelo por segmento (packages/site-schema/starter),
-- valida e audita no servidor e grava aqui. Não usa fila, worker nem LLM e
-- não consome orçamento de IA.
-- =============================================================================

-- Motor da geração: 'ai' (pipeline do worker) ou 'template' (modelo pronto).
alter table public.generation_jobs
  add column engine text not null default 'ai' check (engine in ('ai', 'template'));

drop trigger generation_jobs_immutable on public.generation_jobs;
create trigger generation_jobs_immutable
  before update on public.generation_jobs
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'kind', 'idempotency_key', 'created_at', 'engine');

-- Versões criadas a partir de modelo pronto têm motivo próprio.
alter table public.prototype_versions drop constraint prototype_versions_reason_check;
alter table public.prototype_versions add constraint prototype_versions_reason_check
  check (reason in ('generation', 'template', 'manual', 'autosave', 'publish', 'restore'));

-- retry_generation não muda: jobs por modelo já nascem concluídos e só falhos/cancelados podem ser retomados.

-- Cria o protótipo de um lead a partir de um documento montado por modelo.
-- Idempotente por (org, chave). O documento é validado e auditado no servidor
-- (parseSiteDocument + auditSiteDocument); aqui ficam as checagens estruturais
-- e de tamanho. O conteúdo das árvores é revalidado na leitura.
create or replace function public.create_template_prototype(
  p_org uuid,
  p_lead uuid,
  p_document jsonb,
  p_audit jsonb,
  p_idempotency_key text
)
returns table (job_id uuid, prototype_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.generation_jobs;
  lead_name text;
  new_job uuid;
  proto_id uuid;
  version_id uuid;
  page jsonb;
  pos smallint := 0;
begin
  perform app.require_role(p_org, '{admin,manager,developer,sales}');
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{8,80}$' then
    raise exception 'invalid idempotency key' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' or pg_column_size(p_document) > 4194304
     or (p_document->>'schemaVersion') is distinct from '1'
     or jsonb_typeof(p_document->'theme') is distinct from 'object'
     or jsonb_typeof(p_document->'globals') is distinct from 'object'
     or jsonb_typeof(p_document->'pages') is distinct from 'array'
     or jsonb_array_length(p_document->'pages') not between 1 and 12 then
    raise exception 'invalid document' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_audit is null or jsonb_typeof(p_audit) <> 'object' or pg_column_size(p_audit) > 65536 then
    raise exception 'invalid audit' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  -- Serializa as solicitações da organização (unicidade por lead e por chave).
  perform 1 from public.organizations o where o.id = p_org for update;

  select l.name into lead_name from public.leads l
   where l.id = p_lead and l.organization_id = p_org and l.deleted_at is null;
  if not found then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  select * into existing from public.generation_jobs j
   where j.organization_id = p_org and j.idempotency_key = p_idempotency_key;
  if found then
    return query select existing.id, existing.prototype_id, false;
    return;
  end if;

  if exists (select 1 from public.generation_jobs j
              where j.lead_id = p_lead and j.organization_id = p_org and j.status in ('queued', 'running')) then
    raise exception 'another generation is active' using errcode = 'P0001', hint = 'generation_active';
  end if;

  insert into public.prototypes (organization_id, lead_id, name, status, schema_version, theme, globals, created_by)
  values (p_org, p_lead, left(lead_name, 120), 'draft', 1, p_document->'theme', p_document->'globals', auth.uid())
  returning id into proto_id;

  for page in select * from jsonb_array_elements(p_document->'pages') loop
    insert into public.prototype_pages (organization_id, prototype_id, path, title, position, content, seo)
    values (p_org, proto_id, page->>'path', page->>'title', pos, page->'root', coalesce(page->'seo', '{}'::jsonb));
    pos := pos + 1;
  end loop;

  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (p_org, proto_id, 1, p_document, 1, 'template', auth.uid())
  returning id into version_id;
  update public.prototypes set current_version_id = version_id where id = proto_id;

  insert into public.generation_jobs (organization_id, lead_id, prototype_id, engine, status, current_step, steps,
                                      idempotency_key, requested_by, started_at, finished_at)
  values (p_org, p_lead, proto_id, 'template', 'succeeded', 'persist',
          jsonb_build_object('validation', jsonb_build_object('output', p_audit, 'finished_at', now())),
          p_idempotency_key, auth.uid(), now(), now())
  returning id into new_job;

  perform app.lead_activity(p_org, p_lead, 'generation_succeeded',
                            jsonb_build_object('job_id', new_job, 'prototype_id', proto_id, 'engine', 'template'));
  perform app.audit(p_org, 'generation.template_created', 'prototype', proto_id::text,
                    jsonb_build_object('job_id', new_job, 'lead_id', p_lead));

  return query select new_job, proto_id, true;
end;
$$;

revoke all on function public.create_template_prototype(uuid, uuid, jsonb, jsonb, text) from public, anon;
grant execute on function public.create_template_prototype(uuid, uuid, jsonb, jsonb, text) to authenticated;
