-- Exclusão definitiva do lead (com os sites dele), rascunho do editor com
-- controle de revisão, versões manuais, integrações tipadas e scripts com aprovação.
begin;
\ir _helpers.psql
select plan(27);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values
  ('admin', tests.create_user('admin@e.test')),
  ('sales', tests.create_user('sales@e.test')),
  ('dev', tests.create_user('dev@e.test')),
  ('other', tests.create_user('other@e.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org E', 'org-e')).id;
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org F', 'org-f')).id;
select tests.clear_authentication();
insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org'), (select v from ids where k = 'sales'), 'sales'),
  ((select v from ids where k = 'org'), (select v from ids where k = 'dev'), 'developer');

create temp table doc (d jsonb) on commit drop;
grant all on doc to authenticated;
insert into doc values ('{
  "schemaVersion": 1, "language": "pt-BR", "business": {"name": "Padaria Sol", "phone": "(11) 99999-0000"},
  "theme": {"colors": {}, "typography": {}, "radius": "md", "spacing": "normal", "shadows": "soft"},
  "globals": {"header": {"id": "n1", "type": "header", "props": {}}, "footer": {"id": "n2", "type": "footer", "props": {}}},
  "pages": [{"id": "p0001", "path": "/", "title": "Início", "seo": {"title": "Padaria Sol", "description": "x"},
             "root": {"id": "n3", "type": "page", "props": {}, "children": []}}]
}');

select tests.authenticate_as((select v from ids where k = 'sales'));
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org'), 'Padaria Sol') returning id)
insert into ids select 'lead', id from x;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org'), 'Oficina Lua') returning id)
insert into ids select 'lead2', id from x;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org'), (select v from ids where k = 'lead'),
                                                          (select d from doc), '{"score": 100, "issues": []}'::jsonb, 'tpl-del-00001'))
insert into ids select 'proto', prototype_id from r;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org'), (select v from ids where k = 'lead2'),
                                                          (select d from doc), '{"score": 100, "issues": []}'::jsonb, 'tpl-del-00002'))
insert into ids select 'proto2', prototype_id from r;
select tests.clear_authentication();

-- business/language copiados da versão para o rascunho -------------------------------
select is((select business->>'name' from public.prototypes where id = (select v from ids where k = 'proto')), 'Padaria Sol',
  'dados do negócio vão para o rascunho');

-- Rascunho ---------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'sales'));
select throws_ok(format('select public.save_prototype_draft(%L, 1, %L)', (select v from ids where k = 'proto'), (select d from doc)),
  '42501', null, 'comercial não edita o site');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'dev'));
select is(public.save_prototype_draft((select v from ids where k = 'proto'), 1,
  jsonb_set((select d from doc), '{pages,0,title}', '"Home"'), '{"seo": {"siteName": "Padaria Sol"}}'::jsonb), 2,
  'desenvolvedor salva e recebe a nova revisão');
select is((select title from public.prototype_pages where prototype_id = (select v from ids where k = 'proto')), 'Home',
  'páginas substituídas');
select is((select settings->'seo'->>'siteName' from public.prototypes where id = (select v from ids where k = 'proto')), 'Padaria Sol',
  'configurações do site gravadas');
select throws_ok(format('select public.save_prototype_draft(%L, 1, %L)', (select v from ids where k = 'proto'), (select d from doc)),
  'P0001', 'revision conflict', 'revisão desatualizada é recusada (conflito)');
select throws_ok(format('select public.save_prototype_draft(%L, 2, %L)', (select v from ids where k = 'proto'), '{"schemaVersion": 2}'),
  '22023', 'invalid document', 'documento inválido é recusado');
select is(public.create_prototype_version((select v from ids where k = 'proto')), 2, 'versão manual criada');
select is((select snapshot->'pages'->0->>'title' from public.prototype_versions
            where prototype_id = (select v from ids where k = 'proto') and number = 2), 'Home', 'snapshot reflete o rascunho');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select public.save_prototype_draft(%L, 2, %L)', (select v from ids where k = 'proto'), (select d from doc)),
  '42501', null, 'outra organização não edita');
select tests.clear_authentication();

-- Integrações ------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'dev'));
select lives_ok(format('select public.set_prototype_integration(%L, %L, %L)', (select v from ids where k = 'proto'), 'ga4', 'G-ABC12345'),
  'GA4 salvo pelo ID');
select throws_ok(format('select public.set_prototype_integration(%L, %L, %L)', (select v from ids where k = 'proto'), 'ga4', '<script>'),
  '22023', 'invalid integration id', 'ID inválido é recusado');
select throws_ok(format('select public.set_prototype_integration(%L, %L, %L)', (select v from ids where k = 'proto'), 'custom', '1'),
  '22023', 'invalid provider', 'provedor desconhecido é recusado');
select lives_ok(format('select public.set_prototype_integration(%L, %L, null)', (select v from ids where k = 'proto'), 'ga4'),
  'ID vazio remove a integração');
select is((select count(*)::int from public.prototype_integrations where prototype_id = (select v from ids where k = 'proto')), 0,
  'integração removida');

-- Scripts ----------------------------------------------------------------------------
insert into ids select 'script', public.save_prototype_script((select v from ids where k = 'proto'), null, 'Chat', 'body_end',
  'console.log(1)', array['https://widget.example.com']);
select is((select enabled from public.prototype_scripts where id = (select v from ids where k = 'script')), false,
  'script nasce desativado');
select throws_ok(format('select public.set_prototype_script_enabled(%L, true)', (select v from ids where k = 'script')),
  '42501', null, 'desenvolvedor não ativa script');
select throws_ok(format('select public.save_prototype_script(%L, null, %L, %L, %L, %L)', (select v from ids where k = 'proto'),
  'X', 'head', 'x', array['http://inseguro.com']), '22023', 'invalid script', 'origem sem https é recusada');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select lives_ok(format('select public.set_prototype_script_enabled(%L, true)', (select v from ids where k = 'script')), 'admin aprova');
select lives_ok(format('select public.save_prototype_script(%L, %L, %L, %L, %L, %L)', (select v from ids where k = 'proto'),
  (select v from ids where k = 'script'), 'Chat', 'body_end', 'console.log(2)', '{}'::text[]), 'admin altera o script');
select is((select enabled from public.prototype_scripts where id = (select v from ids where k = 'script')), false,
  'qualquer alteração exige nova aprovação');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'sales'));
select is((select count(*)::int from public.prototype_scripts), 0, 'comercial não lê scripts');

-- Exclusão do lead -------------------------------------------------------------------
select throws_ok(format('select * from public.delete_lead(%L, %L)', (select v from ids where k = 'org'), (select v from ids where k = 'lead')),
  '42501', null, 'comercial não exclui definitivamente');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select is((select prototypes from public.delete_lead((select v from ids where k = 'org'), (select v from ids where k = 'lead'))), 1,
  'admin exclui o lead e o protótipo dele');
select tests.clear_authentication();

select is((select count(*)::int from public.prototypes where id = (select v from ids where k = 'proto')), 0, 'protótipo removido');
select is((select count(*)::int from public.prototype_versions where prototype_id = (select v from ids where k = 'proto'))
        + (select count(*)::int from public.prototype_scripts where prototype_id = (select v from ids where k = 'proto'))
        + (select count(*)::int from public.generation_jobs where lead_id = (select v from ids where k = 'lead')), 0,
  'versões, scripts e gerações do lead removidos');
select is((select count(*)::int from public.prototypes where id = (select v from ids where k = 'proto2')), 1,
  'site de outro lead continua');

select * from finish();
rollback;
