-- Publicar um site exige assinatura em dia (ativa, em teste ou dentro da carência).
-- Sites que já estão publicados podem receber novas versões; se a assinatura
-- vencer, eles saem do ar pela regra de billing_required (public_site).
create or replace function public.publish_prototype(p_prototype uuid, p_slug text)
returns table (version_number integer, site_slug text, published_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  slug text := lower(btrim(coalesce(p_slug, '')));
  next_number integer;
  version_id uuid;
  now_ts timestamptz := now();
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  if proto.published_version_id is null and not app.site_billing_ok(p_prototype) then
    raise exception 'subscription required' using errcode = 'P0001', hint = 'subscription_required';
  end if;
  if slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' or app.site_slug_reserved(slug) then
    raise exception 'invalid slug' using errcode = '22023', hint = 'invalid_slug';
  end if;
  perform 1 from public.prototypes p where p.id = p_prototype for update;
  if exists (select 1 from public.prototypes p where p.site_slug = slug::extensions.citext and p.id <> p_prototype) then
    raise exception 'slug taken' using errcode = '23505', hint = 'slug_taken';
  end if;
  if not exists (select 1 from public.prototype_pages pg where pg.prototype_id = p_prototype and pg.path = '/') then
    raise exception 'home page required' using errcode = '22023', hint = 'home_required';
  end if;

  select coalesce(max(v.number), 0) + 1 into next_number from public.prototype_versions v where v.prototype_id = p_prototype;
  insert into public.prototype_versions (organization_id, prototype_id, number, snapshot, schema_version, reason, created_by)
  values (proto.organization_id, p_prototype, next_number, app.prototype_publish_snapshot(p_prototype), proto.schema_version, 'publish', auth.uid())
  returning id into version_id;

  update public.prototypes
     set site_slug = slug, published_version_id = version_id, published_at = now_ts, status = 'published',
         -- Publicado com assinatura: o site passa a depender dela.
         billing_required = billing_required or app.site_billing_ok(p_prototype)
   where id = p_prototype;
  perform app.audit(proto.organization_id, 'prototype.published', 'prototype', p_prototype::text,
                    jsonb_build_object('number', next_number, 'slug', slug));
  return query select next_number, slug, now_ts;
end;
$$;

-- A equipe (inclusive quem não vê o financeiro) sabe se o site já pode ser publicado.
create or replace function public.prototype_subscription_live(p_prototype uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.prototypes p where p.id = p_prototype and app.can_access(p.organization_id))
     and app.site_billing_ok(p_prototype);
$$;
revoke all on function public.prototype_subscription_live(uuid) from public, anon;
grant execute on function public.prototype_subscription_live(uuid) to authenticated;
