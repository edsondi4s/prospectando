-- Link compartilhado respeita os ajustes de velocidade do editor (animações e
-- vídeo da abertura). Só `settings.performance` sai do banco: SEO, pixels e
-- scripts nunca são expostos no link público.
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
    'performance', case when jsonb_typeof(proto.settings->'performance') = 'object' then proto.settings->'performance' else '{}'::jsonb end,
    'globals', proto.globals,
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', pg.path, 'title', pg.title, 'seo', pg.seo, 'content', pg.content) order by pg.position)
        from public.prototype_pages pg
       where pg.prototype_id = proto.id and pg.organization_id = proto.organization_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_shared_prototype(text) from public;
grant execute on function public.get_shared_prototype(text) to anon, authenticated;
