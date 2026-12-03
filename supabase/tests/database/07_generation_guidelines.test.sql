-- Diretrizes de geração: permissões, limites, auditoria, isolamento e cópia no job.
begin;
\ir _helpers.psql
select plan(18);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids values
  ('admin', tests.create_user('admin@g.test')),
  ('sales', tests.create_user('sales@g.test')),
  ('other', tests.create_user('other@g.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org G', 'org-g')).id;
select tests.clear_authentication();
insert into public.organization_members (organization_id, user_id, role)
values ((select v from ids where k = 'org_a'), (select v from ids where k = 'sales'), 'sales');

select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org Outra', 'org-outra')).id;
select tests.clear_authentication();

-- Criação ---------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'g1', public.save_generation_guideline((select v from ids where k = 'org_a'), null, '  Tom de voz  ', '',
  '# Tom\nFale de forma próxima.', array['food', 'food', 'beauty'], true, 'text', 'ignorado.md');
select is((select title from public.generation_guidelines where id = (select v from ids where k = 'g1')), 'Tom de voz', 'título normalizado');
select is((select segments from public.generation_guidelines where id = (select v from ids where k = 'g1')), array['beauty', 'food'],
  'segmentos sem repetição e ordenados');
select ok((select source_filename is null and description is null from public.generation_guidelines where id = (select v from ids where k = 'g1')),
  'texto não guarda nome de arquivo; descrição vazia vira null');

insert into ids select 'g2', public.save_generation_guideline((select v from ids where k = 'org_a'), null, 'Skill de design', 'Princípios visuais',
  repeat('a', 12000), '{}', true, 'file', 'design.md');
select is((select source_filename from public.generation_guidelines where id = (select v from ids where k = 'g2')), 'design.md', 'arquivo registra o nome');

select throws_ok(format('select public.save_generation_guideline(%L, null, %L, null, %L, %L, true, %L, null)',
  (select v from ids where k = 'org_a'), 'X', 'conteúdo', '{inexistente}', 'text'), '23514', null, 'segmento fora do catálogo é rejeitado');
select throws_ok(format('select public.save_generation_guideline(%L, null, %L, null, %L, %L, true, %L, null)',
  (select v from ids where k = 'org_a'), 'X', repeat('b', 50001), '{}', 'text'), '23514', null, 'conteúdo acima de 50 mil caracteres é rejeitado');

-- Limite do total ativo: 50 mil + 12 mil > 60 mil.
insert into ids select 'g3', public.save_generation_guideline((select v from ids where k = 'org_a'), null, 'Grande', null,
  repeat('c', 50000), '{}', false, 'text', null);
select throws_ok(format('select public.set_generation_guideline_enabled(%L, true)', (select v from ids where k = 'g3')),
  'P0001', 'active guidelines too large', 'ativar acima do total permitido é bloqueado');
select ok(not (select enabled from public.generation_guidelines where id = (select v from ids where k = 'g3')), 'continua desativada');

-- Edição -----------------------------------------------------------------------------
select lives_ok(format('select public.save_generation_guideline(%L, %L, %L, null, %L, %L, null, %L, null)',
  (select v from ids where k = 'org_a'), (select v from ids where k = 'g2'), 'Skill de design v2', 'novo', '{}', 'file'),
  'admin edita');
select is((select source_filename || '|' || title from public.generation_guidelines where id = (select v from ids where k = 'g2')),
  'design.md|Skill de design v2', 'edição mantém o arquivo de origem');
select throws_ok(format('select public.save_generation_guideline(%L, %L, %L, null, %L, %L, null, %L, null)',
  (select v from ids where k = 'org_b'), (select v from ids where k = 'g2'), 'X', 'y', '{}', 'text'),
  '42501', null, 'não edita diretriz pela organização de outra pessoa');
select ok((select count(*) >= 3 from public.audit_logs where organization_id = (select v from ids where k = 'org_a') and action like 'guideline.%'),
  'alterações auditadas');
select tests.clear_authentication();

-- Papéis e isolamento --------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'sales'));
select is((select count(*)::int from public.generation_guidelines), 3, 'vendedor lê as diretrizes da organização');
select throws_ok(format('select public.save_generation_guideline(%L, null, %L, null, %L, %L, true, %L, null)',
  (select v from ids where k = 'org_a'), 'X', 'y', '{}', 'text'), '42501', null, 'vendedor não cria diretriz');
select throws_ok('update public.generation_guidelines set title = ''x''', '42501', null, 'escrita direta na tabela é negada');

select tests.clear_authentication();

-- Cópia no job: só as ativas ------------------------------------------

select tests.authenticate_as((select v from ids where k = 'admin'));
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Padaria Diretriz') returning id)
insert into ids select 'lead', id from x;
insert into ids select 'job', job_id from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead'),
  '{}'::jsonb, 'guide-job-0002');
select is((select jsonb_agg(e->>'title' order by e->>'title') from public.generation_jobs j, jsonb_array_elements(j.guidelines) e where j.id = (select v from ids where k = 'job')),
  '["Skill de design v2", "Tom de voz"]'::jsonb, 'job guarda só as diretrizes ativas');
select tests.clear_authentication();

select is((select e->>'content' from jsonb_array_elements((public.worker_generation_context((select v from ids where k = 'job')))->'job'->'guidelines') e
            where e->>'title' = 'Tom de voz'),
  E'# Tom\\nFale de forma próxima.', 'contexto do worker inclui o conteúdo');

select tests.authenticate_as((select v from ids where k = 'other'));
select is((select count(*)::int from public.generation_guidelines), 0, 'outra organização não vê as diretrizes');
select tests.clear_authentication();

select * from finish();
rollback;
