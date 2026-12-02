-- Convites, auditoria append-only, sessões e exclusão de organização.
begin;
\ir _helpers.psql
select plan(23);

create temp table ids (k text primary key, v uuid) on commit drop;
create temp table tokens (k text primary key, v text) on commit drop;
grant all on ids, tokens to authenticated;
insert into ids values
  ('admin',      tests.create_user('admin@a.test')),
  ('invitee',    tests.create_user('Invitee@B.test')),
  ('stranger',   tests.create_user('stranger@c.test')),
  ('unverified', tests.create_user('unverified@d.test', false));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org', 'org-x')).id;

-- Convites -------------------------------------------------------------------------
insert into tokens select 'inv', token from public.create_invitation((select v from ids where k = 'org'), 'invitee@b.test', 'developer');
insert into tokens select 'inv2', token from public.create_invitation((select v from ids where k = 'org'), 'unverified@d.test', 'sales');

select is((select count(*)::int from public.organization_invitations), 2, 'admin lista convites');
select throws_ok('select token_hash from public.organization_invitations', '42501', null, 'token_hash não é legível');
select is(length((select v from tokens where k = 'inv')), 64, 'token tem 256 bits em hex');
select throws_ok(
  format('select public.create_invitation(%L, %L, %L)', (select v from ids where k = 'org'), 'admin@a.test', 'sales'),
  'P0001', 'already a member', 'não convida quem já é membro');
select tests.clear_authentication();

-- Estranho não lê convites nem aceita convite de outro e-mail
select tests.authenticate_as((select v from ids where k = 'stranger'));
select is((select count(*)::int from public.organization_invitations), 0, 'não-admin não lista convites');
select throws_ok(
  format('select public.create_invitation(%L, %L, %L)', (select v from ids where k = 'org'), 'x@y.test', 'admin'),
  '42501', 'forbidden', 'não-membro não cria convites');
select throws_ok(
  format('select public.accept_invitation(%L)', (select v from tokens where k = 'inv')),
  '42501', 'invitation belongs to another email', 'convite é vinculado ao e-mail');
select throws_ok(
  format('select public.accept_invitation(%L)', repeat('0', 64)),
  'P0002', 'invalid invitation', 'token inexistente é rejeitado');
select tests.clear_authentication();

-- E-mail não verificado
select tests.authenticate_as((select v from ids where k = 'unverified'));
select throws_ok(
  format('select public.accept_invitation(%L)', (select v from tokens where k = 'inv2')),
  '42501', 'email not verified', 'exige e-mail verificado');
select tests.clear_authentication();

-- Convidado aceita (e-mail com caixa diferente)
select tests.authenticate_as((select v from ids where k = 'invitee'));
select is((select status from public.get_invitation((select v from tokens where k = 'inv'))), 'pending', 'get_invitation mostra pendente');
select is((select slug from public.accept_invitation((select v from tokens where k = 'inv'))), 'org-x', 'aceite retorna a organização');
select is((select role::text from public.organization_members where user_id = (select v from ids where k = 'invitee')), 'developer',
  'papel do convite aplicado');
select throws_ok(
  format('select public.accept_invitation(%L)', (select v from tokens where k = 'inv')),
  'P0001', 'invitation already used', 'convite é de uso único');
select is((select count(*)::int from public.audit_logs), 0, 'não-admin não lê auditoria da organização');
select tests.clear_authentication();

-- Convite expirado
update public.organization_invitations set expires_at = now() - interval '1 minute' where email = 'unverified@d.test';
update auth.users set email_confirmed_at = now() where id = (select v from ids where k = 'unverified');
select tests.authenticate_as((select v from ids where k = 'unverified'));
select throws_ok(
  format('select public.accept_invitation(%L)', (select v from tokens where k = 'inv2')),
  'P0001', 'invitation expired', 'convite expirado é rejeitado');
select tests.clear_authentication();

-- Auditoria ------------------------------------------------------------------------
select tests.authenticate_as((select v from ids where k = 'admin'));
select ok((select count(*) from public.audit_logs where action = 'invitation.accepted') = 1, 'aceite foi auditado');
select throws_ok('delete from public.audit_logs', '42501', null, 'auditoria não pode ser apagada via API');
select throws_ok(
  format('select public.log_account_event(%L)', 'organization.deleted'),
  '22023', 'invalid action', 'eventos de conta restritos a lista fechada');
select lives_ok(format('select public.log_account_event(%L)', 'auth.signed_in'), 'evento de conta válido registrado');
select tests.clear_authentication();

-- Sessões ---------------------------------------------------------------------------
insert into auth.sessions (id, user_id, aal, user_agent) values
  ('00000000-0000-0000-0000-0000000000a1', (select v from ids where k = 'admin'), 'aal1', 'Firefox'),
  ('00000000-0000-0000-0000-0000000000a2', (select v from ids where k = 'admin'), 'aal1', 'Chrome'),
  ('00000000-0000-0000-0000-0000000000b1', (select v from ids where k = 'stranger'), 'aal1', 'Safari');
select tests.authenticate_as((select v from ids where k = 'admin'), 'aal1', '00000000-0000-0000-0000-0000000000a1');
select is((select count(*)::int from public.list_my_sessions()), 2, 'usuário lista apenas as próprias sessões');
select throws_ok(
  'select public.revoke_my_session(''00000000-0000-0000-0000-0000000000b1'')',
  'P0002', 'session not found', 'não revoga sessão de outro usuário');

-- Exclusão da organização em cascata ---------------------------------------------------
select lives_ok(
  format('select public.delete_organization(%L, %L)', (select v from ids where k = 'org'), 'org-x'),
  'admin exclui organização com confirmação do slug');
select tests.clear_authentication();
select is((select count(*)::int from public.organization_members where organization_id = (select v from ids where k = 'org')), 0,
  'membros removidos em cascata');

select * from finish();
rollback;
