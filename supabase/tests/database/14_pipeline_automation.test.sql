-- Pipeline automático: o card do lead acompanha protótipo, link e publicação.
begin;
\ir _helpers.psql
select plan(14);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, anon, service_role;
insert into ids values ('admin', tests.create_user('admin@pipe.test'));

-- Etapa atual de cada card (lida como dono da view, sem depender das policies).
create temp view card_kind as
  select s.kind::text as kind, c.lead_id
    from public.pipeline_cards c join public.pipeline_stages s on s.id = c.stage_id;
grant select on card_kind to authenticated;


select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org_a', (public.create_organization('Org Pipe', 'org-pipe')).id;
select tests.seed_system_stages((select v from ids where k = 'org_a'));
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org_a'), 'Padaria Pipe') returning id)
insert into ids select 'lead1', id from x;

select is((select count(*)::int from public.pipeline_stages where organization_id = (select v from ids where k = 'org_a')), 11,
  'organização nova tem 11 etapas');
select is((select kind from public.pipeline_stages where organization_id = (select v from ids where k = 'org_a') order by position desc limit 1)::text,
  'lost', '“Perdido” continua por último');
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'new', 'lead começa em Novo lead');

with r as (select * from public.create_template_prototype((select v from ids where k = 'org_a'), (select v from ids where k = 'lead1'),
  '{"schemaVersion": 1, "theme": {"radius": "md"}, "globals": {"header": {}, "footer": {}},
    "pages": [{"path": "/", "title": "Início", "seo": {"title": "x", "description": "y"}, "root": {"id": "n1", "type": "page", "props": {}}}]}'::jsonb,
  '{}'::jsonb, 'pipe-proto-0001'))
insert into ids select 'proto', prototype_id from r;
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'prototype_done', 'protótipo criado → Protótipo pronto');
select ok(exists (select 1 from public.lead_activities where lead_id = (select v from ids where k = 'lead1') and type = 'stage_changed'
  and (payload ->> 'auto')::boolean and payload ->> 'reason' = 'prototype_ready'), 'mudança automática fica no histórico');

select lives_ok(format('select public.create_prototype_share_link(%L, 30)', (select v from ids where k = 'proto')), 'cria link');
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'proposal_sent', 'link criado → Proposta enviada');

-- Publicar exige assinatura em dia (ver 15_billing).
select tests.clear_authentication();
insert into public.subscriptions (organization_id, prototype_id, status, amount_cents, billing_interval, activated_at)
values ((select v from ids where k = 'org_a'), (select v from ids where k = 'proto'), 'active', 9990, 'month', now());
select tests.authenticate_as((select v from ids where k = 'admin'));
select lives_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'padaria-pipe'), 'publica');
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'site_published', 'publicado → Site no ar');

select lives_ok(format('select public.unpublish_prototype(%L)', (select v from ids where k = 'proto')), 'despublica');
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'won', 'despublicado → Fechado');

-- Etapa anterior não puxa o card para trás (só avança).
select lives_ok(format('select public.create_prototype_share_link(%L, 30)', (select v from ids where k = 'proto')), 'cria outro link');
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'won', 'link novo não volta o card de Fechado');

select public.delete_prototypes((select v from ids where k = 'org_a'), array[(select v from ids where k = 'proto')]);
select is((select kind from card_kind where lead_id = (select v from ids where k = 'lead1')), 'won',
  'excluir protótipo de lead já fechado não mexe no card');

select * from finish();
rollback;
