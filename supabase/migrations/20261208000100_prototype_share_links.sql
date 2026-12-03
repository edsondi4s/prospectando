-- =============================================================================
-- Links de compartilhamento de protótipos
--
-- Um link público e somente leitura para o cliente ver o protótipo sem login.
-- Mesmo padrão dos convites: o token (32 bytes aleatórios) só é exibido na
-- criação; o banco guarda apenas o sha256. Revogável, com validade opcional e
-- contagem de visualizações. A leitura pública passa por uma única RPC que
-- devolve só o conteúdo do protótipo, sem dados internos do lead.
-- =============================================================================

create table public.prototype_share_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  prototype_id uuid not null,
  token_hash bytea not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  view_count integer not null default 0 check (view_count >= 0),
  last_viewed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, prototype_id) references public.prototypes (organization_id, id) on delete cascade
);
create index prototype_share_links_proto_idx on public.prototype_share_links (organization_id, prototype_id, created_at desc);

create trigger prototype_share_links_immutable
  before update on public.prototype_share_links
  for each row execute function app.prevent_column_change('id', 'organization_id', 'prototype_id', 'token_hash', 'created_at');

alter table public.prototype_share_links enable row level security;
alter table public.prototype_share_links force row level security;
revoke all on public.prototype_share_links from anon, authenticated;
-- token_hash nunca é exposto à API.
grant select (id, organization_id, prototype_id, expires_at, revoked_at, view_count, last_viewed_at, created_by, created_at)
  on public.prototype_share_links to authenticated;
grant all on public.prototype_share_links to service_role;

create policy prototype_share_links_select on public.prototype_share_links
  for select to authenticated
  using (app.can_access(organization_id));

-- Cria um link. Retorna o token em texto claro UMA única vez.
create or replace function public.create_prototype_share_link(p_prototype uuid, p_days integer)
returns table (link_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  raw_token text := encode(extensions.gen_random_bytes(32), 'hex');
  expires timestamptz;
  new_id uuid;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer,sales}');
  if p_days is not null and p_days not between 1 and 365 then
    raise exception 'invalid expiration' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if (select count(*) from public.prototype_share_links l
       where l.prototype_id = proto.id and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())) >= 20 then
    raise exception 'too many active links' using errcode = 'P0001', hint = 'share_link_limit';
  end if;

  expires := case when p_days is null then null else now() + make_interval(days => p_days) end;
  insert into public.prototype_share_links (organization_id, prototype_id, token_hash, expires_at, created_by)
  values (proto.organization_id, proto.id, extensions.digest(raw_token, 'sha256'), expires, auth.uid())
  returning id into new_id;

  perform app.audit(proto.organization_id, 'prototype.share_link_created', 'prototype', proto.id::text,
                    jsonb_build_object('link_id', new_id, 'expires_at', expires));
  return query select new_id, raw_token, expires;
end;
$$;

create or replace function public.revoke_prototype_share_link(p_link uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.prototype_share_links;
begin
  select * into link from public.prototype_share_links where id = p_link for update;
  if not found then
    raise exception 'link not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(link.organization_id, '{admin,manager,developer,sales}');
  if link.revoked_at is null then
    update public.prototype_share_links set revoked_at = now() where id = link.id;
    perform app.audit(link.organization_id, 'prototype.share_link_revoked', 'prototype', link.prototype_id::text,
                      jsonb_build_object('link_id', link.id));
  end if;
end;
$$;

-- Leitura pública (anon): devolve só o conteúdo do protótipo e registra a
-- visualização. Link inexistente, revogado, expirado ou de protótipo excluído
-- retorna null, sem distinguir o motivo.
create or replace function public.get_shared_prototype(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.prototype_share_links;
  proto public.prototypes;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into link from public.prototype_share_links l
   where l.token_hash = extensions.digest(p_token, 'sha256')
     and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())
   for update;
  if not found then
    return null;
  end if;
  select * into proto from public.prototypes p
   where p.id = link.prototype_id and p.organization_id = link.organization_id and p.deleted_at is null;
  if not found then
    return null;
  end if;

  update public.prototype_share_links
     set view_count = view_count + 1, last_viewed_at = now()
   where id = link.id;
  -- Primeira visualização vira atividade do lead (o vendedor vê que o cliente abriu).
  if link.view_count = 0 and proto.lead_id is not null then
    insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
    values (proto.organization_id, proto.lead_id, null, 'prototype_viewed',
            jsonb_build_object('prototype_id', proto.id, 'link_id', link.id));
  end if;

  return jsonb_build_object(
    'name', proto.name,
    'theme', proto.theme,
    'globals', proto.globals,
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', pg.path, 'title', pg.title, 'seo', pg.seo, 'content', pg.content) order by pg.position)
        from public.prototype_pages pg
       where pg.prototype_id = proto.id and pg.organization_id = proto.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_prototype_share_link(uuid, integer) from public, anon;
revoke all on function public.revoke_prototype_share_link(uuid) from public, anon;
revoke all on function public.get_shared_prototype(text) from public;
grant execute on function public.create_prototype_share_link(uuid, integer) to authenticated;
grant execute on function public.revoke_prototype_share_link(uuid) to authenticated;
grant execute on function public.get_shared_prototype(text) to anon, authenticated;
