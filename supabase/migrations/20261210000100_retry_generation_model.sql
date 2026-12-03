-- Tentar novamente com outro modelo de IA (OpenRouter), reaproveitando as
-- etapas já concluídas. p_model: null = mantém o modelo do pedido; '' = volta
-- ao padrão do worker; id = troca o modelo (generation_jobs.input.model).

drop function if exists public.retry_generation(uuid);

create or replace function public.retry_generation(p_job uuid, p_model text default null)
returns table (job_id uuid, status public.generation_status)
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.generation_jobs;
  budget bigint;
  next_input jsonb;
begin
  select * into job from public.generation_jobs where id = p_job;
  if not found then
    raise exception 'job not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(job.organization_id, '{admin,manager,developer,sales}');

  if p_model is not null and p_model <> ''
     and (char_length(p_model) > 120 or p_model !~* '^[a-z0-9][a-z0-9._-]{0,40}/[a-z0-9][a-z0-9._:-]{0,80}$') then
    raise exception 'invalid model id' using errcode = '22023', hint = 'invalid_model';
  end if;
  if job.engine <> 'ai' then
    raise exception 'job cannot be retried' using errcode = 'P0001', hint = 'generation_not_retryable';
  end if;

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

  next_input := case
    when p_model is null then job.input
    when p_model = '' then job.input - 'model'
    else job.input || jsonb_build_object('model', p_model)
  end;

  update public.generation_jobs
     set status = 'queued', error_code = null, error_message = null, finished_at = null, heartbeat_at = null,
         input = next_input
   where id = p_job;
  perform app.audit(job.organization_id, 'generation.retried', 'generation_job', p_job::text,
    jsonb_build_object('from_step', job.current_step, 'model', next_input->'model'));
  return query select job.id, 'queued'::public.generation_status;
end;
$$;

revoke all on function public.retry_generation(uuid, text) from public, anon;
grant execute on function public.retry_generation(uuid, text) to authenticated;
