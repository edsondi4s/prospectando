# Etapa 3 — Módulos operacionais: arquitetura

Escopo: Leads, Kanban, Prospecção (Google Places) e Dashboard.

## 1. Decisões

| Tema | Alternativas | Escolha | Motivo |
|---|---|---|---|
| Geolocalização | PostGIS `geography`; lat/lng numéricos | **lat/lng `double precision`** + índice | O raio da busca é aplicado pelo Google; localmente só precisamos de deduplicação por proximidade (caixa ~150 m), que dispensa PostGIS. Migração para PostGIS fica simples se surgir busca espacial própria. |
| Cartão do Kanban | Coluna `stage_id` em `leads`; tabela `pipeline_cards` | **`pipeline_cards` 1:1 com lead** | Mantém o pipeline desacoplado do cadastro, permitindo múltiplos pipelines no futuro. Criado automaticamente por trigger. |
| Estágios | Livres por organização; fixos | **10 estágios com `kind` fixo**, renomeáveis | Métricas (funil, conversão) dependem de semântica estável. |
| Ordenação | Inteiros reindexados; posição fracionária | **`numeric` fracionário** calculado no servidor a partir de vizinhos | Mover não reescreve a coluna inteira. |
| Score de oportunidade | Trigger SQL; módulo TS | **Módulo TS versionado** (`packages/core/scoring`) executado no servidor | Mesmo cálculo serve à prévia da prospecção (antes da importação) e ao lead salvo. `score_version` persistido. |
| Importação | Fila BullMQ; ação síncrona | **Síncrona, em lote (≤ 60 por vez), via RPC transacional** | Volume por página é pequeno (20 resultados). Fila entra na Etapa 4 (IA). |
| Cache de buscas | Postgres; Redis | **Redis, TTL 1 h**, chave = hash da consulta | Reduz custo em paginação/refino sem armazenar conteúdo do Google por longo prazo (risco R-01). Sem Redis: sem cache (nunca simulado). |
| Mapa | MapLibre; Google Maps JS | **Google Maps JS** (ADR-011) | Exigência dos termos. Opcional: sem chave de navegador, a região é informada em texto. |
| Gráficos | Biblioteca; SVG próprio | **SVG próprio** | Poucos tipos de gráfico, zero dependência e controle total de acessibilidade/tema. |
| Lembretes | Notificação push/e-mail; lista na UI | **Lista na UI** (lead, dashboard) com destaque de vencidos | Disparo ativo requer worker (Etapa 4). |

## 2. Modelo de dados (migration `20261203…`)
`leads`, `lead_sources`, `lead_contacts`, `tags`, `lead_tags`, `lead_notes`, `lead_activities`, `pipeline_stages`, `pipeline_cards`, `reminders`, `prospecting_searches`, `usage_records`, mais `organizations.prospecting_monthly_limit`.

- Todas com `organization_id`, RLS forçada e FKs compostas `(organization_id, id)` — impossível referenciar registro de outra organização.
- Responsável (`owner_id`/`assignee_id`) referencia `organization_members(organization_id, user_id)`: só membros da própria organização; ao remover o membro, o campo vira `null`.
- `lead_activities` e `usage_records` são append-only.
- Triggers: normalização (nome, telefone), criação do cartão no estágio "Novo lead", registro de atividades (criação, mudança de estágio, responsável).
- RPCs: `move_pipeline_card`, `import_places_leads` (dedupe + inserção + fonte + atividade + uso), `dashboard_metrics`.

## 3. Permissões (matriz RBAC)
| Ação | Permissão | Papéis |
|---|---|---|
| Ler leads, kanban, dashboard | `leads.read` | todos |
| Criar/editar leads, notas, tags, mover cartões, lembretes | `leads.write` | admin, gestor, comercial |
| Excluir leads, atribuir responsável | `leads.delete` / `leads.assign` | admin, gestor |
| Prospectar (consome quota) | `prospecting.run` | admin, gestor, comercial |
| Renomear estágios, alterar quota | `org.manage` | admin |

## 4. Prospecção — fluxo
```
UI (nicho, palavra-chave, região/centro+raio, filtros)
 → Server Action searchPlaces: valida, autoriza, rate limit, verifica quota mensal
 → PlacesClient (Text Search New, FieldMask mínimo) com cache Redis
 → normaliza + calcula score + marca duplicados (place_id / telefone / nome+proximidade)
 → registra prospecting_searches + usage_records (custo estimado)
 → UI: tabela + mapa, filtros locais (sem website, avaliação, telefone), seleção em massa
 → Server Action importLeads → RPC import_places_leads (transacional)
```
Campos solicitados ao Google: `id, displayName, formattedAddress, location, websiteUri, nationalPhoneNumber, internationalPhoneNumber, rating, userRatingCount, primaryType, primaryTypeDisplayName, googleMapsUri, businessStatus`. `websiteUri`/telefones pertencem ao SKU *Enterprise* do Text Search — o custo estimado por requisição é configurável (`PLACES_COST_MICROS_PER_REQUEST`).

## 5. Configuração necessária
| Variável | Uso | Sem ela |
|---|---|---|
| `GOOGLE_PLACES_API_KEY` (servidor) | Text Search | Prospecção exibe "não configurado" |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` (pública, restrita por referrer) | Mapa | Região apenas por texto |
| `REDIS_URL` | Cache e rate limit | Sem cache (dev) / obrigatório (prod) |
