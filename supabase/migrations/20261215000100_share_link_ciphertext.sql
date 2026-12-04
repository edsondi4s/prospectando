-- =============================================================================
-- Links de compartilhamento recuperáveis
-- =============================================================================
-- O banco continua validando o link só pelo sha256 do token. Além disso, o
-- servidor do app guarda o token cifrado (AES-256-GCM, chave SHARE_LINK_KEY
-- que só o servidor tem, com o id do link como dado associado) para que a
-- organização possa copiar o link de novo. Sem a chave, o texto cifrado não
-- serve para nada; um vazamento do banco sozinho não expõe os links.
alter table public.prototype_share_links
  add column token_ciphertext text check (token_ciphertext is null or (token_ciphertext ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{100,200}$'));

-- Legível por quem já vê os links (RLS da tabela); escrita só pela RPC abaixo.
grant select (token_ciphertext) on public.prototype_share_links to authenticated;

-- Grava o token cifrado de um link recém-criado. Uma vez só, e só por quem
-- pode criar links na organização.
create or replace function public.set_share_link_ciphertext(p_link uuid, p_ciphertext text)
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
  if link.token_ciphertext is not null then
    raise exception 'ciphertext already set' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  if link.created_at < now() - interval '5 minutes' then
    raise exception 'link too old' using errcode = '22023', hint = 'invalid_metadata';
  end if;
  update public.prototype_share_links set token_ciphertext = p_ciphertext where id = link.id;
end;
$$;

revoke all on function public.set_share_link_ciphertext(uuid, text) from public, anon;
grant execute on function public.set_share_link_ciphertext(uuid, text) to authenticated;
