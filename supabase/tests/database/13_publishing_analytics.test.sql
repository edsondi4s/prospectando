-- Publicação, domínios personalizados e métricas próprias dos sites.
begin;
\ir _helpers.psql
select plan(35);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, anon, service_role;
insert into ids values
  ('admin', tests.create_user('admin@pub.test')),
  ('other', tests.create_user('other@pub.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org Pub', 'org-pub')).id;
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Padaria Publicada') returning id)
insert into ids select 'lead1', id from x;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
  '{"schemaVersion": 1, "theme": {"radius": "md"}, "globals": {"header": {}, "footer": {}},
    "pages": [{"path": "/", "title": "Início", "seo": {"title": "x", "description": "y"}, "root": {"id": "n1", "type": "page", "props": {}}}]}'::jsonb,
  '{}'::jsonb, 'publish-proto-0001'))
insert into ids select 'proto', prototype_id from r;
select tests.clear_authentication();
-- Publicar exige assinatura em dia (ver 15_billing).
insert into public.subscriptions (organization_id, prototype_id, status, amount_cents, billing_interval, activated_at)
values ((select v from ids where k = 'org_a'), (select v from ids where k = 'proto'), 'active', 9990, 'month', now());

-- ---------------------------------------------------------------- Publicação
select tests.authenticate_as((select v from ids where k = 'other'));
select throws_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'padaria'),
  '42501', null, 'quem não é da organização não publica');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'admin'));
select is(public.site_slug_available('padaria'), true, 'endereço livre');
select is(public.site_slug_available('www'), false, 'endereço reservado');
select is(public.site_slug_available('-x'), false, 'formato inválido');
select throws_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'Admin'),
  '22023', null, 'subdomínio reservado é recusado');
select throws_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'a_b'),
  '22023', null, 'subdomínio com caractere inválido é recusado');
select is((select site_slug from public.publish_prototype((select v from ids where k = 'proto'), 'Padaria-Centro')), 'padaria-centro',
  'publica com o endereço em minúsculas');
select is((select status::text from public.prototypes where id = (select v from ids where k = 'proto')), 'published', 'status publicado');
select is((select reason from public.prototype_versions v join public.prototypes p on p.published_version_id = v.id
            where p.id = (select v from ids where k = 'proto')), 'publish', 'cria uma versão de publicação');
select is(public.site_slug_available('padaria-centro', (select v from ids where k = 'proto')), true, 'o próprio site pode manter o endereço');
select is(public.site_slug_available('padaria-centro'), false, 'endereço ocupado para os outros');
select tests.clear_authentication();

-- -------------------------------------------------------- Leitura pública
set local role anon;
select is((public.public_site('padaria-centro'))->>'siteId', (select v::text from ids where k = 'proto'), 'anon lê o site publicado pelo subdomínio');
select ok((public.public_site('padaria-centro'))->'snapshot'->'pages' is not null, 'com o snapshot publicado');
select is(public.public_site('nao-existe'), null, 'endereço inexistente não retorna nada');
select throws_ok('select * from public.prototypes', '42501', null, 'anon não lê a tabela');
reset role;

-- ------------------------------------------------------ Domínios
select tests.authenticate_as((select v from ids where k = 'admin'));
select throws_ok(format('select * from public.add_prototype_domain(%L, %L)', (select v from ids where k = 'proto'), 'http://x'),
  '22023', null, 'domínio inválido');
insert into ids select 'dom', domain_id from public.add_prototype_domain((select v from ids where k = 'proto'), 'WWW.Padaria.com.br.');
select is((select hostname::text from public.prototype_domains where id = (select v from ids where k = 'dom')), 'www.padaria.com.br', 'normaliza o domínio');
select is((select status from public.prototype_domains where id = (select v from ids where k = 'dom')), 'pending', 'começa pendente');
select throws_ok(format('update public.prototype_domains set status = %L where id = %L', 'active', (select v from ids where k = 'dom')),
  '42501', null, 'o app não ativa domínio direto');
select throws_ok(format('select public.set_domain_check_result(%L, true)', (select v from ids where k = 'dom')),
  '42501', null, 'só o worker grava a verificação');
select tests.clear_authentication();

set local role anon;
select is(public.public_site(null, 'www.padaria.com.br'), null, 'domínio pendente não serve o site');
reset role;

set local role service_role;
select is(public.set_domain_check_result((select v from ids where k = 'dom'), true), 'active', 'worker confirma o DNS');
reset role;

set local role anon;
select is((public.public_site(null, 'www.padaria.com.br'))->>'primaryHost', 'www.padaria.com.br', 'domínio ativo serve o site');
select is(public.domain_is_served('www.padaria.com.br'), true, 'TLS sob demanda liberado para domínio ativo');
select is(public.domain_is_served('outro.com.br'), false, 'e negado para os demais');

-- ------------------------------------------------------ Métricas
select is(public.track_site_events((select v from ids where k = 'proto'), '203.0.113.7', 'Mozilla/5.0',
  '{"device": "mobile", "browser": "Chrome", "os": "Android", "country": "br", "city": "Fortaleza", "lat": "-3.73191", "lon": "-38.52674"}'::jsonb,
  '[{"k": "pageview", "p": "/", "r": "www.instagram.com", "vw": 390},
    {"k": "click", "p": "/", "x": 0.5, "y": 820, "h": 3200, "t": "Pedir no WhatsApp"},
    {"k": "conversion", "p": "/", "c": "whatsapp", "t": "Pedir no WhatsApp"},
    {"k": "engagement", "p": "/", "d": 42000, "s": 80},
    {"k": "conversion", "p": "/", "c": "invalido"},
    {"k": "hack"}]'::jsonb), 4, 'grava só os eventos válidos');
select throws_ok('select * from public.site_events', '42501', null, 'anon não lê as métricas');
reset role;

select tests.authenticate_as((select v from ids where k = 'admin'));
select is((select source from public.site_events where kind = 'pageview'), 'instagram', 'classifica a origem pelo referer');
select ok((select bool_and(visitor ~ '^[0-9a-f]{16}$') from public.site_events), 'visitante vira hash, sem IP');
select is((select array[lat, lon] from public.site_events where kind = 'pageview'), array[-3.7::real, -38.5::real], 'coordenadas arredondadas (~11 km)');
select is(jsonb_array_length(public.site_places((select v from ids where k = 'proto'), 30)), 1, 'globo agrupa os acessos por local');
select is((public.site_places((select v from ids where k = 'proto'), 30))->0->>'city', 'Fortaleza', 'globo traz a cidade');
select is(((public.site_insights((select v from ids where k = 'proto'), 30))->'totals'->'current'->>'conversions')::int, 1, 'insights contam conversões');
select is(((public.site_heatmap((select v from ids where k = 'proto'), '/', 'mobile', 30))->>'total')::int, 1, 'mapa de calor traz o clique');
select public.unpublish_prototype((select v from ids where k = 'proto'));
select tests.clear_authentication();

set local role anon;
select is(public.public_site('padaria-centro'), null, 'site despublicado sai do ar');
reset role;

select * from finish();
rollback;
