-- Leads, kanban, importação, quota e métricas: isolamento multi-tenant e RBAC.
begin;
\ir _helpers.psql
select plan(48);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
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
select tests.clear_authentication();

insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org_a'), (select v from ids where k = 'sales'), 'sales'),
  ((select v from ids where k = 'org_a'), (select v from ids where k = 'dev'), 'developer');

select ok(exists(
  select 1 from pg_constraint
   where conrelid = 'public.pipeline_cards'::regclass and contype = 'u'
     and conkey = array[
       (select attnum from pg_attribute where attrelid = 'public.pipeline_cards'::regclass and attname = 'organization_id'),
       (select attnum from pg_attribute where attrelid = 'public.pipeline_cards'::regclass and attname = 'lead_id')
     ]::int2[]),
  'cartão é 1:1 com o lead pela FK composta (embedding do PostgREST)');

select is((select kind::text from public.pipeline_stages where organization_id = (select v from ids where k = 'org_a')), 'new',
  'nova organização começa só com Novo lead');
select tests.seed_system_stages((select v from ids where k = 'org_a'));

-- Leads: criação e card automático ------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'sales'));
with x as (
  insert into public.leads (organization_id, name, phone_e164, niche, latitude, longitude)
  values ((select v from ids where k = 'org_a'), 'Padaria São João', '+5511999990001', 'Padaria', -23.55, -46.63)
  returning id)
insert into ids select 'lead1', id from x;
with x as (
  insert into public.leads (organization_id, name, website_url)
  values ((select v from ids where k = 'org_a'), 'Oficina Central', 'https://oficina.example')
  returning id)
insert into ids select 'lead2', id from x;

select is((select normalized_name from public.leads where id = (select v from ids where k = 'lead1')), 'padaria sao joao',
  'nome normalizado sem acentos');
select is((select s.kind::text from public.pipeline_cards c join public.pipeline_stages s on s.id = c.stage_id
            where c.lead_id = (select v from ids where k = 'lead1')), 'new', 'card criado no estágio "Novo lead"');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'created'), 1,
  'atividade de criação registrada');
select is((select has_website from public.leads where id = (select v from ids where k = 'lead2')), true, 'has_website derivado');

select throws_ok(
  format('insert into public.leads (organization_id, name, owner_id) values (%L, %L, %L)',
    (select v from ids where k = 'org_a'), 'X', (select v from ids where k = 'admin')),
  '42501', 'only managers can assign leads to others', 'comercial não atribui lead a outra pessoa');
select throws_ok(
  format('update public.leads set deleted_at = now() where id = %L', (select v from ids where k = 'lead2')),
  '42501', 'only managers can delete leads', 'comercial não exclui lead');
select throws_ok(
  format('insert into public.leads (organization_id, name) values (%L, %L)', (select v from ids where k = 'org_b'), 'Intruso'),
  '42501', null, 'não cria lead em outra organização');
select throws_ok(
  format('insert into public.leads (organization_id, name, website_url) values (%L, %L, %L)',
    (select v from ids where k = 'org_a'), 'Js', 'javascript:alert(1)'),
  '23514', null, 'website precisa ser http(s)');
select throws_ok(
  format('update public.leads set organization_id = %L where id = %L', (select v from ids where k = 'org_b'), (select v from ids where k = 'lead1')),
  '42501', null, 'organization_id é imutável (sem grant de coluna)');

-- Notas, tags e lembretes
select lives_ok(
  format('insert into public.lead_notes (organization_id, lead_id, author_id, body) values (%L, %L, %L, %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), (select v from ids where k = 'sales'), 'Ligar amanhã'),
  'comercial cria nota');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'note_added'), 1,
  'nota gera atividade');
select throws_ok(
  format('insert into public.reminders (organization_id, lead_id, user_id, remind_at, note) values (%L, %L, %L, now(), %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), (select v from ids where k = 'admin'), 'x'),
  '42501', 'only managers can create reminders for others', 'comercial não cria lembrete para outra pessoa');
select lives_ok(
  format('insert into public.reminders (organization_id, lead_id, user_id, remind_at, note) values (%L, %L, %L, now(), %L)',
    (select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'), (select v from ids where k = 'sales'), 'Retornar'),
  'comercial cria lembrete para si');
select throws_ok('delete from public.lead_activities', '42501', null, 'atividades são append-only');

-- Kanban -------------------------------------------------------------------------------------
insert into ids select 'card1', id from public.pipeline_cards where lead_id = (select v from ids where k = 'lead1');
insert into ids select 'card2', id from public.pipeline_cards where lead_id = (select v from ids where k = 'lead2');
insert into ids select 'st_qualified', id from public.pipeline_stages
  where organization_id = (select v from ids where k = 'org_a') and kind = 'qualified';

select lives_ok(
  format('select public.move_pipeline_card(%L, %L)', (select v from ids where k = 'card1'), (select v from ids where k = 'st_qualified')),
  'move card para "Qualificado"');
select lives_ok(
  format('select public.move_pipeline_card(%L, %L, null, %L)', (select v from ids where k = 'card2'),
    (select v from ids where k = 'st_qualified'), (select v from ids where k = 'card1')),
  'move segundo card para cima do primeiro');
select ok(
  (select position from public.pipeline_cards where id = (select v from ids where k = 'card2'))
    < (select position from public.pipeline_cards where id = (select v from ids where k = 'card1')),
  'ordem fracionária respeitada');
select is((select payload->>'to' from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'stage_changed'),
  'qualified', 'mudança de estágio registrada');
select throws_ok('update public.pipeline_cards set position = 1', '42501', null, 'cards só mudam via RPC');
select tests.clear_authentication();

-- Desenvolvedor: lê, não escreve
select tests.authenticate_as((select v from ids where k = 'dev'));
select is((select count(*)::int from public.leads), 2, 'desenvolvedor lê leads da organização');
select throws_ok(
  format('select public.move_pipeline_card(%L, %L)', (select v from ids where k = 'card1'), (select v from ids where k = 'st_qualified')),
  '42501', 'forbidden', 'desenvolvedor não move cards');
select throws_ok(
  format('insert into public.leads (organization_id, name) values (%L, %L)', (select v from ids where k = 'org_a'), 'Dev'),
  '42501', null, 'desenvolvedor não cria leads');
select tests.clear_authentication();

-- Outra organização: nada visível; nada mutável (IDOR)
select tests.authenticate_as((select v from ids where k = 'other'));
select is((select count(*)::int from public.leads), 0, 'outra organização não vê leads');
select is((select count(*)::int from public.lead_activities), 0, 'outra organização não vê atividades');
select throws_ok(
  format('select public.move_pipeline_card(%L, %L)', (select v from ids where k = 'card1'), (select v from ids where k = 'st_qualified')),
  '42501', 'forbidden', 'não move card de outra organização');
insert into ids select 'st_b', id from public.pipeline_stages where organization_id = (select v from ids where k = 'org_b') and kind = 'new';
select throws_ok(
  format('insert into public.lead_notes (organization_id, lead_id, author_id, body) values (%L, %L, %L, %L)',
    (select v from ids where k = 'org_b'), (select v from ids where k = 'lead1'), (select v from ids where k = 'other'), 'x'),
  '23503', null, 'FK composta impede nota apontando para lead de outra organização');
select throws_ok(
  format('select public.dashboard_metrics(%L)', (select v from ids where k = 'org_a')),
  '42501', 'forbidden', 'métricas de outra organização são negadas');
select tests.clear_authentication();

-- Prospecção: quota, importação e deduplicação --------------------------------------------------
update public.organizations set prospecting_monthly_limit = 1 where id = (select v from ids where k = 'org_a');
select tests.authenticate_as((select v from ids where k = 'sales'));
insert into ids select 'search', search_id from public.begin_prospecting_search(
  (select v from ids where k = 'org_a'), '{"query":"padaria"}', false, 32000);
select throws_ok(
  format('select public.begin_prospecting_search(%L, %L, false, 32000)', (select v from ids where k = 'org_a'), '{}'),
  'P0001', 'monthly prospecting quota exceeded', 'quota mensal aplicada');
select lives_ok(
  format('select public.begin_prospecting_search(%L, %L, true, 0)', (select v from ids where k = 'org_a'), '{}'),
  'resposta do cache não consome quota');
select is((select used from public.prospecting_quota((select v from ids where k = 'org_a'))), 1, 'uso mensal contabilizado');
select tests.clear_authentication();
update public.organizations set prospecting_monthly_limit = 2 where id = (select v from ids where k = 'org_a');
select tests.authenticate_as((select v from ids where k = 'sales'));
insert into ids select 'search_fail', search_id from public.begin_prospecting_search(
  (select v from ids where k = 'org_a'), '{"query":"pet shop"}', false, 0);
select public.complete_prospecting_search((select v from ids where k = 'search_fail'), 'failed', 0, 'busy');
select is((select used from public.prospecting_quota((select v from ids where k = 'org_a'))), 1, 'busca que falhou no OSM não consome quota');
select lives_ok(
  format('select public.begin_prospecting_search(%L, %L, false, 0)', (select v from ids where k = 'org_a'), '{}'),
  'quota liberada após a falha permite nova busca');

create temp table imported on commit drop as
select * from public.import_places_leads(
  (select v from ids where k = 'org_a'),
  (select v from ids where k = 'search'),
  '[{"place_id":"p-1","name":"Padaria Sao Joao","latitude":-23.5501,"longitude":-46.6301},
    {"place_id":"p-2","name":"Outro","phone_e164":"+5511999990001"},
    {"place_id":"p-3","name":"Barbearia Nova","website_url":"https://barbearia.example","email":"Contato@Barbearia.example","opportunity_score":40},
    {"place_id":"node/77","name":"Oficina Sem Email","email":"isto não é e-mail","latitude":-22.9,"longitude":-43.2}]'::jsonb);

select is((select status from imported where place_id = 'p-1'), 'duplicate', 'duplicado por nome + proximidade');
select is((select status from imported where place_id = 'p-2'), 'duplicate', 'duplicado por telefone');
select is((select status from imported where place_id = 'p-3'), 'created', 'novo lead importado');
select is((select owner_id from public.leads where id = (select lead_id from imported where place_id = 'p-3')),
  (select v from ids where k = 'sales'), 'lead importado por comercial fica com ele como responsável');
select is((select status from public.import_places_leads((select v from ids where k = 'org_a'), null, '[{"place_id":"p-3","name":"Barbearia Nova"}]')),
  'duplicate', 'reimportar o mesmo place_id é idempotente');

-- OpenStreetMap: provedor, uso sem custo, e-mail e procedência sem expiração
select is((select provider::text from public.prospecting_searches where id = (select v from ids where k = 'search')),
  'openstreetmap', 'busca registrada com provedor OpenStreetMap');
-- usage_records só é legível por admin/gestor: verificado sem sessão de usuário.
select tests.clear_authentication();
select is((select kind from public.usage_records where reference_id = (select v from ids where k = 'search')),
  'osm.search', 'uso registrado como osm.search');
select tests.authenticate_as((select v from ids where k = 'sales'));
select is((select source::text from public.leads where id = (select lead_id from imported where place_id = 'p-3')),
  'openstreetmap', 'lead importado com origem OpenStreetMap');
select is((select email::text from public.leads where id = (select lead_id from imported where place_id = 'p-3')),
  'contato@barbearia.example', 'e-mail válido importado em minúsculas');
select is((select status from imported where place_id = 'node/77'), 'created', 'e-mail inválido não aborta a importação');
select ok((select email is null from public.leads where id = (select lead_id from imported where place_id = 'node/77')),
  'e-mail inválido é descartado');
select ok((select provider = 'openstreetmap' and expires_at is null from public.lead_sources
            where lead_id = (select lead_id from imported where place_id = 'node/77')),
  'procedência OSM sem expiração');
select is((select status from public.import_places_leads((select v from ids where k = 'org_a'), null, '[{"place_id":"node/77","name":"Outro nome"}]')),
  'duplicate', 'mesmo id do OSM é deduplicado');

select is(((public.dashboard_metrics((select v from ids where k = 'org_a')))->'totals'->>'leads')::int, 4, 'dashboard conta leads ativos');
select tests.clear_authentication();

select * from finish();
rollback;
