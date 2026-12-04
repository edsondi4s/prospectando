-- Link de compartilhamento recuperável: token cifrado pelo servidor do app,
-- gravado uma vez por quem cria links, legível só pela organização.
begin;
\ir _helpers.psql
select plan(8);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids values
  ('admin', tests.create_user('admin@c.test')),
  ('other', tests.create_user('other@c.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org C', 'org-c')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Padaria Cifra') returning id)
insert into ids select 'lead1', id from x;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
  '{"schemaVersion": 1, "theme": {"radius": "md"}, "globals": {"header": {}, "footer": {}},
    "pages": [{"path": "/", "title": "Início", "seo": {"title": "x", "description": "y"}, "root": {"id": "n1", "type": "page", "props": {}}}]}'::jsonb,
  '{}'::jsonb, 'cipher-proto-0001'))
insert into ids select 'proto', prototype_id from r;
with r as (select * from public.create_prototype_share_link((select v from ids where k = 'proto'), 30))
insert into ids select 'link', link_id from r;
select tests.clear_authentication();

create temp table c (k text primary key, v text) on commit drop;
grant all on c to authenticated;
insert into c values ('ok', 'v1.' || repeat('A', 16) || '.' || repeat('b', 107));

-- Outra organização não grava.
select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select public.set_share_link_ciphertext(%L, %L)', (select v from ids where k = 'link'), (select v from c where k = 'ok')),
  '42501', null, 'quem não é da organização não grava');
select is((select count(*)::int from public.prototype_share_links), 0, 'nem vê os links');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(format('select public.set_share_link_ciphertext(%L, %L)', (select v from ids where k = 'link'), 'texto-qualquer'),
  '23514', null, 'formato inválido é recusado');
select lives_ok(format('select public.set_share_link_ciphertext(%L, %L)', (select v from ids where k = 'link'), (select v from c where k = 'ok')),
  'quem criou grava o cifrado');
select is((select token_ciphertext from public.prototype_share_links where id = (select v from ids where k = 'link')), (select v from c where k = 'ok'),
  'a organização lê o cifrado');
select throws_ok(format('select public.set_share_link_ciphertext(%L, %L)', (select v from ids where k = 'link'), (select v from c where k = 'ok')),
  '22023', null, 'só uma vez');
select throws_ok(format('update public.prototype_share_links set token_ciphertext = null where id = %L', (select v from ids where k = 'link')),
  '42501', null, 'sem update direto pela API');
select tests.clear_authentication();

set local role anon;
select throws_ok('select token_ciphertext from public.prototype_share_links', '42501', null, 'anon não lê');
reset role;

select * from finish();
rollback;
