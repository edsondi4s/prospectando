-- O PostgREST só detecta relação 1:1 quando as colunas da FK possuem restrição
-- única idêntica. A FK de pipeline_cards → leads é composta (organization_id,
-- lead_id); sem esta restrição, `leads?select=card:pipeline_cards(...)` retorna
-- uma lista em vez de um objeto.
alter table public.pipeline_cards
  add constraint pipeline_cards_organization_id_lead_id_key unique (organization_id, lead_id);
