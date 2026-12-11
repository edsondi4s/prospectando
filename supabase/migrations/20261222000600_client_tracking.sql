-- Pixels e scripts pelo cliente do site.
-- Pixels (só o ID; o código oficial é gerado pela plataforma): qualquer cliente do site.
-- Scripts próprios: só com o editor avançado liberado (aceite dos riscos); o
-- cliente cria, ativa e remove os do próprio site. A agência é avisada.

drop policy if exists prototype_integrations_select on public.prototype_integrations;
create policy prototype_integrations_select on public.prototype_integrations for select to authenticated
  using (app.can_access(organization_id) or app.is_site_client(prototype_id));

drop policy if exists prototype_scripts_select on public.prototype_scripts;
create policy prototype_scripts_select on public.prototype_scripts for select to authenticated
  using (app.can_act(organization_id, '{admin,developer}') or app.client_advanced_ok(prototype_id));

create or replace function public.set_prototype_integration(p_prototype uuid, p_provider text, p_id text, p_enabled boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not app.is_site_client(p_prototype) then
    perform app.require_role(proto.organization_id, '{admin,manager,developer}');
  end if;
  if p_provider not in ('ga4', 'gtm', 'google_ads', 'meta_pixel', 'tiktok_pixel', 'clarity', 'hotjar') then
    raise exception 'invalid provider' using errcode = '22023', hint = 'invalid_integration';
  end if;

  if p_id is null or btrim(p_id) = '' then
    delete from public.prototype_integrations where prototype_id = p_prototype and provider = p_provider;
    perform app.audit(proto.organization_id, 'prototype.integration_removed', 'prototype', p_prototype::text,
                      jsonb_build_object('provider', p_provider));
    return;
  end if;
  if not app.integration_id_ok(p_provider, btrim(p_id)) then
    raise exception 'invalid integration id' using errcode = '22023', hint = 'invalid_integration';
  end if;

  insert into public.prototype_integrations (organization_id, prototype_id, provider, config, enabled, updated_by)
  values (proto.organization_id, p_prototype, p_provider, jsonb_build_object('id', btrim(p_id)), coalesce(p_enabled, true), auth.uid())
  on conflict (prototype_id, provider) do update
    set config = excluded.config, enabled = excluded.enabled, updated_by = excluded.updated_by;
  perform app.audit(proto.organization_id, 'prototype.integration_saved', 'prototype', p_prototype::text,
                    jsonb_build_object('provider', p_provider, 'enabled', coalesce(p_enabled, true)));
end;
$$;

create or replace function public.save_prototype_script(
  p_prototype uuid,
  p_script uuid,
  p_name text,
  p_placement text,
  p_content text,
  p_origins text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  script_id uuid;
begin
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not app.client_advanced_ok(p_prototype) then
    perform app.require_role(proto.organization_id, '{admin,developer}');
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80
     or p_placement not in ('head', 'body_end')
     or p_content is null or char_length(p_content) not between 1 and 20000
     or cardinality(coalesce(p_origins, '{}')) > 10 or not app.origins_ok(p_origins) then
    raise exception 'invalid script' using errcode = '22023', hint = 'invalid_script';
  end if;

  if p_script is null then
    insert into public.prototype_scripts (organization_id, prototype_id, name, placement, content, allowed_origins, created_by)
    values (proto.organization_id, p_prototype, btrim(p_name), p_placement, p_content, coalesce(p_origins, '{}'), auth.uid())
    returning id into script_id;
  else
    update public.prototype_scripts
       set name = btrim(p_name), placement = p_placement, content = p_content, allowed_origins = coalesce(p_origins, '{}'),
           enabled = false, approved_by = null, approved_at = null
     where id = p_script and prototype_id = p_prototype and organization_id = proto.organization_id
    returning id into script_id;
    if script_id is null then
      raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;
  perform app.audit(proto.organization_id, 'prototype.script_saved', 'prototype_script', script_id::text,
                    jsonb_build_object('prototype_id', p_prototype, 'placement', p_placement,
                                       'bytes', octet_length(p_content), 'origins', coalesce(p_origins, '{}')));
  return script_id;
end;
$$;

create or replace function public.set_prototype_script_enabled(p_script uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.prototype_scripts;
begin
  select * into s from public.prototype_scripts where id = p_script for update;
  if not found then
    raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if app.client_advanced_ok(s.prototype_id) then
    -- Cliente com editor avançado: o site é dele e o aceite dos riscos já foi registrado.
    update public.prototype_scripts set enabled = p_enabled,
           approved_by = case when p_enabled then auth.uid() else approved_by end,
           approved_at = case when p_enabled then now() else approved_at end
     where id = p_script;
    if p_enabled then
      perform app.notify(s.organization_id, 'script.client_enabled', 'Cliente ativou um script',
        format('O script "%s" foi ativado pelo cliente no site %s.', s.name, app.site_label(s.prototype_id)), 'prototypes/' || s.prototype_id || '/settings');
    end if;
  elsif p_enabled then
    perform app.require_role(s.organization_id, '{admin}');
    update public.prototype_scripts set enabled = true, approved_by = auth.uid(), approved_at = now() where id = p_script;
  else
    perform app.require_role(s.organization_id, '{admin,developer}');
    update public.prototype_scripts set enabled = false where id = p_script;
  end if;
  perform app.audit(s.organization_id, case when p_enabled then 'prototype.script_approved' else 'prototype.script_disabled' end,
                    'prototype_script', p_script::text, jsonb_build_object('prototype_id', s.prototype_id));
end;
$$;

create or replace function public.delete_prototype_script(p_script uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.prototype_scripts;
begin
  select * into s from public.prototype_scripts where id = p_script;
  if not found then
    raise exception 'script not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not app.client_advanced_ok(s.prototype_id) then
    perform app.require_role(s.organization_id, '{admin,developer}');
  end if;
  delete from public.prototype_scripts where id = p_script;
  perform app.audit(s.organization_id, 'prototype.script_deleted', 'prototype_script', p_script::text,
                    jsonb_build_object('prototype_id', s.prototype_id));
end;
$$;
