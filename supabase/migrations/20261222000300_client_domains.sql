-- =============================================================================
-- Domínio próprio pelo painel do cliente: o cliente do site adiciona, verifica
-- e remove o domínio do próprio site. A posse é provada pelo registro TXT
-- (o worker confere o DNS), igual ao fluxo da agência. A agência é avisada.
-- =============================================================================

drop policy prototype_domains_select on public.prototype_domains;
create policy prototype_domains_select on public.prototype_domains for select to authenticated
  using (app.can_access(organization_id) or app.is_site_client(prototype_id));

create or replace function public.client_add_domain(p_prototype uuid, p_hostname text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  proto public.prototypes;
  host text := lower(rtrim(btrim(coalesce(p_hostname, '')), '.'));
  row_id uuid;
begin
  perform app.require_user();
  if not app.is_site_client(p_prototype) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into proto from public.prototypes p where p.id = p_prototype and p.deleted_at is null;
  if not found then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not app.hostname_ok(host) then
    raise exception 'invalid hostname' using errcode = '22023', hint = 'invalid_hostname';
  end if;
  if (select count(*) from public.prototype_domains d where d.prototype_id = p_prototype) >= 5 then
    raise exception 'too many domains' using errcode = '54000', hint = 'domain_limit';
  end if;
  if exists (select 1 from public.prototype_domains d where d.hostname = host::extensions.citext) then
    raise exception 'domain taken' using errcode = '23505', hint = 'domain_taken';
  end if;
  insert into public.prototype_domains (organization_id, prototype_id, hostname, created_by)
  values (proto.organization_id, p_prototype, host, auth.uid())
  returning id into row_id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (proto.organization_id, auth.uid(), 'prototype.domain_added', 'prototype', p_prototype::text, jsonb_build_object('hostname', host, 'by', 'client'));
  perform app.notify(proto.organization_id, 'domain.client_added', 'Cliente adicionou um domínio',
    format('%s foi adicionado ao site %s. Falta configurar o DNS.', host, proto.name), 'prototypes/' || proto.id);
  return row_id;
end;
$$;

create or replace function public.client_remove_domain(p_domain uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dom public.prototype_domains;
begin
  perform app.require_user();
  select * into dom from public.prototype_domains d where d.id = p_domain;
  if not found or not app.is_site_client(dom.prototype_id) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  delete from public.prototype_domains where id = p_domain;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, metadata)
  values (dom.organization_id, auth.uid(), 'prototype.domain_removed', 'prototype', dom.prototype_id::text, jsonb_build_object('hostname', dom.hostname::text, 'by', 'client'));
  perform app.notify(dom.organization_id, 'domain.client_removed', 'Cliente removeu um domínio',
    format('%s não abre mais o site %s.', dom.hostname, app.site_label(dom.prototype_id)), 'prototypes/' || dom.prototype_id);
end;
$$;

create or replace function public.client_request_domain_check(p_domain uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dom public.prototype_domains;
begin
  perform app.require_user();
  select * into dom from public.prototype_domains d where d.id = p_domain;
  if not found or not app.is_site_client(dom.prototype_id) then
    raise exception 'not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  update public.prototype_domains set status = case when status = 'active' then 'active' else 'verifying' end where id = p_domain;
end;
$$;

revoke all on function public.client_add_domain(uuid, text) from public, anon;
revoke all on function public.client_remove_domain(uuid) from public, anon;
revoke all on function public.client_request_domain_check(uuid) from public, anon;
grant execute on function public.client_add_domain(uuid, text) to authenticated;
grant execute on function public.client_remove_domain(uuid) to authenticated;
grant execute on function public.client_request_domain_check(uuid) to authenticated;
