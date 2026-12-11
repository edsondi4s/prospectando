-- =============================================================================
-- Formulário público "Crie seu site"
-- =============================================================================
-- Cada organização pode ter um link público (/comecar/<slug>) que o cliente
-- preenche em etapas. No fim, o servidor do app monta o site pelo modelo
-- pronto e chama public_intake_submit, que cria (ou reaproveita) o lead com
-- origem "form", o protótipo, a versão e um link de prévia já ligado ao plano
-- escolhido pela agência. O cliente segue para a prévia e o teste grátis.
--
-- As funções públicas só podem ser chamadas pelo servidor (service_role): o
-- navegador nunca fala com o banco direto. O servidor aplica limite por IP;
-- o banco aplica um teto diário por organização.
-- =============================================================================

alter type public.lead_source add value if not exists 'form';

create table public.intake_forms (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  enabled boolean not null default false,
  plan_id uuid,
  headline text check (char_length(headline) <= 120),
  intro text check (char_length(intro) <= 400),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (organization_id, plan_id) references public.billing_plans (organization_id, id) on delete set null (plan_id)
);

alter table public.intake_forms enable row level security;
alter table public.intake_forms force row level security;
revoke all on public.intake_forms from anon, authenticated;
grant select on public.intake_forms to authenticated;
grant all on public.intake_forms to service_role;

create policy intake_forms_select on public.intake_forms
  for select to authenticated
  using (app.can_access(organization_id));

-- Configura o formulário da organização (Admin/Gerente).
create or replace function public.save_intake_form(
  p_org uuid, p_enabled boolean, p_plan uuid, p_headline text, p_intro text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_role(p_org, '{admin,manager}');
  if p_plan is not null and not exists (
    select 1 from public.billing_plans b where b.id = p_plan and b.organization_id = p_org and b.active) then
    raise exception 'plan not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if char_length(btrim(coalesce(p_headline, ''))) > 120 or char_length(btrim(coalesce(p_intro, ''))) > 400 then
    raise exception 'invalid text' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  insert into public.intake_forms (organization_id, enabled, plan_id, headline, intro, updated_by, updated_at)
  values (p_org, coalesce(p_enabled, false), p_plan, nullif(btrim(p_headline), ''), nullif(btrim(p_intro), ''), auth.uid(), now())
  on conflict (organization_id) do update set
    enabled = excluded.enabled, plan_id = excluded.plan_id, headline = excluded.headline,
    intro = excluded.intro, updated_by = excluded.updated_by, updated_at = now();

  perform app.audit(p_org, 'intake.updated', 'organization', p_org::text,
                    jsonb_build_object('enabled', coalesce(p_enabled, false), 'plan_id', p_plan));
end;
$$;

revoke all on function public.save_intake_form(uuid, boolean, uuid, text, text) from public, anon;
grant execute on function public.save_intake_form(uuid, boolean, uuid, text, text) to authenticated;

-- Dados públicos do formulário (só o servidor chama). Desligado ou
-- inexistente devolve null, sem distinguir o motivo.
create or replace function public.public_intake_form(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org public.organizations;
  form public.intake_forms;
  plan public.billing_plans;
  ready boolean;
begin
  if p_slug is null or char_length(p_slug) > 80 then return null; end if;
  select * into org from public.organizations o where o.slug = p_slug;
  if not found then return null; end if;
  select * into form from public.intake_forms f where f.organization_id = org.id and f.enabled;
  if not found then return null; end if;
  select * into plan from public.billing_plans b where b.id = form.plan_id and b.organization_id = org.id and b.active;
  select coalesce(a.charges_enabled, false) into ready from public.billing_accounts a where a.organization_id = org.id;
  return jsonb_build_object(
    'orgName', org.name,
    'headline', form.headline,
    'intro', form.intro,
    'plan', case when plan.id is not null and coalesce(ready, false) then jsonb_build_object(
      'name', plan.name, 'amountCents', plan.amount_cents, 'interval', plan.billing_interval,
      'setupFeeCents', plan.setup_fee_cents, 'trialDays', plan.trial_days) end);
end;
$$;

revoke all on function public.public_intake_form(text) from public, anon, authenticated;
grant execute on function public.public_intake_form(text) to service_role;

-- Recebe o formulário preenchido: lead + protótipo + versão + link de prévia.
create or replace function public.public_intake_submit(
  p_slug text,
  p_lead jsonb,
  p_document jsonb,
  p_audit jsonb,
  p_link_id uuid,
  p_token text,
  p_ciphertext text,
  p_consent jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org public.organizations;
  form public.intake_forms;
  lead_id uuid;
  reused boolean := false;
  phone text := nullif(btrim(p_lead->>'phone_e164'), '');
  lead_email text := lower(nullif(btrim(p_lead->>'email'), ''));
  lead_name text := left(btrim(coalesce(p_lead->>'name', '')), 200);
  proto_id uuid;
  version_id uuid;
  page jsonb;
  pos smallint := 0;
begin
  select * into org from public.organizations o where o.slug = p_slug;
  if not found then
    raise exception 'form not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into form from public.intake_forms f where f.organization_id = org.id and f.enabled for update;
  if not found then
    raise exception 'form disabled' using errcode = 'P0002', hint = 'not_found';
  end if;

  if char_length(lead_name) < 2 then
    raise exception 'invalid name' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if phone is not null and phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid phone' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if lead_email is not null and (char_length(lead_email) > 254 or lead_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'invalid email' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' or pg_column_size(p_document) > 4194304
     or (p_document->>'schemaVersion') is distinct from '1'
     or jsonb_typeof(p_document->'theme') is distinct from 'object'
     or jsonb_typeof(p_document->'globals') is distinct from 'object'
     or jsonb_typeof(p_document->'pages') is distinct from 'array'
     or jsonb_array_length(p_document->'pages') not between 1 and 12
     or p_audit is null or jsonb_typeof(p_audit) <> 'object' or pg_column_size(p_audit) > 65536 then
    raise exception 'invalid document' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if p_link_id is null or p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or p_ciphertext is null or p_ciphertext !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{100,200}$' then
    raise exception 'invalid link' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if coalesce((p_consent->>'accepted')::boolean, false) is not true then
    raise exception 'consent required' using errcode = '22023', hint = 'invalid_metadata';
  end if;

  -- Teto diário por organização (o servidor também limita por IP).
  if (select count(*) from public.lead_activities a
       where a.organization_id = org.id and a.type = 'form_submitted' and a.created_at > now() - interval '24 hours') >= 100 then
    raise exception 'daily limit' using errcode = 'P0001', hint = 'rate_limited';
  end if;

  -- Mesmo telefone na organização: reaproveita o lead.
  if phone is not null then
    select l.id into lead_id from public.leads l
     where l.organization_id = org.id and l.phone_e164 = phone and l.deleted_at is null
     order by l.created_at limit 1;
    reused := lead_id is not null;
  end if;

  if lead_id is null then
    insert into public.leads (organization_id, name, category, niche, phone_e164, phone_display, email, address, city, state, source)
    values (
      org.id, lead_name,
      left(nullif(btrim(p_lead->>'category'), ''), 120),
      left(nullif(btrim(p_lead->>'niche'), ''), 80),
      phone,
      left(nullif(btrim(p_lead->>'phone_display'), ''), 40),
      lead_email,
      left(nullif(btrim(p_lead->>'address'), ''), 400),
      left(nullif(btrim(p_lead->>'city'), ''), 120),
      left(nullif(btrim(p_lead->>'state'), ''), 80),
      'form')
    returning id into lead_id;
  else
    -- Completa só o que estava vazio; nada do que a agência anotou é trocado.
    update public.leads l set
      email = coalesce(l.email, lead_email::extensions.citext),
      niche = coalesce(l.niche, left(nullif(btrim(p_lead->>'niche'), ''), 80)),
      city = coalesce(l.city, left(nullif(btrim(p_lead->>'city'), ''), 120)),
      state = coalesce(l.state, left(nullif(btrim(p_lead->>'state'), ''), 80)),
      address = coalesce(l.address, left(nullif(btrim(p_lead->>'address'), ''), 400))
     where l.id = lead_id;
  end if;

  insert into public.prototypes (organization_id, lead_id, name, status, schema_version, theme, globals, billing_plan_id)
  values (org.id, lead_id, left(lead_name, 120), 'draft', 1, p_document->'theme', p_document->'globals', form.plan_id)
  returning id into proto_id;

  for page in select * from jsonb_array_elements(p_document->'pages') loop
    insert into public.prototype_pages (organization_id, prototype_id, path, title, position, content, seo)
    values (org.id, proto_id, page->>'path', page->>'title', pos, page->'root', coalesce(page->'seo', '{}'::jsonb));
    pos := pos + 1;
  end loop;

  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason)
  values (org.id, proto_id, 1, p_document, 1, 'template')
  returning id into version_id;
  update public.prototypes set current_version_id = version_id where id = proto_id;

  insert into public.generation_jobs (organization_id, lead_id, prototype_id, engine, status, current_step, steps,
                                      idempotency_key, started_at, finished_at)
  values (org.id, lead_id, proto_id, 'template', 'succeeded', 'persist',
          jsonb_build_object('validation', jsonb_build_object('output', p_audit, 'finished_at', now())),
          'form-' || replace(p_link_id::text, '-', ''), now(), now());

  insert into public.prototype_share_links (id, organization_id, prototype_id, token_hash, token_ciphertext)
  values (p_link_id, org.id, proto_id, extensions.digest(p_token, 'sha256'), p_ciphertext);

  perform app.lead_activity(org.id, lead_id, 'form_submitted',
                            jsonb_build_object('prototype_id', proto_id, 'reused', reused,
                                               'consent_at', now(), 'consent_version', left(coalesce(p_consent->>'version', ''), 20)));
  perform app.audit(org.id, 'intake.submitted', 'prototype', proto_id::text,
                    jsonb_build_object('lead_id', lead_id, 'reused', reused));
  perform app.notify(org.id, 'lead.form_submitted', 'Novo pedido de site pelo formulário', lead_name,
                     'leads/' || lead_id, null);

  return jsonb_build_object('leadId', lead_id, 'prototypeId', proto_id);
end;
$$;

revoke all on function public.public_intake_submit(text, jsonb, jsonb, jsonb, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.public_intake_submit(text, jsonb, jsonb, jsonb, uuid, text, text, jsonb) to service_role;
