-- =============================================================================
-- Cópias de mídia do Pixabay (bucket stock-media)
-- =============================================================================
-- A API do Pixabay não permite usar os links dela de forma permanente: a foto
-- ou o vídeo escolhido é baixado pelo servidor e guardado aqui, por
-- organização. Caminho: org/{org_id}/pixabay/{photo|poster|video}-{id}.{ext}.
-- Bucket público (os sites são públicos). Escrita: quem pode criar ou editar
-- sites da organização (busca no editor e modelo pronto, sob RLS) ou o
-- worker (service_role).
-- Sem update/delete pelo usuário: a cópia de um id é sempre o mesmo arquivo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stock-media', 'stock-media', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.stock_path_ok(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name ~ '^org/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/pixabay/((photo|poster)-[0-9]{1,12}\.(jpg|png|webp)|video-[0-9]{1,12}\.mp4)$';
$$;

create or replace function app.can_write_stock(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_name is null or not app.stock_path_ok(p_name) then
    return false;
  end if;
  return app.can_act(split_part(p_name, '/', 2)::uuid, '{admin,manager,developer,sales}');
end;
$$;

revoke all on function app.can_write_stock(text) from public, anon;
grant execute on function app.can_write_stock(text) to authenticated;

create policy stock_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stock-media' and app.can_write_stock(name));
