# Etapa 3 — Módulos operacionais: arquitetura

Escopo: Leads, Kanban, Prospecção (Google Places) e Dashboard.

> **Revisão (2026-12-02):** a prospecção passou a usar **OpenStreetMap** (Overpass + Nominatim), sem chave e sem custo, e a pontuação foi para a v2. As seções abaixo sobre o Google Places são históricas; ver `docs/adr/011-prospeccao-openstreetmap.md`.

## 1. Decisões

| Tema | Alternativas | Escolha | Motivo |
|---|---|---|---|
| Geolocalização | PostGIS `geography`; lat/lng numéricos | **lat/lng `double precision`** + índice | O raio da busca é aplicado pelo Google; localmente só precisamos de deduplicação por proximidade (caixa ~150 m), que dispensa PostGIS. Migração para PostGIS fica simples se surgir busca espacial própria. |
| Cartão do Kanban | Coluna `stage_id` em `leads`; tabela `pipeline_cards` | **`pipeline_cards` 1:1 com lead** | Mantém o pipeline desacoplado do cadastro, permitindo múltiplos pipelines no futuro. Criado automaticamente por trigger. |
| Estágios | Livres por organização; fixos | **10 estágios com `kind` fixo**, renomeáveis | Métricas (funil, conversão) dependem de semântica estável. |
| Ordenação | Inteiros reindexados; posição fracionária | **`numeric` fracionário** calculado no servidor a partir de vizinhos | Mover não reescreve a coluna inteira. |
| Score de oportunidade | Trigger SQL; módulo TS | **Módulo TS versionado** (`packages/core/scoring`) executado no servidor | Mesmo cálculo serve à prévia da prospecção (antes da importação) e ao lead salvo. `score_version` persistido. |
| Importação | Fila BullMQ; ação síncrona | **Síncrona, em lote (≤ 60 por vez), via RPC transacional** | Volume por página é pequeno (20 resultados). Fila entra na Etapa 4 (IA). |
| Cache de buscas | Postgres; Redis; nenhum | **Nenhum** (revisado na implementação) | Os termos do Places só permitem armazenar `place_id` (e coordenadas por até 30 dias); cachear nome/telefone/website contraria a regra. Paginação usa o `nextPageToken` do próprio Google; os resultados vivem só na sessão do navegador. O controle de custo fica com a quota mensal. |
| Mapa | Leaflet/OSM; Google Maps JS | **Leaflet + OpenStreetMap** (ADR-011, revisado) | Sem chave. Só seleciona centro/raio; resultados do Places ficam apenas na lista (termos do Google). CSP libera `img-src https://tile.openstreetmap.org` apenas em `/o/*/prospecting`. |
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
| Renomear estágios | `org.manage` | admin |
| Alterar quota mensal | — | operador da plataforma (service role) |

## 4. Prospecção — fluxo
```
UI (nicho, palavra-chave, região/centro+raio, filtros)
 → Server Action searchPlaces: valida, autoriza, rate limit, verifica quota mensal
 → RPC begin_prospecting_search (papel + quota com lock + uso registrado)
 → PlacesClient (Text Search New, FieldMask mínimo, timeout, resposta validada)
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
| `PLACES_COST_MICROS_PER_REQUEST` | Custo estimado por requisição | Padrão 35000 (US$ 0,035) |
| `REDIS_URL` | Rate limit (inclui limite de buscas por usuário) | Memória (dev) / obrigatório (prod) |

## 6. Entrega (implementado)

**Banco** — migrations `20261203000100_leads_pipeline.sql` e `20261203000200_prospecting_dashboard.sql`; 37 testes pgTAP novos em `03_leads_pipeline_prospecting.test.sql` (86 no total).

**Pacotes** — `packages/core`: `contact` (E.164, URLs, perfis sociais), `scoring` (v1, 0–100: sem site 45 / só rede social 35, telefone 15, avaliação até 20, volume de avaliações até 20; empresa fechada = 0), `places` (cliente Text Search New com validação campo a campo). 13 testes.

**App web**
| Rota | Conteúdo |
|---|---|
| `/o/[slug]` | Dashboard: indicadores, criação diária (colunas SVG com tooltip e tabela), funil por estágio, nichos, origens, meus lembretes; períodos 7/30/90 dias |
| `/o/[slug]/leads` | Lista com busca por nome (sem acento), filtros (estágio, responsável, website, score), ordenação e paginação na URL; cadastro manual |
| `/o/[slug]/leads/[id]` | Edição, estágio, responsável, contato, score detalhado, tags, notas, lembretes, histórico, lixeira/restauração |
| `/o/[slug]/pipeline` | Kanban (dnd-kit): mouse, toque e teclado com anúncios em português; menu "Mover para" como alternativa; reversão em caso de erro |
| `/o/[slug]/prospecting` | Busca (nicho, região, avaliação mínima; centro + raio no mapa), filtros locais, seleção em massa, importação, marcação de duplicados, histórico de buscas, estado "não configurado" |
| `/o/[slug]/settings` | Renomear estágios (admin) |

Server Actions validam com Zod, autorizam papel + MFA, aplicam rate limit e reaplicam a regra no banco (RLS/RPC). Na importação o score e as URLs são recalculados no servidor.

**Limitações conhecidas**
- Lembretes não notificam ativamente (worker na Etapa 4).
- `lead_contacts` (múltiplos contatos com consentimento) tem modelo e RLS, mas ainda não tem UI.
- A prospecção real só pode ser verificada com uma chave do Google; os testes cobrem o cliente com respostas HTTP simuladas **apenas em testes** e o fluxo sem chave.
