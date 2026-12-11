-- Cobrança: planos, assinaturas (Stripe), carência, site suspenso e propostas.
begin;
\ir _helpers.psql
select plan(25);

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated, anon, service_role;
insert into ids values ('admin', tests.create_user('admin@bill.test')), ('other', tests.create_user('other@bill.test'));

select tests.authenticate_as((select v from ids where k = 'admin'));
insert into ids select 'org', (public.create_organization('Org Bill', 'org-bill')).id;
select tests.seed_system_stages((select v from ids where k = 'org'));
with x as (insert into public.leads (organization_id, name) values ((select v from ids where k = 'org'), 'Padaria Bill') returning id)
insert into ids select 'lead', id from x;
with r as (select * from public.create_template_prototype((select v from ids where k = 'org'), (select v from ids where k = 'lead'),
  '{"schemaVersion": 1, "theme": {"radius": "md"}, "globals": {"header": {}, "footer": {}},
    "pages": [{"path": "/", "title": "Início", "seo": {"title": "x", "description": "y"}, "root": {"id": "n1", "type": "page", "props": {}}}]}'::jsonb,
  '{}'::jsonb, 'bill-proto-0001'))
insert into ids select 'proto', prototype_id from r;
select throws_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'padaria-bill'), 'P0001', null,
  'sem assinatura não publica');
select is(public.prototype_subscription_live((select v from ids where k = 'proto')), false, 'equipe vê que falta a assinatura');

-- Modelo padrão criado com a organização.
select is((select count(*)::int from public.proposal_templates where organization_id = (select v from ids where k = 'org') and is_default), 1,
  'organização nova ganha o modelo de proposta padrão');

-- Plano
insert into ids select 'plan', public.save_billing_plan((select v from ids where k = 'org'), null, 'Site Essencial', null, 9990, 0, 'month', true);
select is((select amount_cents from public.billing_plans where id = (select v from ids where k = 'plan')), 9990, 'plano salvo');
select throws_ok(format('select public.save_billing_plan(%L, null, %L, null, 50, 0, %L, true)', (select v from ids where k = 'org'), 'Barato', 'month'),
  null, null, 'valor mínimo do plano');

-- Proposta registrada: histórico, plano no protótipo, card avança.
select lives_ok(format('select public.record_proposal(%L, %L, null, %L, null, %L, %L, %L, %L)',
  (select v from ids where k = 'lead'), (select v from ids where k = 'proto'), (select v from ids where k = 'plan'),
  'whatsapp', '5511999990000', null, 'Olá!'), 'registra proposta');
select is((select billing_plan_id from public.prototypes where id = (select v from ids where k = 'proto')), (select v from ids where k = 'plan'),
  'proposta grava o plano oferecido no protótipo');
select ok(exists (select 1 from public.lead_activities where lead_id = (select v from ids where k = 'lead') and type = 'proposal_sent'),
  'proposta aparece no histórico do lead');

-- Funções do Stripe não são acessíveis pela equipe.
select throws_ok(format('select public.billing_link_account(%L, %L)', (select v from ids where k = 'org'), 'acct_hack'), '42501', null,
  'equipe não chama funções do webhook');

-- Outro usuário não vê as tabelas de cobrança da organização.
select tests.authenticate_as((select v from ids where k = 'other'));
select is((select count(*)::int from public.billing_plans where organization_id = (select v from ids where k = 'org')), 0, 'RLS isola planos');

-- Webhook (service_role)
select tests.clear_authentication();
set local role service_role;
select lives_ok(format('select public.billing_link_account(%L, %L)', (select v from ids where k = 'org'), 'acct_bill'), 'vincula conta');
select lives_ok($$select public.billing_account_status('acct_bill', true, true, true)$$, 'conta habilitada');
select ok((public.billing_claim_event('evt_1', 'acct_bill', 'x')), 'primeiro evento é processado');
select ok(not (public.billing_claim_event('evt_1', 'acct_bill', 'x')), 'evento repetido é ignorado');

insert into ids select 'sub', public.billing_sync_subscription('acct_bill', jsonb_build_object(
  'subscriptionId', 'sub_1', 'status', 'active', 'prototypeId', (select v from ids where k = 'proto'),
  'planId', (select v from ids where k = 'plan'), 'amountCents', 9990, 'interval', 'month', 'periodEnd', 4102444800));
reset role;

select ok((select billing_required from public.prototypes where id = (select v from ids where k = 'proto')), 'assinatura paga liga “exige assinatura”');
select is((select s.kind::text from public.pipeline_cards c join public.pipeline_stages s on s.id = c.stage_id
  where c.lead_id = (select v from ids where k = 'lead')), 'won', 'assinatura paga → Fechado');
select tests.authenticate_as((select v from ids where k = 'admin'));
select lives_ok(format('select * from public.publish_prototype(%L, %L)', (select v from ids where k = 'proto'), 'padaria-bill'), 'com assinatura ativa publica');
select tests.clear_authentication();
select is((select s.kind::text from public.pipeline_cards c join public.pipeline_stages s on s.id = c.stage_id
  where c.lead_id = (select v from ids where k = 'lead')), 'site_published', 'publicado → Site no ar');
select ok(not (public.public_site('padaria-bill') ? 'suspended'), 'site no ar com assinatura ativa');

-- Pagamento falhou: carência mantém o site no ar.
set local role service_role;
select public.billing_sync_subscription('acct_bill', '{"subscriptionId": "sub_1", "status": "past_due"}');
reset role;
select ok((select grace_until > now() from public.subscriptions where id = (select v from ids where k = 'sub')), 'carência começa na falha');
select ok(not (public.public_site('padaria-bill') ? 'suspended'), 'site continua no ar durante a carência');

-- Carência vencida: site suspenso automaticamente.
update public.subscriptions set grace_until = now() - interval '1 minute' where id = (select v from ids where k = 'sub');
select ok((public.public_site('padaria-bill') ->> 'suspended')::boolean, 'carência vencida → site suspenso');

-- Pagou de novo: volta ao ar.
set local role service_role;
select public.billing_sync_subscription('acct_bill', '{"subscriptionId": "sub_1", "status": "active"}');
select public.billing_sync_invoice('acct_bill', '{"invoiceId": "in_1", "subscriptionId": "sub_1", "status": "paid", "amountDue": 9990, "amountPaid": 9990, "paidAt": 1765000000}');
reset role;
select ok(not (public.public_site('padaria-bill') ? 'suspended'), 'pagamento confirmado → site volta ao ar');
select is((select subscription_id from public.billing_invoices where stripe_invoice_id = 'in_1'), (select v from ids where k = 'sub'), 'fatura ligada à assinatura');

-- Cancelada: sai do ar.
set local role service_role;
select public.billing_sync_subscription('acct_bill', '{"subscriptionId": "sub_1", "status": "canceled"}');
reset role;
select ok((public.public_site('padaria-bill') ->> 'suspended')::boolean, 'assinatura cancelada → site suspenso');

select * from finish();
rollback;
