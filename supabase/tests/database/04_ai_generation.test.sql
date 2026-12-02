-- Geração por IA: jobs, chamadas ao LLM, protótipos e versões — RBAC, isolamento,
-- idempotência, orçamento, ciclo de vida do worker e imutabilidade.
begin;
\ir _helpers.psql
select plan(51);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values
  ('admin', tests.create_user('admin@a.test')),
  ('sales', tests.create_user('sales@a.test')),
  ('dev',   tests.create_user('dev@a.test')),
  ('other', tests.create_user('other@b.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org A', 'org-a')).id;
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org B', 'org-b')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_b'), 'Lead B') returning id)
insert into ids select 'lead_b', id from x;
select tests.clear_authentication();

insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org_a'), (select v from ids where k = 'sales'), 'sales'),
  ((select v from ids where k = 'org_a'), (select v from ids where k = 'dev'), 'developer');

select tests.authenticate_as((select v from ids where k = 'sales'));
with x as (insert into public.leads (organization_id, name, niche) values ((select v from ids where k = 'org_a'), 'Padaria Sol', 'Padaria') returning id)
insert into ids select 'lead1', id from x;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Oficina Lua') returning id)
insert into ids select 'lead2', id from x;
select tests.clear_authentication();

-- Estrutura ---------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_class c
            where c.oid in ('public.prototypes'::regclass, 'public.prototype_pages'::regclass, 'public.prototype_versions'::regclass,
                            'public.generation_jobs'::regclass, 'public.ai_generations'::regclass)),
  'RLS habilitada e forçada nas 5 tabelas novas');

-- Solicitação ---------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'sales'));
with r as (select * from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
                                                        '{"instructions":"tom acolhedor"}'::jsonb, 'key-lead1-0001'))
insert into ids select 'job1', job_id from r where created and status = 'queued';
select is((select count(*)::int from ids where k = 'job1'), 1, 'comercial solicita geração (job criado em queued)');

select is((select job_id from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
                                                             '{}'::jsonb, 'key-lead1-0001')),
  (select v from ids where k = 'job1'), 'mesma chave de idempotência retorna o mesmo job');
select is((select created from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
                                                              '{}'::jsonb, 'key-lead1-0002')),
  false, 'lead com geração ativa retorna o job existente (sem duplicar)');
select is((select count(*)::int from public.generation_jobs where lead_id = (select v from ids where k = 'lead1')), 1,
  'apenas um job por lead');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'generation_requested'), 1,
  'atividade de solicitação registrada no lead');

select throws_ok(
  format('insert into public.generation_jobs (organization_id, lead_id, idempotency_key) values (%L, %L, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'), 'direct-insert-1'),
  '42501', null, 'usuário não insere jobs diretamente');
select throws_ok(
  format('select public.worker_claim_generation(%L)', (select v from ids where k = 'job1')),
  '42501', null, 'usuário não executa RPCs do worker');
select throws_ok(
  format('select * from public.request_site_generation(%L, %L, %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'), '[]', 'key-invalid-1'),
  '22023', 'invalid input', 'entrada que não é objeto é rejeitada');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'dev'));
select is((select created from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'),
                                                              '{}'::jsonb, 'key-lead2-0001')),
  true, 'desenvolvedor também solicita geração');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'other'));
select is((select count(*)::int from public.generation_jobs where organization_id = (select v from ids where k = 'org_a')), 0,
  'outra organização não vê os jobs');
select throws_ok(
  format('select * from public.request_site_generation(%L, %L, %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), '{}', 'key-intruder-1'),
  '42501', 'forbidden', 'não-membro não solicita geração');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(
  format('select * from public.request_site_generation(%L, %L, %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead_b'), '{}', 'key-crossorg-1'),
  'P0002', 'lead not found', 'lead de outra organização não é aceito');
select tests.clear_authentication();

-- Orçamento -------------------------------------------------------------------------------
update public.organizations set ai_monthly_budget_micros = 0 where id = (select v from ids where k = 'org_b');
select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(
  format('select * from public.request_site_generation(%L, %L, %L::jsonb, %L)',
    (select v from ids where k = 'org_b'), (select v from ids where k = 'lead_b'), '{}', 'key-budget-01'),
  'P0001', 'monthly ai budget exceeded', 'orçamento mensal esgotado bloqueia a solicitação');
select tests.clear_authentication();

-- Worker: reivindicação, checkpoint, custo ----------------------------------------------------
set local role service_role;
select is((select (public.worker_claim_generation((select v from ids where k = 'job1'))).status::text), 'running',
  'worker reivindica o job (running)');
select ok((public.worker_claim_generation((select v from ids where k = 'job1'))).id is null,
  'segunda reivindicação com heartbeat recente não executa em duplicidade');
select is(public.worker_checkpoint_generation((select v from ids where k = 'job1'), 'analyze_lead', '{"summary":"ok"}'::jsonb)::text,
  'running', 'checkpoint gravado com o job em execução');
select is((select steps->'analyze_lead'->'output'->>'summary' from public.generation_jobs where id = (select v from ids where k = 'job1')),
  'ok', 'saída da etapa persistida no checkpoint');
select throws_ok(
  format('select public.worker_checkpoint_generation(%L, %L, %L::jsonb)', (select v from ids where k = 'job1'), 'hack', '{}'),
  '22023', 'invalid step', 'etapa desconhecida é rejeitada');

select ok(public.worker_record_ai_call((select v from ids where k = 'job1'), jsonb_build_object(
  'step', 'analyze_lead', 'attempt', 1, 'provider', 'anthropic', 'model', 'claude-opus-5-5', 'prompt_id', 'analyze_lead',
  'prompt_version', 1, 'prompt_hash', repeat('a', 64), 'input_tokens', 1000, 'output_tokens', 500,
  'cost_micros', 14000, 'latency_ms', 900, 'stop_reason', 'end_turn', 'output', '{"summary":"ok"}'::jsonb)) > 0,
  'chamada ao LLM registrada');
select is((select cost_micros from public.generation_jobs where id = (select v from ids where k = 'job1')), 14000::bigint,
  'custo acumulado no job');
select is((select sum(cost_micros)::bigint from public.usage_records where reference_id = (select v from ids where k = 'job1') and kind = 'ai.llm_call'),
  14000::bigint, 'custo registrado em usage_records');
select throws_ok(
  format('update public.ai_generations set cost_micros = 0 where job_id = %L', (select v from ids where k = 'job1')),
  '42501', 'ai_generations is append-only', 'ai_generations é append-only');
reset role;

select tests.authenticate_as((select v from ids where k = 'sales'));
select is((select count(*)::int from public.ai_generations), 0, 'comercial não vê custos/saídas brutas do LLM');
select is((select used_micros from public.ai_budget_status((select v from ids where k = 'org_a'))), 14000::bigint,
  'situação do orçamento reflete o gasto do mês');
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'admin'));
select is((select count(*)::int from public.ai_generations), 1, 'admin vê as chamadas ao LLM');
select tests.clear_authentication();

-- Cancelamento e retomada ----------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'dev'));
select throws_ok(
  format('select public.cancel_generation(%L)', (select v from ids where k = 'job1')),
  '42501', 'forbidden', 'desenvolvedor não cancela geração solicitada por outra pessoa');
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'sales'));
select lives_ok(format('select public.cancel_generation(%L)', (select v from ids where k = 'job1')),
  'solicitante cancela a própria geração');
select tests.clear_authentication();

set local role service_role;
select is(public.worker_checkpoint_generation((select v from ids where k = 'job1'), 'segment', '{"x":1}'::jsonb)::text,
  'canceled', 'worker detecta o cancelamento no checkpoint seguinte');
select ok((select not (steps ? 'segment') from public.generation_jobs where id = (select v from ids where k = 'job1')),
  'checkpoint não é gravado após o cancelamento');
reset role;

select tests.authenticate_as((select v from ids where k = 'sales'));
select is((select status::text from public.retry_generation((select v from ids where k = 'job1'))), 'queued',
  'geração cancelada pode ser retomada');
select ok((select steps ? 'analyze_lead' from public.generation_jobs where id = (select v from ids where k = 'job1')),
  'retomada preserva os checkpoints das etapas concluídas');
select throws_ok(
  format('select * from public.retry_generation(%L)', (select v from ids where k = 'job1')),
  'P0001', 'job cannot be retried', 'job ativo não é retomado novamente');
select tests.clear_authentication();

-- Persistência do protótipo ----------------------------------------------------------------------
set local role service_role;
select ok((public.worker_claim_generation((select v from ids where k = 'job1'))).id is not null, 'worker reivindica o job retomado');
insert into ids select 'proto1', public.worker_persist_prototype((select v from ids where k = 'job1'), '{
  "schemaVersion": 1,
  "theme": {"colors": {"primary": "#123456"}},
  "globals": {},
  "pages": [
    {"path": "/", "title": "Início", "root": {"id": "r1", "type": "page", "children": []}, "seo": {"title": "Padaria Sol"}},
    {"path": "/contato", "title": "Contato", "root": {"id": "r2", "type": "page", "children": []}}
  ]}'::jsonb);
select is((select status::text from public.generation_jobs where id = (select v from ids where k = 'job1')), 'succeeded',
  'job concluído após persistir o protótipo');
select is((select count(*)::int from public.prototype_pages where prototype_id = (select v from ids where k = 'proto1')), 2,
  'páginas persistidas');
select is((select v.number from public.prototypes p join public.prototype_versions v on v.id = p.current_version_id
            where p.id = (select v from ids where k = 'proto1')), 1, 'versão inicial criada e apontada como atual');
select is(public.worker_persist_prototype((select v from ids where k = 'job1'), '{}'::jsonb), (select v from ids where k = 'proto1'),
  'persistência é idempotente');
select throws_ok(
  format('update public.prototype_versions set reason = %L where prototype_id = %L', 'manual', (select v from ids where k = 'proto1')),
  '42501', 'prototype_versions is immutable', 'versões são imutáveis');

-- Falha e órfãos
select lives_ok(format('select public.worker_fail_generation(%L, %L, %L)', (select v from ids where k = 'lead2'), 'x', 'y'),
  'falhar job inexistente não tem efeito');
update public.generation_jobs set status = 'running', heartbeat_at = now() - interval '10 minutes'
 where lead_id = (select v from ids where k = 'lead2');
select ok((select exists(select 1 from public.worker_orphan_generations(120) o join public.generation_jobs j on j.id = o.job_id
                           where j.lead_id = (select v from ids where k = 'lead2'))),
  'job em execução sem heartbeat é detectado como órfão');
select is(public.worker_heartbeat_generation((select id from public.generation_jobs where lead_id = (select v from ids where k = 'lead2'))),
  'running'::public.generation_status, 'heartbeat renovado devolve o status');
select ok((select heartbeat_at > now() - interval '1 minute' from public.generation_jobs where lead_id = (select v from ids where k = 'lead2')),
  'heartbeat atualizado');
select public.worker_release_generation((select id from public.generation_jobs where lead_id = (select v from ids where k = 'lead2')), 'llm_unavailable');
select is((select status from public.generation_jobs where lead_id = (select v from ids where k = 'lead2')),
  'queued'::public.generation_status, 'erro transitório devolve o job à fila');
select ok((public.worker_claim_generation((select id from public.generation_jobs where lead_id = (select v from ids where k = 'lead2')))).id is not null,
  'job devolvido pode ser reivindicado de novo');
select public.worker_fail_generation((select id from public.generation_jobs where lead_id = (select v from ids where k = 'lead2')),
  'provider_error', 'Falha no provedor');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead2') and type = 'generation_failed'), 1,
  'falha registrada na linha do tempo do lead');
reset role;

-- Leitura dos protótipos ---------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'dev'));
select is((select count(*)::int from public.prototypes), 1, 'membro vê o protótipo da organização');
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
select is((select count(*)::int from public.prototype_pages where prototype_id = (select v from ids where k = 'proto1')), 0,
  'outra organização não vê as páginas');
select tests.clear_authentication();

-- Correção: excluir usuário autor não é bloqueado pelos triggers de imutabilidade
insert into public.lead_notes (organization_id, lead_id, author_id, body)
values ((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), (select v from ids where k = 'sales'), 'Nota');
select lives_ok(format('delete from auth.users where id = %L', (select v from ids where k = 'sales')),
  'excluir usuário que criou lead, nota e geração é permitido (autoria vira null)');
select is((select count(*)::int from public.audit_logs where actor_id = (select v from ids where k = 'sales')), 0,
  'auditoria do usuário excluído é anonimizada (actor_id null), não apagada');
select throws_ok(
  format('update public.audit_logs set action = %L where organization_id = %L', 'x.y', (select v from ids where k = 'org_a')),
  '42501', 'audit_logs is append-only', 'auditoria continua imutável para qualquer outra alteração');

select * from finish();
rollback;
