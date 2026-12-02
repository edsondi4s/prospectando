-- Isolamento multi-tenant e RBAC de organizações, membros e perfis.
begin;
\ir _helpers.psql
select plan(26);

-- Arrange --------------------------------------------------------------------
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;
insert into ids values
  ('alice', tests.create_user('alice@a.test')),
  ('bob',   tests.create_user('bob@b.test')),
  ('carol', tests.create_user('carol@a.test'));

select tests.authenticate_as((select v from ids where k = 'alice'));
insert into ids select 'org_a', (public.create_organization('Org A', 'org-a')).id;
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'bob'));
insert into ids select 'org_b', (public.create_organization('Org B', 'org-b')).id;
select tests.clear_authentication();

-- Carol entra na Org A como comercial (inserção direta como superusuário para o arrange).
insert into public.organization_members (organization_id, user_id, role)
values ((select v from ids where k = 'org_a'), (select v from ids where k = 'carol'), 'sales');

-- Perfis criados pelo trigger de auth.users
select is((select count(*)::int from public.profiles), 3, 'trigger cria profile para cada usuário');

-- Alice (admin da Org A) --------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'alice'));

select is((select count(*)::int from public.organizations), 1, 'alice vê apenas sua organização');
select is((select slug::text from public.organizations), 'org-a', 'alice vê a Org A');
select is((select count(*)::int from public.organization_members), 2, 'alice vê apenas membros da Org A');
select is((select count(*)::int from public.profiles), 2, 'alice vê o próprio perfil e o de colegas (não o de bob)');
select is((select count(*)::int from public.organizations where id = (select v from ids where k = 'org_b')), 0,
  'alice não lê Org B por id (IDOR)');

update public.organizations set name = 'Hack' where id = (select v from ids where k = 'org_b');
select tests.clear_authentication();
select is((select name from public.organizations where id = (select v from ids where k = 'org_b')), 'Org B',
  'update cross-tenant não tem efeito');

select tests.authenticate_as((select v from ids where k = 'alice'));
select throws_ok(
  format('select public.update_member_role(%L, %L, %L)', (select v from ids where k = 'org_b'), (select v from ids where k = 'bob'), 'sales'),
  '42501', 'forbidden', 'alice não altera papéis na Org B');
select throws_ok(
  format('insert into public.organization_members (organization_id, user_id, role) values (%L, %L, %L)',
    (select v from ids where k = 'org_b'), (select v from ids where k = 'alice'), 'admin'),
  '42501', null, 'insert direto em organization_members é negado');
select throws_ok(
  format('update public.organizations set slug = %L where id = %L', 'novo', (select v from ids where k = 'org_a')),
  '42501', null, 'slug não é atualizável via API');
select lives_ok(
  format('select public.update_organization(%L, %L, false)', (select v from ids where k = 'org_a'), 'Org A Renomeada'),
  'admin atualiza a própria organização');
select throws_ok(
  format('select public.update_organization(%L, %L, true)', (select v from ids where k = 'org_a'), 'Org A'),
  '42501', 'enable mfa first', 'exigir MFA requer sessão AAL2');
select throws_ok(
  format('select public.remove_member(%L, %L)', (select v from ids where k = 'org_a'), (select v from ids where k = 'alice')),
  'P0001', 'organization must keep at least one admin', 'último admin não pode sair');
select throws_ok(
  format('select public.update_member_role(%L, %L, %L)', (select v from ids where k = 'org_a'), (select v from ids where k = 'alice'), 'sales'),
  'P0001', 'organization must keep at least one admin', 'último admin não pode ser rebaixado');
select tests.clear_authentication();

-- Carol (comercial na Org A) ------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'carol'));
select is((select count(*)::int from public.organizations), 1, 'carol vê a Org A');
select throws_ok(
  format('select public.update_organization(%L, %L, false)', (select v from ids where k = 'org_a'), 'X'),
  '42501', 'forbidden', 'comercial não edita organização');
select throws_ok(
  format('select public.update_member_role(%L, %L, %L)', (select v from ids where k = 'org_a'), (select v from ids where k = 'carol'), 'admin'),
  '42501', 'forbidden', 'comercial não se promove');
update public.organizations set name = 'Hack' where id = (select v from ids where k = 'org_a');
select is((select name from public.organizations), 'Org A Renomeada', 'update direto de não-admin é filtrado pela RLS');
update public.profiles set full_name = 'Hack' where id = (select v from ids where k = 'alice');
select is((select full_name from public.profiles where id = (select v from ids where k = 'alice')), null,
  'usuário não altera perfil de colega');
update public.profiles set full_name = 'Carol' where id = (select v from ids where k = 'carol');
select is((select full_name from public.profiles where id = (select v from ids where k = 'carol')), 'Carol',
  'usuário altera o próprio perfil');
select lives_ok(
  format('select public.remove_member(%L, %L)', (select v from ids where k = 'org_a'), (select v from ids where k = 'carol')),
  'membro pode sair da organização');
select is((select count(*)::int from public.organizations), 0, 'após sair, carol não vê mais a Org A');
select tests.clear_authentication();

-- Exigência de MFA ----------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'alice'), 'aal2');
select lives_ok(
  format('select public.update_organization(%L, %L, true)', (select v from ids where k = 'org_a'), 'Org A'),
  'admin em AAL2 ativa exigência de MFA');
select tests.clear_authentication();

select tests.authenticate_as((select v from ids where k = 'alice'), 'aal1');
select is((select count(*)::int from public.organizations), 0, 'org com MFA obrigatório é invisível em AAL1');
select is((select count(*)::int from public.my_organizations()), 1, 'my_organizations lista a org para roteamento de MFA');
select tests.clear_authentication();

-- Anônimo --------------------------------------------------------------------------
set local role anon;
select throws_ok('select count(*) from public.organizations', '42501', null, 'anon não acessa organizations');
reset role;

select * from finish();
rollback;
