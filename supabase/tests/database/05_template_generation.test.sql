-- Geração por modelo pronto: RBAC, isolamento, idempotência, validação estrutural
-- e convivência com a geração por IA.
begin;
\ir _helpers.psql
select plan(14);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values
  ('admin', tests.create_user('admin@t.test')),
  ('sales', tests.create_user('sales@t.test')),
  ('other', tests.create_user('other@t.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org T', 'org-t')).id;
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org U', 'org-u')).id;
select tests.clear_authentication();

insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org_a'), (select v from ids where k = 'sales'), 'sales');

select tests.authenticate_as((select v from ids where k = 'sales'));
with x as (insert into public.leads (organization_id, name, niche) values ((select v from ids where k = 'org_a'), 'Padaria Lua', 'Padaria') returning id)
insert into ids select 'lead1', id from x;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Oficina Sol') returning id)
insert into ids select 'lead2', id from x;
select tests.clear_authentication();

create temp table doc (d jsonb) on commit drop;
grant all on doc to authenticated;
insert into doc values ('{
  "schemaVersion": 1, "language": "pt-BR", "business": {"name": "Padaria Lua"},
  "theme": {"colors": {}, "typography": {}, "radius": "md", "spacing": "normal", "shadows": "soft"},
  "globals": {"header": {"id": "n1", "type": "header", "props": {}}, "footer": {"id": "n2", "type": "footer", "props": {}}},
  "pages": [{"id": "p0001", "path": "/", "title": "Início", "seo": {"title": "Padaria Lua", "description": "x"},
             "root": {"id": "n3", "type": "page", "props": {}, "children": []}}]
}');

-- Criação --------------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'sales'));
with r as (select * from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
                                                          (select d from doc), '{"score": 100, "issues": []}'::jsonb, 'tpl-lead1-0001'))
insert into ids select 'proto1', prototype_id from r where created;
select is((select count(*)::int from ids where k = 'proto1'), 1, 'comercial cria site por modelo');

select is((select engine || '/' || status from public.generation_jobs where prototype_id = (select v from ids where k = 'proto1')),
  'template/succeeded', 'job registrado como modelo pronto e concluído');
select is((select reason from public.prototype_versions where prototype_id = (select v from ids where k = 'proto1')),
  'template', 'versão 1 com motivo "template"');
select is((select count(*)::int from public.prototype_pages where prototype_id = (select v from ids where k = 'proto1')), 1,
  'páginas gravadas');
select is((select steps->'validation'->'output'->>'score' from public.generation_jobs where prototype_id = (select v from ids where k = 'proto1')),
  '100', 'auditoria guardada no job');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'generation_succeeded'), 1,
  'atividade registrada no lead');

select is((select prototype_id from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
                                                                     (select d from doc), '{}'::jsonb, 'tpl-lead1-0001')),
  (select v from ids where k = 'proto1'), 'mesma chave de idempotência retorna o mesmo protótipo');
select is((select count(*)::int from public.prototypes where lead_id = (select v from ids where k = 'lead1')), 1,
  'repetição com a mesma chave não duplica');

select throws_ok(
  format('select * from public.create_template_prototype(%L, %L, %L::jsonb, %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'), '{"schemaVersion": 1, "pages": []}', '{}', 'tpl-invalid-01'),
  '22023', 'invalid document', 'documento sem páginas é rejeitado');

-- Não convive com uma geração por IA em andamento.
select ok((select created from public.request_site_generation((select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'),
                                                              '{}'::jsonb, 'ai-lead2-0001')), 'geração por IA em andamento no lead 2');
select throws_ok(
  format('select * from public.create_template_prototype(%L, %L, (select d from doc), %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead2'), '{}', 'tpl-lead2-0001'),
  'P0001', 'another generation is active', 'modelo pronto não é criado durante geração por IA');
select throws_ok(
  format('insert into public.prototypes (organization_id, name, schema_version, theme) values (%L, %L, 1, %L::jsonb)',
    (select v from ids where k = 'org_a'), 'Direto', '{}'),
  '42501', null, 'usuário não grava protótipos diretamente');
select tests.clear_authentication();

-- Isolamento -----------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(
  format('select * from public.create_template_prototype(%L, %L, (select d from doc), %L::jsonb, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), '{}', 'tpl-intruder-1'),
  '42501', 'forbidden', 'não-membro não cria site em outra organização');
select throws_ok(
  format('select * from public.create_template_prototype(%L, %L, (select d from doc), %L::jsonb, %L)',
    (select v from ids where k = 'org_b'), (select v from ids where k = 'lead1'), '{}', 'tpl-crossorg-1'),
  'P0002', 'lead not found', 'lead de outra organização não é aceito');
select tests.clear_authentication();

select * from finish();
rollback;
