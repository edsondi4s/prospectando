-- Etapas personalizáveis do pipeline: criar, reordenar e excluir (com destino dos leads).
begin;
\ir _helpers.psql
select plan(12);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids values ('admin', tests.create_user('admin@st.test')), ('sales', tests.create_user('sales@st.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org St', 'org-st')).id;
select tests.clear_authentication();
insert into public.organization_members (organization_id, user_id, role)
values ((select v from ids where k = 'org'), (select v from ids where k = 'sales'), 'sales');
insert into ids select 'new', id from public.pipeline_stages where organization_id = (select v from ids where k = 'org') and kind = 'new';

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'contato', public.create_pipeline_stage((select v from ids where k = 'org'), '  Contato feito ', 'primary');
insert into ids select 'fechado', public.create_pipeline_stage((select v from ids where k = 'org'), 'Fechado', 'success');
select is((select name from public.pipeline_stages where id = (select v from ids where k = 'contato')), 'Contato feito', 'cria etapa com nome limpo');
select is((select position::int from public.pipeline_stages where id = (select v from ids where k = 'fechado')), 3, 'nova etapa vai para o fim');
select ok((select kind is null from public.pipeline_stages where id = (select v from ids where k = 'contato')), 'etapa da equipe não tem kind');

with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org'), 'Lead St') returning id)
insert into ids select 'lead', id from x;
insert into ids select 'card', id from public.pipeline_cards where lead_id = (select v from ids where k = 'lead');
select public.move_pipeline_card((select v from ids where k = 'card'), (select v from ids where k = 'contato'), null, null);

select throws_ok(format('select public.delete_pipeline_stage(%L)', (select v from ids where k = 'contato')), '22023', null,
  'etapa com leads exige destino');
select throws_ok(format('select public.delete_pipeline_stage(%L, %L)', (select v from ids where k = 'new'), (select v from ids where k = 'contato')),
  '22023', null, 'Novo lead não pode ser excluída');
select lives_ok(format('select public.delete_pipeline_stage(%L, %L)', (select v from ids where k = 'contato'), (select v from ids where k = 'fechado')),
  'exclui movendo os leads');
select is((select stage_id from public.pipeline_cards where id = (select v from ids where k = 'card')), (select v from ids where k = 'fechado'),
  'lead foi para a etapa de destino');
select is((select position::int from public.pipeline_stages where id = (select v from ids where k = 'fechado')), 2, 'posições reorganizadas');

select throws_ok(format('select public.reorder_pipeline_stages(%L, %L::uuid[])', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'fechado'), (select v from ids where k = 'new')]), '22023', null, 'Novo lead fica sempre em primeiro');
select lives_ok(format('select public.reorder_pipeline_stages(%L, %L::uuid[])', (select v from ids where k = 'org'),
  array[(select v from ids where k = 'new'), (select v from ids where k = 'fechado')]), 'reordena');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'sales'));
select throws_ok(format('select public.create_pipeline_stage(%L, %L)', (select v from ids where k = 'org'), 'X'), '42501', null,
  'vendedor não cria etapa');
select throws_ok(format('select public.delete_pipeline_stage(%L, %L)', (select v from ids where k = 'fechado'), (select v from ids where k = 'new')),
  '42501', null, 'vendedor não exclui etapa');
select tests.clear_authentication();

select * from finish();
rollback;
