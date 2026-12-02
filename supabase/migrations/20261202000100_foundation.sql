-- =============================================================================
-- LeadStudio AI — Fundação: extensões, schema auxiliar `app`, utilitários.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Schema interno (não exposto pela API REST). Contém funções auxiliares de
-- autorização usadas pelas políticas RLS.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Papéis de uma organização (RBAC). Ordem não implica hierarquia.
create type public.org_role as enum ('admin', 'manager', 'developer', 'sales');

-- -----------------------------------------------------------------------------
-- Trigger genérico de updated_at
-- -----------------------------------------------------------------------------
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Impede alteração de colunas imutáveis (ex.: organization_id).
-- Uso: create trigger ... execute function app.prevent_column_change('organization_id', 'user_id')
-- -----------------------------------------------------------------------------
create or replace function app.prevent_column_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text;
  old_val text;
  new_val text;
begin
  foreach col in array tg_argv loop
    execute format('select ($1).%I::text, ($2).%I::text', col, col)
      into old_val, new_val
      using old, new;
    if old_val is distinct from new_val then
      raise exception 'column %.% is immutable', tg_table_name, col
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Metadados da requisição (best-effort). O servidor da aplicação envia os
-- cabeçalhos x-client-ip, x-client-user-agent e x-request-id ao PostgREST.
-- Valores são informativos para auditoria e nunca usados para autorização.
-- -----------------------------------------------------------------------------
create or replace function app.request_header(name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(
    (nullif(current_setting('request.headers', true), '')::json) ->> name,
    ''
  );
$$;

create or replace function app.request_ip()
returns inet
language plpgsql
stable
set search_path = ''
as $$
declare
  raw text := app.request_header('x-client-ip');
begin
  if raw is null then
    return null;
  end if;
  return raw::inet;
exception when others then
  return null;
end;
$$;

-- Nível de garantia de autenticação da sessão atual ('aal1' | 'aal2').
create or replace function app.current_aal()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1');
$$;

grant execute on all functions in schema app to authenticated, service_role;
