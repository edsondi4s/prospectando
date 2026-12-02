-- =============================================================================
-- Etapa 3 — Leads, pipeline (kanban), lembretes, tags, notas e atividades.
-- Convenções: organization_id + RLS forçada + FKs compostas (organization_id, id)
-- que impedem referências entre organizações (defesa contra IDOR).
-- =============================================================================

create extension if not exists unaccent with schema extensions;

create type public.lead_source as enum ('google_places', 'instagram', 'manual', 'import');
create type public.stage_kind as enum (
  'new', 'analysis', 'qualified', 'prototype_in_progress', 'prototype_done',
  'proposal_ready', 'proposal_sent', 'negotiation', 'won', 'lost'
);
create type public.contact_kind as enum ('phone', 'email', 'whatsapp', 'instagram', 'website', 'other');
create type public.consent_status as enum ('unknown', 'granted', 'denied');

-- Normalização de texto para busca e deduplicação.
create or replace function app.normalize_text(value text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(lower(extensions.unaccent(coalesce(value, ''))), '[^a-z0-9]+', ' ', 'g')), '');
$$;

-- Executa a verificação apenas para chamadas de usuários (auth.uid() presente).
create or replace function app.is_system()
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is null;
$$;

-- -----------------------------------------------------------------------------
-- leads
-- -----------------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  normalized_name text,
  category text check (char_length(category) <= 120),
  niche text check (char_length(niche) <= 80),
  website_url text check (website_url ~ '^https?://' and char_length(website_url) <= 2048),
  has_website boolean generated always as (website_url is not null) stored,
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  phone_display text check (char_length(phone_display) <= 40),
  email extensions.citext check (char_length(email::text) <= 254 and email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address text check (char_length(address) <= 400),
  city text check (char_length(city) <= 120),
  state text check (char_length(state) <= 80),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  rating numeric(2, 1) check (rating between 0 and 5),
  ratings_count integer check (ratings_count >= 0),
  google_maps_url text check (google_maps_url ~ '^https://' and char_length(google_maps_url) <= 2048),
  source public.lead_source not null default 'manual',
  opportunity_score smallint not null default 0 check (opportunity_score between 0 and 100),
  score_breakdown jsonb not null default '[]'::jsonb,
  score_version smallint not null default 1,
  owner_id uuid,
  do_not_contact boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id)
);

create index leads_org_created_idx on public.leads (organization_id, created_at desc) where deleted_at is null;
create index leads_org_score_idx on public.leads (organization_id, opportunity_score desc) where deleted_at is null;
create index leads_org_niche_idx on public.leads (organization_id, niche) where deleted_at is null;
create index leads_org_phone_idx on public.leads (organization_id, phone_e164) where phone_e164 is not null;
create index leads_org_owner_idx on public.leads (organization_id, owner_id);
create index leads_name_trgm_idx on public.leads using gin (normalized_name extensions.gin_trgm_ops);
create index leads_org_geo_idx on public.leads (organization_id, latitude, longitude) where latitude is not null;

create or replace function app.leads_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.normalized_name := app.normalize_text(new.name);
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if not app.is_system()
       and new.owner_id is not null and new.owner_id <> auth.uid()
       and not app.has_role(new.organization_id, '{admin,manager}') then
      raise exception 'only managers can assign leads to others' using errcode = '42501', hint = 'forbidden';
    end if;
    return new;
  end if;

  if not app.is_system() then
    if new.owner_id is distinct from old.owner_id and not app.has_role(new.organization_id, '{admin,manager}') then
      raise exception 'only managers can reassign leads' using errcode = '42501', hint = 'forbidden';
    end if;
    if new.deleted_at is distinct from old.deleted_at and not app.has_role(new.organization_id, '{admin,manager}') then
      raise exception 'only managers can delete leads' using errcode = '42501', hint = 'forbidden';
    end if;
  end if;
  return new;
end;
$$;

create trigger leads_before_write
  before insert or update on public.leads
  for each row execute function app.leads_before_write();

create trigger leads_updated_at
  before update on public.leads
  for each row execute function app.set_updated_at();

create trigger leads_immutable
  before update on public.leads
  for each row execute function app.prevent_column_change('id', 'organization_id', 'created_by', 'created_at', 'source');

-- -----------------------------------------------------------------------------
-- lead_sources (procedência e dados brutos com expiração — risco R-01)
-- -----------------------------------------------------------------------------
create table public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  provider public.lead_source not null,
  external_id text not null check (char_length(external_id) <= 512),
  raw_payload jsonb not null default '{}'::jsonb check (pg_column_size(raw_payload) <= 16384),
  fetched_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (organization_id, provider, external_id),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade
);
create index lead_sources_lead_idx on public.lead_sources (lead_id);

-- -----------------------------------------------------------------------------
-- lead_contacts
-- -----------------------------------------------------------------------------
create table public.lead_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  kind public.contact_kind not null,
  value text not null check (char_length(btrim(value)) between 1 and 254),
  label text check (char_length(label) <= 60),
  is_primary boolean not null default false,
  consent_status public.consent_status not null default 'unknown',
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade
);
create index lead_contacts_lead_idx on public.lead_contacts (lead_id);

-- -----------------------------------------------------------------------------
-- tags
-- -----------------------------------------------------------------------------
create table public.tags (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name extensions.citext not null check (char_length(btrim(name::text)) between 1 and 32),
  color text not null default 'neutral' check (color in ('neutral', 'primary', 'success', 'warning', 'danger', 'violet')),
  created_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);

create table public.lead_tags (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  tag_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (lead_id, tag_id),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (organization_id, tag_id) references public.tags (organization_id, id) on delete cascade
);
create index lead_tags_tag_idx on public.lead_tags (tag_id);

-- -----------------------------------------------------------------------------
-- lead_notes
-- -----------------------------------------------------------------------------
create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (author_id) references public.profiles (id) on delete set null
);
create index lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);

create trigger lead_notes_updated_at
  before update on public.lead_notes
  for each row execute function app.set_updated_at();

create trigger lead_notes_immutable
  before update on public.lead_notes
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'author_id', 'created_at');

-- -----------------------------------------------------------------------------
-- lead_activities (linha do tempo, append-only)
-- -----------------------------------------------------------------------------
create table public.lead_activities (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  actor_id uuid references auth.users (id) on delete set null,
  type text not null check (type ~ '^[a-z_]+$'),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (actor_id) references public.profiles (id) on delete set null
);
create index lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);

create or replace function app.lead_activity(p_org uuid, p_lead uuid, p_type text, p_payload jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
  values (p_org, p_lead, auth.uid(), p_type, coalesce(p_payload, '{}'::jsonb));
$$;

create or replace function app.activities_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (
    select 1 from public.leads l where l.id = old.lead_id and l.organization_id = old.organization_id
  ) then
    return old; -- cascata da exclusão do lead/organização
  end if;
  raise exception 'lead_activities is append-only' using errcode = '42501';
end;
$$;

create trigger lead_activities_append_only
  before update or delete on public.lead_activities
  for each row execute function app.activities_append_only();

-- -----------------------------------------------------------------------------
-- pipeline_stages / pipeline_cards
-- -----------------------------------------------------------------------------
create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind public.stage_kind not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  position smallint not null,
  color text not null default 'neutral' check (color in ('neutral', 'primary', 'success', 'warning', 'danger', 'violet')),
  created_at timestamptz not null default now(),
  unique (organization_id, kind),
  unique (organization_id, id)
);

create table public.pipeline_cards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null unique,
  stage_id uuid not null,
  position numeric not null,
  entered_stage_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (organization_id, stage_id) references public.pipeline_stages (organization_id, id) on delete restrict
);
create index pipeline_cards_stage_idx on public.pipeline_cards (stage_id, position);

create or replace function app.seed_pipeline_stages(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.pipeline_stages (organization_id, kind, name, position, color)
  values
    (p_org, 'new', 'Novo lead', 1, 'neutral'),
    (p_org, 'analysis', 'Em análise', 2, 'neutral'),
    (p_org, 'qualified', 'Qualificado', 3, 'primary'),
    (p_org, 'prototype_in_progress', 'Protótipo em desenvolvimento', 4, 'violet'),
    (p_org, 'prototype_done', 'Protótipo concluído', 5, 'violet'),
    (p_org, 'proposal_ready', 'Proposta preparada', 6, 'warning'),
    (p_org, 'proposal_sent', 'Proposta enviada', 7, 'warning'),
    (p_org, 'negotiation', 'Em negociação', 8, 'primary'),
    (p_org, 'won', 'Convertido', 9, 'success'),
    (p_org, 'lost', 'Perdido', 10, 'danger')
  on conflict (organization_id, kind) do nothing;
$$;

create or replace function app.on_organization_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.seed_pipeline_stages(new.id);
  return new;
end;
$$;

create trigger organizations_seed_pipeline
  after insert on public.organizations
  for each row execute function app.on_organization_created();

-- Organizações existentes recebem os estágios padrão.
select app.seed_pipeline_stages(id) from public.organizations;

-- Novo lead → cartão no estágio "Novo lead" + atividade de criação.
create or replace function app.on_lead_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  stage uuid;
  next_pos numeric;
begin
  select s.id into stage from public.pipeline_stages s where s.organization_id = new.organization_id and s.kind = 'new';
  select coalesce(max(c.position), 0) + 1024 into next_pos from public.pipeline_cards c where c.stage_id = stage;
  insert into public.pipeline_cards (organization_id, lead_id, stage_id, position)
  values (new.organization_id, new.id, stage, next_pos);
  perform app.lead_activity(new.organization_id, new.id, 'created', jsonb_build_object('source', new.source));
  return new;
end;
$$;

create trigger leads_after_insert
  after insert on public.leads
  for each row execute function app.on_lead_created();

-- Mudanças relevantes geram atividade.
create or replace function app.on_lead_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    perform app.lead_activity(new.organization_id, new.id, 'owner_changed',
      jsonb_build_object('from', old.owner_id, 'to', new.owner_id));
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    perform app.lead_activity(new.organization_id, new.id,
      case when new.deleted_at is null then 'restored' else 'deleted' end, '{}'::jsonb);
  end if;
  if (new.name, new.website_url, new.phone_e164, new.email, new.niche, new.category, new.address)
     is distinct from (old.name, old.website_url, old.phone_e164, old.email, old.niche, old.category, old.address) then
    perform app.lead_activity(new.organization_id, new.id, 'updated', '{}'::jsonb);
  end if;
  return new;
end;
$$;

create trigger leads_after_update
  after update on public.leads
  for each row execute function app.on_lead_updated();

create or replace function app.on_note_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.lead_activity(new.organization_id, new.lead_id, 'note_added', jsonb_build_object('note_id', new.id));
  return new;
end;
$$;

create trigger lead_notes_after_insert
  after insert on public.lead_notes
  for each row execute function app.on_note_created();

-- -----------------------------------------------------------------------------
-- reminders
-- -----------------------------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  user_id uuid not null,
  remind_at timestamptz not null,
  note text not null check (char_length(btrim(note)) between 1 and 500),
  done_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, lead_id) references public.leads (organization_id, id) on delete cascade,
  foreign key (organization_id, user_id) references public.organization_members (organization_id, user_id) on delete cascade
);
create index reminders_user_due_idx on public.reminders (organization_id, user_id, remind_at) where done_at is null;
create index reminders_lead_idx on public.reminders (lead_id);

create trigger reminders_immutable
  before update on public.reminders
  for each row execute function app.prevent_column_change('id', 'organization_id', 'lead_id', 'created_by', 'created_at');

create or replace function app.reminders_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  if not app.is_system() and new.user_id <> auth.uid() and not app.has_role(new.organization_id, '{admin,manager}') then
    raise exception 'only managers can create reminders for others' using errcode = '42501', hint = 'forbidden';
  end if;
  return new;
end;
$$;

create trigger reminders_before_insert
  before insert on public.reminders
  for each row execute function app.reminders_before_insert();

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.leads enable row level security;
alter table public.leads force row level security;
alter table public.lead_sources enable row level security;
alter table public.lead_sources force row level security;
alter table public.lead_contacts enable row level security;
alter table public.lead_contacts force row level security;
alter table public.tags enable row level security;
alter table public.tags force row level security;
alter table public.lead_tags enable row level security;
alter table public.lead_tags force row level security;
alter table public.lead_notes enable row level security;
alter table public.lead_notes force row level security;
alter table public.lead_activities enable row level security;
alter table public.lead_activities force row level security;
alter table public.pipeline_stages enable row level security;
alter table public.pipeline_stages force row level security;
alter table public.pipeline_cards enable row level security;
alter table public.pipeline_cards force row level security;
alter table public.reminders enable row level security;
alter table public.reminders force row level security;

revoke all on public.leads, public.lead_sources, public.lead_contacts, public.tags, public.lead_tags,
  public.lead_notes, public.lead_activities, public.pipeline_stages, public.pipeline_cards, public.reminders
  from anon, authenticated;
grant all on public.leads, public.lead_sources, public.lead_contacts, public.tags, public.lead_tags,
  public.lead_notes, public.lead_activities, public.pipeline_stages, public.pipeline_cards, public.reminders
  to service_role;

-- leads ------------------------------------------------------------------------
grant select, insert on public.leads to authenticated;
grant update (name, category, niche, website_url, phone_e164, phone_display, email, address, city, state,
  latitude, longitude, rating, ratings_count, google_maps_url, opportunity_score, score_breakdown,
  score_version, owner_id, do_not_contact, deleted_at) on public.leads to authenticated;

create policy leads_select on public.leads for select to authenticated
  using (app.can_access(organization_id) and (deleted_at is null or app.has_role(organization_id, '{admin,manager}')));
create policy leads_insert on public.leads for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}') and deleted_at is null);
create policy leads_update on public.leads for update to authenticated
  using (app.can_act(organization_id, '{admin,manager,sales}'))
  with check (app.can_act(organization_id, '{admin,manager,sales}'));

-- lead_sources (leitura; escrita via importação) ----------------------------------
grant select on public.lead_sources to authenticated;
create policy lead_sources_select on public.lead_sources for select to authenticated
  using (app.can_access(organization_id));

-- lead_contacts ------------------------------------------------------------------
grant select, insert, delete on public.lead_contacts to authenticated;
grant update (kind, value, label, is_primary, consent_status, consent_at) on public.lead_contacts to authenticated;
create policy lead_contacts_select on public.lead_contacts for select to authenticated
  using (app.can_access(organization_id));
create policy lead_contacts_insert on public.lead_contacts for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}'));
create policy lead_contacts_update on public.lead_contacts for update to authenticated
  using (app.can_act(organization_id, '{admin,manager,sales}'))
  with check (app.can_act(organization_id, '{admin,manager,sales}'));
create policy lead_contacts_delete on public.lead_contacts for delete to authenticated
  using (app.can_act(organization_id, '{admin,manager,sales}'));

-- tags ---------------------------------------------------------------------------
grant select, insert, delete on public.tags to authenticated;
grant update (name, color) on public.tags to authenticated;
create policy tags_select on public.tags for select to authenticated using (app.can_access(organization_id));
create policy tags_insert on public.tags for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}'));
create policy tags_update on public.tags for update to authenticated
  using (app.can_act(organization_id, '{admin,manager}')) with check (app.can_act(organization_id, '{admin,manager}'));
create policy tags_delete on public.tags for delete to authenticated
  using (app.can_act(organization_id, '{admin,manager}'));

grant select, insert, delete on public.lead_tags to authenticated;
create policy lead_tags_select on public.lead_tags for select to authenticated using (app.can_access(organization_id));
create policy lead_tags_insert on public.lead_tags for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}'));
create policy lead_tags_delete on public.lead_tags for delete to authenticated
  using (app.can_act(organization_id, '{admin,manager,sales}'));

-- lead_notes ---------------------------------------------------------------------
grant select, insert, delete on public.lead_notes to authenticated;
grant update (body) on public.lead_notes to authenticated;
create policy lead_notes_select on public.lead_notes for select to authenticated using (app.can_access(organization_id));
create policy lead_notes_insert on public.lead_notes for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}') and author_id = auth.uid());
create policy lead_notes_update on public.lead_notes for update to authenticated
  using (author_id = auth.uid() and app.can_access(organization_id))
  with check (author_id = auth.uid());
create policy lead_notes_delete on public.lead_notes for delete to authenticated
  using ((author_id = auth.uid() and app.can_access(organization_id)) or app.can_act(organization_id, '{admin,manager}'));

-- lead_activities (somente leitura) ------------------------------------------------
grant select on public.lead_activities to authenticated;
create policy lead_activities_select on public.lead_activities for select to authenticated
  using (app.can_access(organization_id));

-- pipeline_stages ------------------------------------------------------------------
grant select on public.pipeline_stages to authenticated;
grant update (name, color) on public.pipeline_stages to authenticated;
create policy pipeline_stages_select on public.pipeline_stages for select to authenticated
  using (app.can_access(organization_id));
create policy pipeline_stages_update on public.pipeline_stages for update to authenticated
  using (app.can_act(organization_id, '{admin}')) with check (app.can_act(organization_id, '{admin}'));

-- pipeline_cards (leitura; movimentação via RPC) --------------------------------------
grant select on public.pipeline_cards to authenticated;
create policy pipeline_cards_select on public.pipeline_cards for select to authenticated
  using (app.can_access(organization_id));

-- reminders ------------------------------------------------------------------------
grant select, insert, delete on public.reminders to authenticated;
grant update (remind_at, note, done_at) on public.reminders to authenticated;
create policy reminders_select on public.reminders for select to authenticated using (app.can_access(organization_id));
create policy reminders_insert on public.reminders for insert to authenticated
  with check (app.can_act(organization_id, '{admin,manager,sales}'));
create policy reminders_update on public.reminders for update to authenticated
  using (app.can_access(organization_id) and (user_id = auth.uid() or created_by = auth.uid() or app.has_role(organization_id, '{admin,manager}')))
  with check (app.can_access(organization_id));
create policy reminders_delete on public.reminders for delete to authenticated
  using (app.can_access(organization_id) and (created_by = auth.uid() or app.has_role(organization_id, '{admin,manager}')));

-- =============================================================================
-- RPC: mover cartão no kanban
-- =============================================================================
create or replace function public.move_pipeline_card(
  p_card uuid,
  p_stage uuid,
  p_before uuid default null,  -- cartão que ficará imediatamente acima
  p_after uuid default null    -- cartão que ficará imediatamente abaixo
)
returns table (stage_id uuid, "position" numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  card public.pipeline_cards;
  target public.pipeline_stages;
  previous public.pipeline_stages;
  before_pos numeric;
  after_pos numeric;
  new_pos numeric;
begin
  select * into card from public.pipeline_cards where id = p_card for update;
  if not found then
    raise exception 'card not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(card.organization_id, '{admin,manager,sales}');

  select * into target from public.pipeline_stages where id = p_stage and organization_id = card.organization_id;
  if not found then
    raise exception 'stage not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  if p_before is not null then
    select c.position into before_pos from public.pipeline_cards c
     where c.id = p_before and c.stage_id = target.id and c.id <> card.id;
    if not found then raise exception 'invalid neighbor' using errcode = '22023', hint = 'invalid_position'; end if;
  end if;
  if p_after is not null then
    select c.position into after_pos from public.pipeline_cards c
     where c.id = p_after and c.stage_id = target.id and c.id <> card.id;
    if not found then raise exception 'invalid neighbor' using errcode = '22023', hint = 'invalid_position'; end if;
  end if;

  new_pos := case
    when before_pos is not null and after_pos is not null then (before_pos + after_pos) / 2
    when before_pos is not null then before_pos + 1024
    when after_pos is not null then after_pos - 1024
    else coalesce((select max(c.position) from public.pipeline_cards c where c.stage_id = target.id and c.id <> card.id), 0) + 1024
  end;

  update public.pipeline_cards
     set stage_id = target.id,
         position = new_pos,
         entered_stage_at = case when card.stage_id = target.id then entered_stage_at else now() end,
         updated_at = now()
   where id = card.id;

  if card.stage_id <> target.id then
    select * into previous from public.pipeline_stages where id = card.stage_id;
    perform app.lead_activity(card.organization_id, card.lead_id, 'stage_changed',
      jsonb_build_object('from', previous.kind, 'to', target.kind, 'from_name', previous.name, 'to_name', target.name));
  end if;

  return query select target.id, new_pos;
end;
$$;

revoke execute on function public.move_pipeline_card(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.move_pipeline_card(uuid, uuid, uuid, uuid) to authenticated;
-- Funções novas do schema app: PUBLIC perde EXECUTE; apenas as usadas por
-- triggers SECURITY INVOKER ficam disponíveis a authenticated.
revoke execute on function
  app.normalize_text(text), app.is_system(), app.leads_before_write(), app.lead_activity(uuid, uuid, text, jsonb),
  app.activities_append_only(), app.seed_pipeline_stages(uuid), app.on_organization_created(), app.on_lead_created(),
  app.on_lead_updated(), app.on_note_created(), app.reminders_before_insert()
from public, anon, authenticated;
grant execute on function app.normalize_text(text), app.is_system() to authenticated, service_role;
