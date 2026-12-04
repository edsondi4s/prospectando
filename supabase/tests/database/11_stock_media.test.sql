-- Cópias do Pixabay no bucket stock-media: só membros que criam sites na
-- organização dona do caminho gravam, e só nos formatos de caminho permitidos.
begin;
\ir _helpers.psql
select plan(10);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, service_role;
insert into ids values
  ('admin', tests.create_user('admin@s.test')),
  ('sales', tests.create_user('sales@s.test')),
  ('dev', tests.create_user('dev@s.test')),
  ('other', tests.create_user('other@s.test')),
  ('outsider', tests.create_user('outsider@s.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org S', 'org-s')).id;
select tests.clear_authentication();
select tests.authenticate_as((select v from ids where k = 'other'));
insert into ids select 'org_b', (public.create_organization('Org T', 'org-t')).id;
select tests.clear_authentication();
insert into public.organization_members (organization_id, user_id, role) values
  ((select v from ids where k = 'org'), (select v from ids where k = 'sales'), 'sales'),
  ((select v from ids where k = 'org'), (select v from ids where k = 'dev'), 'developer');

select is((select public from storage.buckets where id = 'stock-media'), true, 'bucket público (sites são públicos)');
select is((select allowed_mime_types from storage.buckets where id = 'stock-media'), array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'],
  'só imagens e MP4');

create function pg_temp.put(p_path text) returns void language sql as $$
  insert into storage.objects (bucket_id, name) values ('stock-media', p_path);
$$;

select tests.authenticate_as((select v from ids where k = 'dev'));
select lives_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/photo-123.jpg'),
  'developer grava foto da própria organização');
select lives_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/video-123.mp4'),
  'developer grava vídeo da própria organização');
select throws_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org_b') || '/pixabay/photo-1.jpg'),
  '42501', null, 'não grava na pasta de outra organização');
select throws_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/../x.jpg'),
  '42501', null, 'caminho fora do formato é recusado');
select throws_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/video-1.jpg'),
  '42501', null, 'vídeo precisa ser MP4');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'sales'));
select lives_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/photo-9.jpg'),
  'vendas grava (cria sites por modelo pronto)');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'outsider'));
select throws_ok(format('select pg_temp.put(%L)', 'org/' || (select v from ids where k = 'org') || '/pixabay/photo-10.jpg'),
  '42501', null, 'quem não é da organização não grava');
select tests.clear_authentication();

select is(app.stock_path_ok('org/' || (select v from ids where k = 'org') || '/pixabay/poster-77.webp'), true, 'pôster aceito');

select * from finish();
rollback;
