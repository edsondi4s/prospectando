-- Links de compartilhamento: criação, hash do token, leitura pública (anon),
-- revogação, expiração, contagem de visualizações e isolamento.
begin;
\ir _helpers.psql
select plan(16);

create temp table ids (k text primary key, v uuid) on commit drop;
create temp table toks (k text primary key, t text) on commit drop;
grant all on ids, toks to authenticated, anon;
insert into ids values
  ('admin', tests.create_user('admin@s.test')),
  ('other', tests.create_user('other@s.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org S', 'org-s')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Padaria Share') returning id)
insert into ids select 'lead1', id from x;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
  '{"schemaVersion": 1, "theme": {"radius": "md"}, "globals": {"header": {}, "footer": {}},
    "pages": [{"path": "/", "title": "Início", "seo": {"title": "x", "description": "y"}, "root": {"id": "n1", "type": "page", "props": {}}}]}'::jsonb,
  '{}'::jsonb, 'share-proto-0001'))
insert into ids select 'proto', prototype_id from r;

with r as (select * from public.create_prototype_share_link((select v from ids where k = 'proto'), 30))
insert into toks select 'main', token from r;
select matches((select t from toks where k = 'main'), '^[0-9a-f]{64}$', 'token de 64 hex devolvido na criação');
select ok((select expires_at between now() + interval '29 days' and now() + interval '31 days'
             from public.prototype_share_links where prototype_id = (select v from ids where k = 'proto')), 'validade de 30 dias');
select throws_ok('select token_hash from public.prototype_share_links', '42501', null, 'token_hash não é legível pela API');

with r as (select * from public.create_prototype_share_link((select v from ids where k = 'proto'), null))
insert into toks select 'forever', token from r;
select is((select count(*)::int from public.prototype_share_links where expires_at is null), 1, 'link sem prazo');
select throws_ok(format('select * from public.create_prototype_share_link(%L, 999)', (select v from ids where k = 'proto')),
  '22023', 'invalid expiration', 'validade fora do intervalo é rejeitada');
select tests.clear_authentication();

-- Leitura pública ----------------------------------------------------------------------
set local role anon;
select is((public.get_shared_prototype((select t from toks where k = 'main')))->>'name', 'Padaria Share', 'anon lê o protótipo pelo token');
select is(jsonb_array_length((public.get_shared_prototype((select t from toks where k = 'main')))->'pages'), 1, 'páginas incluídas');
select ok((public.get_shared_prototype((select t from toks where k = 'main'))) ? 'theme', 'tema incluído');
select is(public.get_shared_prototype(repeat('0', 64)), null, 'token desconhecido retorna null');
select is(public.get_shared_prototype('nao-e-token'), null, 'formato inválido retorna null');
select throws_ok('select * from public.prototype_share_links', '42501', null, 'anon não lê a tabela de links');
select throws_ok(format('select * from public.create_prototype_share_link(%L, 7)', (select v from ids where k = 'proto')),
  '42501', null, 'anon não cria links');
reset role;

select is((select view_count from public.prototype_share_links where expires_at is not null), 3, 'visualizações contadas');
select is((select count(*)::int from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'prototype_viewed'), 1,
  'primeira visualização vira atividade do lead (uma só)');

-- Isolamento e revogação ----------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select * from public.create_prototype_share_link(%L, 7)', (select v from ids where k = 'proto')),
  '42501', 'forbidden', 'não-membro não cria link para protótipo de outra organização');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select public.revoke_prototype_share_link((select id from public.prototype_share_links where expires_at is not null));
select tests.clear_authentication();
set local role anon;
select is(public.get_shared_prototype((select t from toks where k = 'main')), null, 'link revogado deixa de funcionar');
reset role;

select * from finish();
rollback;
