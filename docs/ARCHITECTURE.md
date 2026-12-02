# LeadStudio AI — Análise Técnica e Arquitetura (Etapa 1)

> Status: **proposta para validação**. Nenhum código de produto foi escrito ainda.
> Data: 2026-12-02 · Branch: `claude/inspiring-wozniak-jemvwh`

## 1. Inspeção do projeto existente

| Item | Resultado |
|---|---|
| Repositório | `edsondi4s/prospectando` — **vazio** (nenhum commit, nenhum arquivo). |
| Código legado / dependências | Nenhum. Projeto greenfield: não há restrições de compatibilidade. |
| Ambiente de desenvolvimento disponível | Node 22, pnpm 10, PostgreSQL 16, Redis 7, Chromium + Playwright. **Docker indisponível** neste container (impacta `supabase start` local — ver §9, risco R-08). |
| Versões atuais de referência (npm) | next 16.4, react 19.3, @supabase/supabase-js 2.120, @supabase/ssr 0.12, bullmq 6.7, tailwindcss 4.3, zod 4.6, vitest 5.1, @playwright/test 1.65, @dnd-kit/core 6.3. |

Conclusão: a arquitetura pode ser definida sem dívidas herdadas. A fundação (Etapa 2) começa do zero.

## 2. Visão de alto nível

```
                         ┌──────────────────────────── Supabase (por ambiente) ─────────────────────────────┐
                         │  Postgres (RLS, PostGIS, pg_trgm)   Auth (MFA/TOTP)   Storage (assets)   Vault   │
                         └───────▲───────────────────▲───────────────────────▲───────────────────▲─────────┘
                                 │ JWT do usuário    │ service role          │ leitura pública   │
                                 │ (RLS aplicada)    │ (escopo explícito)    │ (snapshot publicado)
┌─────────────────────┐   ┌──────┴──────────┐   ┌────┴──────────────┐   ┌────┴──────────────────┐
│ Navegador (admin)   │──▶│ apps/web        │   │ apps/worker       │   │ apps/sites            │◀── visitantes
│ app.leadstudio.ai   │   │ Next.js (App    │──▶│ Node + BullMQ     │   │ Next.js renderer      │    *.leadstudio.site
│ noindex             │   │ Router), Server │   │ geração IA, Places│   │ ISR + revalidação     │    domínios custom
└─────────────────────┘   │ Actions + Route │   │ DNS, thumbnails,  │   │ sem sessão/cookies    │
                          │ Handlers        │   │ auditoria SEO     │   │ do admin              │
                          └──────┬──────────┘   └────▲──────┬───────┘   └───────────────────────┘
                                 │ enqueue           │      │ chamadas externas
                                 ▼                   │      ▼
                              ┌──────────────────────┴┐   Google Places · Provedor LLM · DNS · Provedor de domínios/SSL
                              │ Redis (BullMQ + rate  │
                              │ limit + cache)        │
                              └───────────────────────┘
```

Três aplicações implantáveis independentemente, compartilhando pacotes tipados:

| App | Responsabilidade | Runtime |
|---|---|---|
| `apps/web` | Painel administrativo, autenticação, APIs internas, editor. Privado e **não indexável**. Landing pública do produto em rotas separadas (indexáveis). | Next.js (Node runtime nas rotas sensíveis) |
| `apps/sites` | Renderização dos websites publicados e preview privado assinado. **Domínio registrável separado** (ex.: `leadstudio.site`) para isolamento de cookies/origem. Só lê snapshots publicados. | Next.js (ISR / on-demand revalidation) |
| `apps/worker` | Processamento assíncrono: pipeline de IA, prospecção, verificação DNS, emissão de domínio, thumbnails (Playwright), auditoria SEO, reconciliação de jobs. | Node 22 long-running |

## 3. Estrutura do monorepo (pnpm workspaces + Turborepo)

```
apps/
  web/            # admin + landing
  sites/          # renderer público
  worker/         # BullMQ workers
packages/
  config/         # tsconfig, eslint, prettier, tailwind preset compartilhados
  ui/             # design system (tokens, componentes shadcn/ui customizados)
  site-schema/    # Zod: SiteDocument, Node, Theme, SEO — o contrato central
  renderer/       # componentes React que renderizam SiteDocument (sem dependência do admin)
  editor-core/    # estado do editor, comandos, histórico (undo/redo), sem UI
  db/             # tipos gerados do Postgres, clients Supabase (user/service), repositórios
  queue/          # definições de filas, payloads Zod, produtores
  ai/             # abstração de provedor LLM, registry de prompts versionados, contabilização de tokens
  integrations/   # Google Places, DNS, provedor de domínios, (Instagram), adaptadores com interface
  security/       # RBAC, rate limit, SSRF guard, sanitização, CSP builder
  observability/  # logger (pino), Sentry, correlação de request/job id
supabase/
  migrations/     # SQL versionado (fonte da verdade do schema)
  seed.sql        # apenas dados de referência (estágios padrão, nichos) — nunca leads fictícios
  tests/          # testes pgTAP de RLS e isolamento multi-tenant
docs/
```

Regra de dependência: `apps/* → packages/*`; `renderer` e `site-schema` **não** importam nada do admin (garante renderizador independente e reutilizado por editor, preview, sites publicados e worker de thumbnails).

## 4. Decisões arquiteturais principais

Cada decisão está detalhada em `docs/adr/`. Resumo:

| # | Decisão | Alternativas consideradas | Escolha |
|---|---|---|---|
| ADR-001 | Monorepo | Repos separados; Nx | **pnpm + Turborepo** — simples, cache de build, compartilha tipos sem publicar pacotes. |
| ADR-002 | Isolamento multi-tenant | Schema por tenant; DB por tenant; coluna `organization_id` + RLS | **`organization_id` + RLS** em todas as tabelas de domínio, com funções `SECURITY DEFINER` de membership. Escala para milhares de orgs sem custo operacional por tenant. |
| ADR-003 | Acesso a dados no servidor | Sempre service role + filtros manuais; sempre JWT do usuário | **JWT do usuário por padrão** (RLS é a última barreira mesmo se o código errar). Service role apenas no worker e em operações administrativas explícitas, sempre com `organization_id` vindo do job validado no banco. |
| ADR-004 | Filas | Supabase pg_cron/pgmq; Inngest; BullMQ | **BullMQ + Redis** (requisito), com **Postgres como fonte da verdade** do estado (`generation_jobs`) e reconciliador que re-enfileira jobs órfãos. Redis perdido ≠ job perdido. |
| ADR-005 | Representação dos websites | HTML gerado; código React gerado pela IA; JSON tipado | **JSON tipado (`SiteDocument`) validado por Zod**. A IA nunca produz código executável; produz dados dentro de um catálogo fechado de componentes. |
| ADR-006 | Editor visual | GrapesJS; Craft.js; Puck; próprio | **Próprio, sobre `@dnd-kit` + `editor-core`** (recomendado) — ver ADR para trade-off com Puck. **Requer validação.** |
| ADR-007 | Isolamento dos sites publicados | Mesmo app/domínio do admin; app separado | **App e domínio registrável separados**, sem cookies de sessão; leitura apenas de snapshots publicados. |
| ADR-008 | Hospedagem e domínios custom | Vercel; Cloudflare for SaaS; Caddy on-demand TLS self-hosted | **Vercel (web + sites) + Vercel Domains API** atrás de interface `DomainProvider`; worker + Redis em Railway/Fly. **Requer validação.** |
| ADR-009 | IA | SDK de um provedor acoplado; gateway | **Interface `LLMProvider`** com saída estruturada (JSON Schema derivado de Zod), adaptador inicial Anthropic, prompts versionados em código com hash persistido, orçamento por organização. |
| ADR-010 | Scripts de terceiros | HTML livre; somente integrações tipadas | **Integrações tipadas por ID** (GA4, GTM, Meta Pixel, TikTok, etc.) + scripts custom restritos (perfil Admin/Dev, auditados, nunca executados no admin/editor, CSP por site). |
| ADR-011 | Mapas | Leaflet/OSM; Google Maps JS | **Leaflet + OpenStreetMap, sem chave, apenas para escolher centro/raio.** Os termos da Google Maps Platform proíbem exibir dados do Places em mapas de terceiros, então os resultados aparecem só na lista (sem pins). Revisado em 2026-12-02; a versão anterior usava Google Maps JS com chave de navegador. |
| ADR-012 | Fontes dos sites | Google Fonts CDN; self-host | **Catálogo curado auto-hospedado** (performance + LGPD). |

## 5. Módulos e responsabilidades

| Módulo | Camada de domínio (packages) | Superfícies (apps) | Dependências externas |
|---|---|---|---|
| Autenticação/Organização | `db`, `security` | `web` (login, cadastro, MFA, sessões, membros, convites) | Supabase Auth, SMTP transacional |
| Dashboard | `db` (funções SQL agregadas `SECURITY INVOKER`) | `web` | — |
| Leads | `db`, `security` | `web` | — |
| Kanban | `db` (movimentação via RPC transacional com histórico) | `web` | — |
| Prospecção | `integrations/places`, `queue`, scoring | `web` (busca, mapa), `worker` (importação em massa, enriquecimento) | Google Places API (New), tiles OpenStreetMap |
| Geração IA | `ai`, `site-schema`, `queue` | `worker` (pipeline), `web` (status em tempo real via Supabase Realtime) | Provedor LLM |
| Protótipos | `db`, `site-schema` | `web` | Storage |
| Editor | `editor-core`, `renderer`, `site-schema` | `web` | — |
| Publicação/Domínios | `integrations/domains`, `integrations/dns` | `worker`, `sites` | Provedor de domínios/SSL |
| SEO | regras em `site-schema` + auditor no `worker` | `web` (painel), `sites` (sitemap, robots, JSON-LD) | — |
| Automação comercial (futuro) | interfaces `OutboundChannel`, tabelas `proposals`, `messages` | **desativado** por feature flag | WhatsApp Business Platform, e-mail |

## 6. Fluxos críticos

### 6.1 Requisição autenticada no admin
1. Middleware atualiza sessão Supabase (`@supabase/ssr`), aplica headers de segurança e `X-Robots-Tag: noindex`.
2. Organização ativa vem de cookie **apenas como preferência**; toda Server Action/Route Handler chama `requireOrgContext(permission)` que valida membership + papel + AAL (MFA) **no banco**.
3. Input validado com Zod no servidor; consulta com client do usuário (RLS aplicada).
4. Mutação sensível grava `audit_logs` na mesma transação (via RPC/trigger).

### 6.2 Geração de website (assíncrona, retomável)
```
web: POST generate(leadId) → valida permissão + quota → INSERT generation_jobs(status=queued) → enqueue(jobId)
worker: carrega job do Postgres (fonte da verdade) → para cada etapa não concluída:
  1 analisar lead → 2 segmento → 3 posicionamento → 4 plano do site → 5 estrutura de páginas
  → 6 copywriting → 7 identidade visual → 8 composição de componentes → 9 validação Zod + regras SEO
  → 10 persistir protótipo + versão inicial + thumbnail
  cada etapa: grava ai_generations (prompt_version, tokens, custo, latência, saída validada) e checkpoint
falha: retry exponencial por etapa; esgotado → status=failed com erro; "retomar" reinicia da última etapa concluída
```
Saídas inválidas da IA são re-solicitadas com o erro de validação (máx. N tentativas) — nunca persistidas sem passar pelo schema.

### 6.3 Autosave e concorrência no editor
- Cada página em edição possui `revision` (inteiro). O cliente envia o documento com `expectedRevision`.
- Servidor: `UPDATE ... WHERE id = $1 AND revision = $2` → sucesso incrementa revisão; 0 linhas → **409 Conflict** com a versão atual; UI oferece recarregar ou sobrescrever (registrando ambas como versões).
- Rascunho local em IndexedDB para recuperação após queda de rede/aba.
- Snapshots em `prototype_versions`: ao gerar, ao salvar manualmente, ao publicar, e a cada X minutos de edição contínua.
- Presença (quem está editando) via Supabase Realtime como *soft lock*. Edição colaborativa simultânea (CRDT) **fora do escopo da v1**.

### 6.4 Publicação
1. Usuário publica → cria `prototype_versions` imutável e aponta `prototypes.published_version_id`.
2. Worker dispara revalidação on-demand no `apps/sites` (token secreto) para o host do site.
3. `apps/sites` resolve host → `prototype_domains` (verificado) → snapshot publicado → renderiza com `renderer`.
4. Despublicar: remove o ponteiro + revalida → 404/410 imediato.
5. Domínio custom: registro no provedor → instruções DNS (CNAME + TXT de verificação) → worker verifica periodicamente → SSL emitido pelo provedor → status `active`.

## 7. Estratégia de renderização e performance
- Admin: Server Components por padrão; componentes cliente apenas onde há interação (editor, kanban, mapa). Code splitting do editor e do mapa (`next/dynamic`).
- Sites publicados: HTML estático via ISR, CSS gerado a partir dos tokens do tema (sem runtime de CSS-in-JS), JS mínimo (ilhas apenas para formulário/galeria/animações), imagens via loader com transformação + `width/height` explícitos (CLS), `fetchpriority=high` na imagem LCP, fontes `woff2` auto-hospedadas com `font-display: swap` e preload.
- Metas Lighthouse (≥90/95/95/95) aplicadas como gate de CI via Lighthouse CI sobre sites de referência gerados.

## 8. Observabilidade
- Logs estruturados (pino) com `request_id`/`job_id`/`organization_id` — nunca PII ou segredos (redaction configurado).
- Sentry em `web`, `sites` e `worker` (erros + tracing).
- Painel de filas (Bull Board) protegido atrás de papel Admin de plataforma.
- Métricas de custo de IA e de APIs externas em `usage_records`, exibidas por organização.
- Health checks: `/api/health` (web), heartbeat do worker no Redis.

## 9. Riscos identificados

| ID | Risco | Impacto | Mitigação |
|---|---|---|---|
| R-01 | **Termos da Google Maps Platform** restringem armazenamento/cache de conteúdo do Places (o `place_id` pode ser armazenado; demais campos têm restrições de cache) e exigem atribuição. Um CRM de leads persiste esses dados. | Alto (jurídico) | Armazenar `place_id` como chave; marcar procedência de cada campo; TTL + job de atualização para campos de origem Google; dados confirmados/editados pelo usuário tratados como dados próprios. **Validação jurídica obrigatória antes de produção.** |
| R-02 | Uso de fotos do Google Places nos sites gerados (direitos autorais dos autores). | Alto | Não reutilizar fotos do Places em sites publicados. Usar uploads do usuário ou banco de imagens licenciado (integração a definir). Placeholders explícitos enquanto não houver imagem. |
| R-03 | **Instagram**: a Graph API não oferece busca de empresas; apenas *Business Discovery* de usernames conhecidos via conta Business conectada. | Médio | Implementar apenas a interface `LeadSourceProvider` + adaptador de enriquecimento por username; nenhuma raspagem. |
| R-04 | **LGPD**: telefones/e-mails de MEIs e profissionais liberais são dados pessoais. | Alto | Base legal documentada (legítimo interesse), lista de *não contatar*, retenção configurável, exportação/exclusão por titular, registro em `audit_logs`. |
| R-05 | Automação futura via WhatsApp exige *opt-in* e templates aprovados para mensagens iniciadas pela empresa. | Alto (futuro) | Modelo de dados já com consentimento por contato; envio permanece desativado na v1. |
| R-06 | Custos variáveis (LLM, Places) por organização. | Médio | Quotas e orçamento por org verificados **antes** de enfileirar; cache de buscas Places (respeitando R-01); `FieldMask` mínimo nas chamadas Places; modelos menores para etapas simples. |
| R-07 | Escopo do editor visual (o maior bloco de trabalho). | Alto (prazo) | Catálogo fechado de componentes, entregas incrementais, testes do `editor-core` independentes da UI. |
| R-08 | Docker indisponível neste ambiente de desenvolvimento → sem `supabase start` aqui. | Médio | Testes de migrations/RLS rodam em Postgres 16 local com *shim* mínimo do schema `auth`; CI (GitHub Actions) roda a stack Supabase completa. |
| R-09 | XSS via conteúdo rico gerado/inserido no editor. | Alto | Texto rico como árvore de *marks* permitidos (sem HTML livre); renderização via React (escapada); URLs validadas (`http/https/mailto/tel`); CSP restritiva por site. |
| R-10 | SSRF ao analisar websites existentes dos leads e verificar DNS. | Alto | `ssrfGuard`: somente `https`, resolução DNS prévia com bloqueio de faixas privadas/loopback/link-local/metadata, sem redirects para hosts não validados, timeout e limite de bytes; executado apenas no worker. |
| R-11 | Vendor lock-in (Vercel/Supabase). | Baixo/Médio | Interfaces `DomainProvider`, `LLMProvider`, `LeadSourceProvider`; SQL padrão em migrations; Next.js auto-hospedável. |

## 10. Pré-requisitos externos (o que precisará ser configurado)

| Serviço | Uso | Necessário a partir de |
|---|---|---|
| Supabase (3 projetos: dev, staging, prod) | Banco, Auth, Storage | Etapa 2 |
| SMTP transacional (ex.: Resend/Postmark) | E-mails de verificação/recuperação/convite | Etapa 2 |
| Redis gerenciado (TCP, não HTTP) | BullMQ, rate limit | Etapa 3 |
| Google Cloud: Places API (New) + Maps JavaScript API | Prospecção e mapa | Etapa 3 |
| Provedor LLM (chave de API) | Geração de websites | Etapa 4 |
| Vercel (ou alternativa escolhida) + domínio do admin + domínio dos sites | Deploy, domínios custom, SSL | Etapa 6 |
| Sentry | Monitoramento | Etapa 2 (opcional) / Etapa 7 |

Enquanto uma integração não estiver configurada, a UI mostrará o estado **"não configurado"** com instruções — nunca dados simulados.

## 11. Documentos relacionados
- [`docs/DATABASE.md`](./DATABASE.md) — modelo de dados, RLS, índices.
- [`docs/SECURITY.md`](./SECURITY.md) — RBAC, controles OWASP, IA e scripts.
- [`docs/ROADMAP.md`](./ROADMAP.md) — etapas, critérios de saída e dependências.
- [`docs/adr/`](./adr/) — registros de decisão.
