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

### Leads e prospecção
| Tabela | Colunas principais | Observações |
|---|---|---|
| `lead_sources` | organization_id, provider (`google_places`,`instagram`,`manual`,`import`), external_id, raw_payload jsonb, fetched_at, **expires_at** | `unique(organization_id, provider, external_id)`; `expires_at` atende restrições de cache (R-01). |
| `leads` | organization_id, name, normalized_name, category, niche, website_url, has_website, phone_e164, address, location geography(Point), rating, ratings_count, digital_presence jsonb, opportunity_score int, score_breakdown jsonb, score_version, status, owner_id, primary_source_id, do_not_contact bool, deleted_at | Índices: GIN trgm em `normalized_name`, GiST em `location`, btree `(organization_id, status)`, `(organization_id, opportunity_score desc)`, parcial `where has_website = false`. Deduplicação: `unique(organization_id, phone_e164) where phone_e164 is not null` + heurística nome/raio. |
| `lead_contacts` | organization_id, lead_id, kind (`phone`,`email`,`whatsapp`,`instagram`…), value, is_primary, consent_status, consent_at | Consentimento já modelado para automação futura (R-05). |
| `lead_tags` / `lead_tag_links` | tag (org-scoped, nome único por org, cor) / vínculo N:N | O requisito `lead_tags` vira par tag + vínculo para reaproveitar tags. |
| `lead_notes` | organization_id, lead_id, author_id, body (texto puro/markdown sanitizado) | |
| `lead_activities` | organization_id, lead_id, actor_id, type, payload jsonb | Linha do tempo: mudança de estágio, nota, geração, publicação… Append-only. |
| `prospecting_searches` | organization_id, query, niche, center geography, radius_m, filters jsonb, result_count, cost_units, created_by | Histórico de buscas e base para cache/controle de custo. |

### Pipeline (Kanban)
| Tabela | Colunas principais | Observações |
|---|---|---|
| `pipeline_stages` | organization_id, name, position, kind (`new`,`analysis`,`qualified`,`prototype_in_progress`,`prototype_done`,`proposal_ready`,`proposal_sent`,`negotiation`,`won`,`lost`), color | 10 estágios padrão criados ao criar a org. `kind` alimenta métricas mesmo se o usuário renomear. |
| `pipeline_cards` | organization_id, lead_id (único por org), stage_id, position (numeric para reordenação sem reescrita), assignee_id, due_at | Movimentação via RPC `move_card()` transacional que grava `lead_activities`. |
| `reminders` | organization_id, lead_id, user_id, remind_at, note, done_at | Disparo de `notifications` pelo worker. |

### Protótipos e websites
| Tabela | Colunas principais | Observações |
|---|---|---|
| `prototypes` | organization_id, lead_id, name, slug, status (`generating`,`draft`,`published`,`archived`), theme jsonb (validado), draft_revision, published_version_id, thumbnail_path, category, deleted_at | |
| `prototype_pages` | organization_id, prototype_id, path (único por protótipo), title, content jsonb (árvore de nós), position, revision | Granularidade por página para autosave e concorrência. |
| `prototype_versions` | organization_id, prototype_id, number, snapshot jsonb (SiteDocument completo), reason (`generation`,`manual`,`autosave`,`publish`,`restore`), created_by, schema_version | Imutável. Publicação aponta para uma versão. |
| `prototype_settings` | organization_id, prototype_id (1:1), layout jsonb, publishing jsonb (indexable, password?), analytics jsonb | |
| `seo_settings` | organization_id, prototype_id, page_id nullable (null = site), meta_title, meta_description, canonical, og jsonb, twitter jsonb, schema_org jsonb, robots (`index`/`noindex`), last_audit jsonb, audit_score | |
| `prototype_domains` | organization_id, prototype_id, hostname citext (**único global**), kind (`subdomain`,`custom`), verification_token_hash, dns_status, ssl_status, provider_ref, verified_at | |
| `prototype_assets` | organization_id, prototype_id, storage_path, mime, bytes, width, height, alt, source (`upload`,`stock`), license jsonb | Storage com caminho `org/{org_id}/prototypes/{id}/…` e policies por org. |
| `prototype_scripts` | organization_id, prototype_id, kind (`custom`), placement (`head`,`body_end`), content, allowed_origins text[], enabled, approved_by | Somente perfis Admin/Dev; auditado (ADR-010). |
| `prototype_integrations` | organization_id, prototype_id, provider (`ga4`,`gtm`,`meta_pixel`,`tiktok_pixel`,`hotjar`,`clarity`…), config jsonb validado por provider | IDs, nunca código. |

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
Funções SQL `SECURITY INVOKER` (respeitam RLS) por organização e período: totais de leads, sem website, qualificados, protótipos gerados/publicados, propostas, conversões (`stage.kind = 'won'`), taxa de conversão, série temporal por dia/semana, distribuição por nicho, funil por `kind`. Se o volume exigir, materialização incremental por org na Etapa 7.

## 5. Migrations e ambientes
- `supabase/migrations/<timestamp>_<descricao>.sql`, somente para frente; mudanças destrutivas em duas fases (expand → migrate → contract).
- Tipos TypeScript gerados (`supabase gen types`) e versionados em `packages/db`.
- CI: aplica migrations do zero + roda pgTAP a cada PR; deploy aplica em staging e, após aprovação, em produção.
- Backups: PITR do Supabase em produção + dump lógico diário para storage externo com teste de restauração mensal.
