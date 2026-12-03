-- Correção: quando o snapshot da versão não tem `business` (objeto), o SELECT INTO
-- sem linhas zerava `language` e violava o NOT NULL. Agora só copia o que existe.
create or replace function app.prototype_fill_from_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  snap jsonb;
begin
  if new.current_version_id is not null and new.current_version_id is distinct from old.current_version_id
     and new.business = '{}'::jsonb then
    select v.snapshot into snap
      from public.prototype_versions v
     where v.id = new.current_version_id and v.organization_id = new.organization_id;
    if snap is not null then
      if jsonb_typeof(snap->'business') = 'object' then
        new.business := snap->'business';
      end if;
      if snap->>'language' in ('pt-BR', 'en-US', 'es-ES') then
        new.language := snap->>'language';
      end if;
    end if;
  end if;
  return new;
end;
$$;
