# Architecture Decision Records

Formato: contexto → alternativas → decisão → consequências. Status: `proposto` até validação.

| ADR | Título | Status |
|---|---|---|
| 001 | Monorepo pnpm + Turborepo | proposto (resumo em ARCHITECTURE §4) |
| 002 | Multi-tenancy por `organization_id` + RLS | proposto (detalhe em DATABASE §3) |
| 003 | Client do usuário por padrão; service role restrito | proposto (resumo em ARCHITECTURE §4) |
| [004](./004-filas.md) | BullMQ com Postgres como fonte da verdade | proposto |
| [005](./005-site-document.md) | Websites como `SiteDocument` JSON tipado | proposto |
| [006](./006-editor.md) | Editor visual próprio sobre dnd-kit | **requer validação** |
| 007 | Sites publicados em app e domínio isolados | proposto (ARCHITECTURE §6.4) |
| [008](./008-hospedagem-dominios.md) | Hospedagem e domínios customizados | **requer validação** |
| [009](./009-ia.md) | Camada de IA independente de provedor | proposto |
| 010 | Scripts de terceiros tipados + custom restrito | proposto (SECURITY §4) |
| [011](./011-prospeccao-openstreetmap.md) | Prospecção e mapa com OpenStreetMap (sem chave) | aceito (2026-12-02) |
| 012 | Fontes auto-hospedadas em catálogo curado | proposto |
| [013](./013-publicacao-metricas.md) | Publicação por host no mesmo app e métricas próprias | aceito (2026-12-06) |
| [014](./014-referencia-visual.md) | Referência visual: estilo de outro site traduzido em tokens | aceito (2026-12-07) |
| [015](./015-cobranca-stripe-connect.md) | Assinaturas dos sites com Stripe Connect | aceito (2026-12-08) |
