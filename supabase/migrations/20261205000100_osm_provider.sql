-- =============================================================================
-- Prospecção via OpenStreetMap (1/2): novo provedor.
-- Arquivo separado porque um valor novo de enum não pode ser usado na mesma
-- transação em que foi criado.
-- =============================================================================
alter type public.lead_source add value if not exists 'openstreetmap';
