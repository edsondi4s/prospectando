# Modelo de Dados — LeadStudio AI

> Proposta da Etapa 1. As migrations SQL serão escritas na Etapa 2 a partir deste documento.

## 1. Convenções
- PK `id uuid default gen_random_uuid()`; `created_at`/`updated_at timestamptz` (trigger de `updated_at`).
- Toda tabela de domínio possui `organization_id uuid not null references organizations(id) on delete cascade` e **RLS habilitada + forçada** (`FORCE ROW LEVEL SECURITY`).
- Enums Postgres para estados estáveis; tabelas de referência para listas editáveis pelo usuário (ex.: estágios).
- Exclusão lógica (`deleted_at`) apenas onde há necessidade de recuperação (leads, protótipos); demais exclusões são físicas e auditadas.
- Chaves estrangeiras compostas `(organization_id, id)` nas relações entre entidades de domínio, impedindo por constraint que um registro aponte para outro de **outra organização** (defesa contra IDOR mesmo com service role).
- Extensões: `pgcrypto`, `pg_trgm` (busca), `postgis` (geografia), `citext` (e-mails/domínios), Supabase Vault (segredos).

## 2. Entidades

### Identidade e organização
| Tabela | Colunas principais | Observações |
|---|---|---|
| `organizations` | name, slug (único), settings jsonb (require_mfa, retenção, quotas), plan | |
| `profiles` | id = `auth.users.id`, full_name, avatar_path, locale | 1:1 com usuário; sem `organization_id` (usuário pode estar em várias orgs). |
| `organization_members` | organization_id, user_id, role `org_role` (`admin`,`manager`,`developer`,`sales`), status | `unique(organization_id, user_id)`; invariante: ≥1 admin por org (trigger). |
| `organization_invitations` | organization_id, email citext, role, token_hash, expires_at, accepted_at | Token armazenado apenas como hash. |

### Leads e prospecção (implementado — migrations `20261203000100`, `20261203000200`)
| Tabela | Colunas principais | Observações |
|---|---|---|
| `leads` | organization_id, name, normalized_name (trigger), category, niche, website_url (somente http/https), has_website (gerada), phone_e164 + phone_display, email, address, city, state, latitude/longitude (`double precision`), rating, ratings_count, google_maps_url, source, opportunity_score (0–100), score_breakdown, score_version, owner_id, do_not_contact, deleted_at (lixeira) | Índices: trigram em `normalized_name`, `(org, opportunity_score desc)`, `(org, created_at desc)`, `(org, phone_e164)`, `(org, latitude, longitude)`. `owner_id` → FK composta para `organization_members` (só membros da própria org; `set null` ao remover). Atribuir/excluir: somente admin/gestor (trigger). |
| `lead_sources` | lead_id, provider, external_id (place_id), raw_payload (≤16 KB, mínimo), fetched_at, **expires_at** (30 dias) | `unique(organization_id, provider, external_id)` — importação idempotente. TTL atende R-01. |
| `lead_contacts` | lead_id, kind, value, label, is_primary, consent_status, consent_at | Consentimento modelado para automação futura (R-05). UI nas próximas etapas. |
| `tags` / `lead_tags` | tag por org (nome citext único, cor) / vínculo N:N | Tags criadas sob demanda ao vincular. |
| `lead_notes` | lead_id, author_id (= `auth.uid()`), body (texto puro, ≤5000) | Autor edita/exclui; gestor exclui. |
| `lead_activities` | lead_id, actor_id, type, payload | Append-only. Gerado por triggers: criação, atualização, responsável, exclusão/restauração, nota, mudança de estágio. |
| `reminders` | lead_id, user_id (membro), remind_at, note, done_at | Comercial cria apenas para si; gestor para qualquer membro. Exibidos na UI (disparo ativo: Etapa 4). |
| `prospecting_searches` | user_id, provider, params (sem resultados), status, results_count, imported_count, error_code | **Resultados do Google não são armazenados nem cacheados** (termos do Places); apenas o histórico da requisição. |
| `usage_records` | kind (`osm.search`; antes `places.text_search`), units, cost_micros, reference_id | Append-only. Base da quota mensal e do custo estimado. |
| `organizations.prospecting_monthly_limit` | inteiro (padrão 300) | Definido pelo operador da plataforma (chaves da plataforma); não editável pela organização. |

RPCs: `begin_prospecting_search` (papel + quota com lock por org + registro de uso), `complete_prospecting_search` (somente o autor, `pending` → `completed/failed`), `check_lead_duplicates`, `import_places_leads` (≤60 itens, transacional, dedupe por place_id → telefone → nome normalizado a ~150 m, auditoria `leads.imported`), `prospecting_quota`.

### Pipeline (Kanban)
| Tabela | Colunas principais | Observações |
|---|---|---|
| `pipeline_stages` | organization_id, kind (11 fixos, incl. `site_published`), name (renomeável por admin), position, color | Criados por trigger ao criar a organização (e semeados para orgs existentes). |
| `pipeline_cards` | lead_id (único), stage_id, position `numeric`, entered_stage_at | Criado por trigger com o lead. Escrita **somente** via RPC `move_pipeline_card(card, stage, before, after)`: posição fracionária calculada a partir dos vizinhos validados no mesmo estágio; registra `stage_changed`. |
| | | **Movimento automático** (triggers em `generation_jobs`, `prototypes`, `prototype_share_links` → `app.auto_move_lead`): só avança pela ordem fixa de `app.stage_rank`, com reversões restritas (despublicar, falha da geração, exclusão do último protótipo); registra `stage_changed` com `auto: true` e `reason`. |

### Protótipos e websites
| Tabela | Colunas principais | Observações |
|---|---|---|
| `prototypes` | organization_id, lead_id, name, slug, status (`generating`,`draft`,`published`,`archived`), theme jsonb (validado), business jsonb, language, settings jsonb (SEO do site e velocidade), draft_revision, published_version_id, thumbnail_path, category, deleted_at | Editor salva via `save_prototype_draft(proto, revisão, documento, settings)`: revisão desatualizada → `revision_conflict` (409 no app). Versão manual: `create_prototype_version`. |
| `prototype_pages` | organization_id, prototype_id, path (único por protótipo), title, content jsonb (árvore de nós), position, revision | Granularidade por página para autosave e concorrência. |
| `prototype_versions` | organization_id, prototype_id, number, snapshot jsonb (SiteDocument completo), reason (`generation`,`manual`,`autosave`,`publish`,`restore`), created_by, schema_version | Imutável. Publicação aponta para uma versão. |
| `prototype_settings` | organization_id, prototype_id (1:1), layout jsonb, publishing jsonb (indexable, password?), analytics jsonb | |
| `seo_settings` | organization_id, prototype_id, page_id nullable (null = site), meta_title, meta_description, canonical, og jsonb, twitter jsonb, schema_org jsonb, robots (`index`/`noindex`), last_audit jsonb, audit_score | |
| `prototype_domains` | organization_id, prototype_id, hostname citext (**único global**), kind (`subdomain`,`custom`), verification_token_hash, dns_status, ssl_status, provider_ref, verified_at | |
| `prototype_assets` | organization_id, prototype_id, storage_path, mime, bytes, width, height | Bucket público `site-assets`, caminho `org/{org_id}/prototypes/{id}/{uuid}.{webp,jpg,png}`, até 5 MB; escrita só por Admin/Gerente/Dev da org (policy em `storage.objects`). Registro via `register_prototype_asset` (tipo e tamanho lidos do objeto). Fotos do banco licenciado ficam no documento, não aqui. |
| `prototype_scripts` | organization_id, prototype_id, name, placement (`head`,`body_end`), content (≤ 20 mil), allowed_origins text[] (https, ≤ 10), enabled, approved_by, approved_at | Leitura e escrita só Admin/Dev; nasce desativado; só Admin ativa; qualquer alteração desativa de novo; tudo auditado (ADR-010). Executado apenas no site publicado. |
| `prototype_integrations` | organization_id, prototype_id, provider (`ga4`,`gtm`,`google_ads`,`meta_pixel`,`tiktok_pixel`,`clarity`,`hotjar`), config `{id}` validado por provedor, enabled | IDs, nunca código: o snippet oficial é gerado pela plataforma na publicação. |

> `prototype_assets`, `prototype_scripts` e `prototype_integrations` foram implementados em `20261211000100` (editor); `get_shared_prototype` devolve também `settings.performance` desde `20261212000100`. `prototype_settings` e `seo_settings` foram substituídos por `prototypes.settings` e `prototype_pages.seo`.
>
> Implementados na migration `20261204000100`: `prototypes`, `prototype_pages`, `prototype_versions`, `generation_jobs`, `ai_generations` (detalhes em [stages/ETAPA-4.md](stages/ETAPA-4.md)). As demais tabelas desta seção chegam nas Etapas 5–6.

### IA e jobs
| Tabela | Colunas principais | Observações |
|---|---|---|
| `generation_jobs` | organization_id, lead_id, prototype_id, kind, status (`queued`,`running`,`succeeded`,`failed`,`canceled`), current_step, steps jsonb (checkpoint), attempts, error, idempotency_key, requested_by, started_at, finished_at | Fonte da verdade do processamento (ADR-004). |
| `ai_generations` | organization_id, job_id, step, provider, model, prompt_id, prompt_version, prompt_hash, input_tokens, output_tokens, cost_micros, latency_ms, output jsonb, validation_errors jsonb | Observabilidade e auditoria da IA. |
| `usage_records` | organization_id, metric (`llm_tokens`,`places_requests`,`generations`,`storage_bytes`…), quantity, cost_micros, period, ref_table, ref_id | Base para quotas e futura cobrança. |

### Comercial (futuro) e transversais
| Tabela | Colunas principais | Observações |
|---|---|---|
| `proposals` | organization_id, lead_id, prototype_id, status (`draft`,`ready`,`sent`,`accepted`,`rejected`), amount_cents, currency, content jsonb | Envio automático **desativado**; registro manual permitido para métricas de conversão. |
| `outbound_messages` | organization_id, lead_id, channel, direction, status, provider_message_id, body, sent_at | Criada já, sem produtor na v1. |
| `notifications` | organization_id, user_id, type, payload, read_at | Realtime para o usuário destinatário. |
| `audit_logs` | organization_id, actor_id, action, entity, entity_id, diff jsonb, ip inet, user_agent, request_id | Append-only: sem policies de UPDATE/DELETE; inserção via função `SECURITY DEFINER`. |
| `org_integrations` | organization_id, provider, status, secret_id (ref Vault), config jsonb | Para chaves próprias da org (BYOK) quando habilitado. Segredo nunca retorna ao cliente. |

## 3. RLS — padrão

```sql
-- Funções auxiliares (STABLE, SECURITY DEFINER, search_path fixo)
create function app.is_member(org uuid) returns boolean ...
  -- exists(select 1 from organization_members where organization_id = org and user_id = auth.uid() and status = 'active')
create function app.has_role(org uuid, roles org_role[]) returns boolean ...
create function app.mfa_ok(org uuid) returns boolean ...
  -- se organizations.settings->>'require_mfa' = true, exige (auth.jwt()->>'aal') = 'aal2'

-- Padrão por tabela de domínio
alter table leads enable row level security;
alter table leads force row level security;
create policy leads_select on leads for select using (app.is_member(organization_id) and app.mfa_ok(organization_id));
create policy leads_insert on leads for insert with check (app.has_role(organization_id, '{admin,manager,sales}'));
create policy leads_update on leads for update using (...) with check (...);  -- with check impede trocar organization_id
create policy leads_delete on leads for delete using (app.has_role(organization_id, '{admin,manager}'));
```

- Policies por operação, nunca `for all`.
- `organization_id` imutável (trigger) após inserção.
- Leitura pública de sites: **não há policy anônima** nas tabelas; `apps/sites` lê snapshots publicados por uma função `SECURITY DEFINER` `public_site_by_host(host)` que retorna somente o snapshot publicado e configurações públicas.
- Testes pgTAP para cada tabela: membro da org A não lê/escreve dados da org B; cada papel só executa o permitido pela matriz em `SECURITY.md`.

## 4. Métricas do dashboard
`dashboard_metrics(org, days)` — `SECURITY INVOKER` (a RLS se aplica), período de 7 a 365 dias: totais (leads ativos, novos no período, sem website, score médio, convertidos/perdidos), contagem por estágio (funil por `kind`), top 8 nichos, série diária de criação, origem. Métricas de protótipos/propostas entram com as Etapas 4–6. Se o volume exigir, materialização incremental por org na Etapa 7.

## 5. Migrations e ambientes
- `supabase/migrations/<timestamp>_<descricao>.sql`, somente para frente; mudanças destrutivas em duas fases (expand → migrate → contract).
- Tipos TypeScript gerados (`supabase gen types`) e versionados em `packages/db`.
- CI: aplica migrations do zero + roda pgTAP a cada PR; deploy aplica em staging e, após aprovação, em produção.
- Backups: PITR do Supabase em produção + dump lógico diário para storage externo com teste de restauração mensal.
