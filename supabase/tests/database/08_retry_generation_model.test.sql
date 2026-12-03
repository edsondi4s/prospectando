-- Tentar novamente com outro modelo: troca/limpa input.model, valida o id e mantém os checkpoints.
begin;
\ir _helpers.psql
select plan(8);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values ('admin', tests.create_user('admin@m.test')), ('other', tests.create_user('other@m.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org M', 'org-m')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org'), 'Padaria Modelo') returning id)
insert into ids select 'lead', id from x;
insert into ids select 'job', job_id from public.request_site_generation((select v from ids where k = 'org'), (select v from ids where k = 'lead'),
  '{"instructions": "Tom leve", "model": "nvidia/nemotron-3.5-super-vl:free"}'::jsonb, 'retry-model-0001');
select tests.clear_authentication();

-- Worker conclui uma etapa e falha.
set local role service_role;
select ok((public.worker_claim_generation((select v from ids where k = 'job'))).id is not null, 'worker reivindica');
select is(public.worker_checkpoint_generation((select v from ids where k = 'job'), 'analyze_lead', '{"ok":1}'::jsonb)::text, 'running', 'checkpoint salvo');
select lives_ok(format('select public.worker_fail_generation(%L, %L, %L)', (select v from ids where k = 'job'), 'llm_invalid_output', 'falhou'), 'job falha');
reset role;

select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(format('select * from public.retry_generation(%L, %L)', (select v from ids where k = 'job'), 'x; drop table'),
  '22023', 'invalid model id', 'id de modelo inválido é recusado');
select is((select status::text from public.retry_generation((select v from ids where k = 'job'), 'google/gemini-2.5-flash')), 'queued',
  'retoma com outro modelo');
select is((select input from public.generation_jobs where id = (select v from ids where k = 'job')),
  '{"instructions": "Tom leve", "model": "google/gemini-2.5-flash"}'::jsonb, 'troca só o modelo e mantém as orientações');
select ok((select steps ? 'analyze_lead' from public.generation_jobs where id = (select v from ids where k = 'job')),
  'etapas concluídas são reaproveitadas');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select * from public.retry_generation(%L, %L)', (select v from ids where k = 'job'), 'google/gemini-2.5-flash'),
  '42501', null, 'outra organização não retoma o job');
select tests.clear_authentication();

select * from finish();
rollback;
