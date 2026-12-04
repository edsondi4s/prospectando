-- Exclusão em lote de leads (com os sites) e de protótipos: papel exigido,
-- isolamento entre organizações, auditoria por item e limite de itens.
begin;
\ir _helpers.psql
select plan(16);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values
  ('admin', tests.create_user('admin@bulk.test')),
  ('sales', tests.create_user('sales@bulk.test')),
  ('other', tests.create_user('other@bulk.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org Lote', 'org-lote')).id;
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org Outra', 'org-outra')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_b'), 'Lead de outra org') returning id)
insert into ids select 'lead_b', id from x;
select tests.clear_authentication();
insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org'), (select v from ids where k = 'sales'), 'sales');

create temp table doc (d jsonb) on commit drop;
grant all on doc to authenticated;
insert into doc values ('{
  "schemaVersion": 1, "language": "pt-BR", "business": {"name": "Lote"},
  "theme": {"colors": {}, "typography": {}, "radius": "md", "spacing": "normal", "shadows": "soft"},
  "globals": {"header": {"id": "n1", "type": "header", "props": {}}, "footer": {"id": "n2", "type": "footer", "props": {}}},
  "pages": [{"id": "p0001", "path": "/", "title": "Início", "seo": {"title": "Lote", "description": "x"},
             "root": {"id": "n3", "type": "page", "props": {}, "children": []}}]
}');

-- Três leads, cada um com um site; um quarto lead sem site.
select tests.authenticate_as((select v from ids where k = 'sales'));
with x as (insert into public.leads (organization_id, name)
           select (select v from ids where k = 'org'), 'Lead ' || g from generate_series(1, 4) g returning id, name)
insert into ids select 'lead' || split_part(name, ' ', 2), id from x;
insert into ids
  select 'proto' || g, (select prototype_id from public.create_template_prototype((select v from ids where k = 'org'),
          (select v from ids where k = 'lead' || g), (select d from doc), '{"score": 100, "issues": []}'::jsonb, 'tpl-bulk-0000' || g))
    from generate_series(1, 3) g;

-- Papel ------------------------------------------------------------------------------
select throws_ok(format('select * from public.delete_leads(%L, %L)', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'lead1')]), '42501', null, 'comercial não exclui leads em lote');
select throws_ok(format('select * from public.delete_prototypes(%L, %L)', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'proto1')]), '42501', null, 'comercial não exclui protótipos');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select * from public.delete_leads(%L, %L)', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'lead1')]), '42501', null, 'quem não é membro não exclui');
select tests.clear_authentication();

-- Protótipos em lote -----------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'admin'));
select is((select prototypes from public.delete_prototypes((select v from ids where k = 'org'),
  array[(select v from ids where k = 'proto1'), (select v from ids where k = 'proto2')])), 2, 'admin exclui dois protótipos');
select tests.clear_authentication();
select is((select count(*)::int from public.prototypes where id in ((select v from ids where k = 'proto1'), (select v from ids where k = 'proto2'))), 0,
  'protótipos removidos');
select is((select count(*)::int from public.prototype_versions where prototype_id in ((select v from ids where k = 'proto1'), (select v from ids where k = 'proto2'))), 0,
  'versões removidas em cascata');
select is((select count(*)::int from public.leads where id in ((select v from ids where k = 'lead1'), (select v from ids where k = 'lead2'))), 2,
  'os leads continuam');
select is((select count(*)::int from public.audit_logs where action = 'prototype.deleted' and organization_id = (select v from ids where k = 'org')), 2,
  'uma auditoria por protótipo');

select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(format('select * from public.delete_prototypes(%L, %L)', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'proto1')]), 'P0002', null, 'protótipo já excluído: não encontrado');

-- Leads em lote ----------------------------------------------------------------------
select results_eq(format('select leads, prototypes from public.delete_leads(%L, %L)', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'lead3'), (select v from ids where k = 'lead4'), (select v from ids where k = 'lead_b')]),
  $$values (2, 1)$$, 'exclui dois leads e o site de um deles; ignora o lead de outra organização');
select tests.clear_authentication();
select is((select count(*)::int from public.prototypes where id = (select v from ids where k = 'proto3')), 0, 'site do lead excluído');
select is((select count(*)::int from public.leads where id = (select v from ids where k = 'lead_b')), 1, 'lead de outra organização intacto');
select is((select count(*)::int from public.leads where organization_id = (select v from ids where k = 'org')), 2, 'restam os outros leads');
select is((select count(*)::int from public.audit_logs where action = 'lead.deleted' and organization_id = (select v from ids where k = 'org')), 2,
  'uma auditoria por lead');

select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(format('select * from public.delete_leads(%L, %L)', (select v from ids where k = 'org'),
  (select array_agg(gen_random_uuid()) from generate_series(1, 101))), '22023', null, 'mais de 100 itens é recusado');
select is((select leads from public.delete_leads((select v from ids where k = 'org'), '{}'::uuid[])), 0, 'lista vazia não faz nada');
select tests.clear_authentication();

select * from finish();
rollback;
