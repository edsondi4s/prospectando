# Etapa 4 — Geração de websites com IA

Escopo: `packages/ai` (provedor, prompts versionados, custo), `packages/site-schema` v1, pipeline de 10 etapas no worker com retomada, status em tempo real e histórico/versões.

## 1. Decisões

| Tema | Escolha | Motivo |
|---|---|---|
| Provedor | **Anthropic (Claude)**, modelo `claude-opus-5-5` (configurável por `ANTHROPIC_MODEL`), atrás da interface `LLMProvider` (ADR-009) | Decisão da Etapa 2. Outros provedores implementam a mesma interface. |
| Saída estruturada | `output_config.format` com JSON Schema derivado do Zod da etapa; a resposta é validada **de novo** no pipeline | O provedor não garante limites (min/max) do schema; a validação local é a autoridade. |
| Schemas planos | O LLM produz **conteúdo plano por seção** (hero, serviços, FAQ…); a árvore do site é montada no código (`composeSection`) | Saída estruturada não aceita schemas recursivos; o layout fica determinístico e acessível. |
| Esforço | `effort` por etapa (baixo para análise/plano/estrutura/visual, médio para posicionamento e textos) | Custo × qualidade por etapa. |
| Recusas | Fallback de recusa no servidor (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`); se a cadeia inteira recusar → `llm_refusal` | Evita falhas por recusas pontuais sem lógica no cliente. |
| Streaming | Todas as chamadas por streaming (`finalMessage()`) | Evita timeout HTTP em respostas longas (textos: até 32k tokens). |
| Reparo | Saída inválida (JSON, schema ou regra semântica) → nova chamada com os erros, **máx. 2** | ADR-009. Cada tentativa é registrada. |
| Fila | BullMQ (`site-generation`), `jobId` = id do `generation_job`, 3 tentativas com backoff exponencial, jobs removidos ao terminar | ADR-004: Postgres é a fonte da verdade; a fila é só transporte. |
| Retomada | Checkpoint por etapa em `generation_jobs.steps`; ao retomar, saídas válidas são reaproveitadas | Falha na etapa 6 não paga de novo as etapas 1–5. |
| Concorrência | `worker_claim_generation` só reivindica jobs `queued` ou `running` sem heartbeat há 120 s; heartbeat a cada 30 s durante chamadas longas | Dois workers nunca processam o mesmo job ao mesmo tempo. |
| Imagens | Espaços reservados com descrição (R-02) | Fotos do Google Places não podem ser reutilizadas; o dono substitui no editor. |
| Veracidade | Avaliação, telefone, e-mail e endereço vêm **só** dos dados do lead; o catálogo de seções não tem depoimentos, números ou prêmios | Evita afirmações falsas sobre o negócio. |

## 2. Pipeline

| # | Etapa | Tipo | Saída |
|---|---|---|---|
| 1 | `analyze_lead` | LLM | fatos conhecidos, ofertas prováveis, público, lacunas |
| 2 | `segment` | LLM | segmento do catálogo, personas, fatores de decisão |
| 3 | `positioning` | LLM | proposta de valor, tom, pilares, CTA principal |
| 4 | `site_plan` | LLM | idioma, páginas (1–5, com `/`), menu |
| 5 | `page_structure` | LLM | seções por página (catálogo fechado) |
| 6 | `copywriting` | LLM | conteúdo de cada seção + SEO por página |
| 7 | `visual_identity` | LLM | paleta, fontes do catálogo, raio, espaçamento |
| 8 | `composition` | código | `SiteDocument` (contraste corrigido, CTAs sem destino viram "contato") |
| 9 | `validation` | código | `parseSiteDocument` + auditoria SEO/a11y (erros bloqueiam) |
| 10 | `persist` | RPC | protótipo + páginas + versão 1 (transacional, idempotente) |

O orçamento mensal da organização é verificado antes de cada chamada ao LLM; o cancelamento é detectado a cada checkpoint e pelo heartbeat (aborta a chamada em andamento).

**Prompts**: `packages/ai/src/prompts/<etapa>/v<N>.ts` (versões ativas em `prompts/index.ts`; `visual_identity`, `page_structure` e `copywriting` estão na v2, com as diretrizes de `prompts/design.ts` e verificações que disparam reparo). Regras comuns (dados delimitados como dados, veracidade, sem números/depoimentos inventados, sem citar IA) fazem parte do texto versionado. `prompt_hash` = sha256(system + template + JSON Schema).

**Custo**: tabela em `packages/ai/src/pricing.ts` (USD por MTok; modelo desconhecido usa o maior preço conhecido). Cada chamada grava `ai_generations` + `usage_records` (`ai.llm_call`) e soma em `generation_jobs.cost_micros`.

## 3. Banco (migration `20261204000100_ai_generation.sql`)
- Tabelas: `prototypes`, `prototype_pages`, `prototype_versions` (imutável), `generation_jobs`, `ai_generations` (append-only); `organizations.ai_monthly_budget_micros` (padrão US$ 20).
- RLS: membros leem protótipos e jobs; `ai_generations` (saídas brutas e custo) só admin/gestor; **nenhuma escrita direta** por usuários.
- RPCs de usuário: `request_site_generation` (idempotente por chave e por lead), `cancel_generation`, `retry_generation`, `ai_budget_status`.
- RPCs do worker (somente `service_role`): claim, checkpoint, heartbeat, release, record_ai_call, budget_ok, persist, fail, orphans, context.
- Realtime: `generation_jobs` na publicação `supabase_realtime` (sujeito a RLS).
- **Correção de bug anterior**: excluir um usuário falhava porque triggers de imutabilidade/append-only bloqueavam o `on delete set null` das colunas de autoria. Agora a autoria é anonimizada; qualquer outra alteração continua proibida.

## 4. Apps e pacotes
| Item | Conteúdo |
|---|---|
| `packages/site-schema` | Tokens de tema, contraste WCAG, catálogo fechado de nós com props validadas, `SiteDocument` v1, seções compostas, auditoria SEO/a11y |
| `packages/ai` | `LLMProvider`, adaptador Anthropic, preços, prompts versionados, composição, validação, `runGeneration` |
| `packages/queue` | Fila BullMQ, enfileiramento idempotente, heartbeat do worker |
| `apps/worker` | Consumidor da fila, heartbeat (`ai: true/false`), reconciliador de órfãos (60 s), encerramento gracioso |
| `apps/web` | Card "Site" na página do lead (gerar, orientações opcionais, progresso em tempo real, cancelar, tentar novamente, orçamento), `/o/[slug]/prototypes` (lista + gerações recentes), `/o/[slug]/prototypes/[id]` (pré-visualização estrutural, SEO, paleta, qualidade, versões), integração "Worker de IA" no painel |

O app web **não** recebe a chave do LLM nem a chave secreta do Supabase: só enfileira e lê o heartbeat. Sem worker online com IA configurada, a interface mostra "gerador indisponível".

## 5. Configuração necessária
| Variável | Onde | Uso |
|---|---|---|
| `ANTHROPIC_API_KEY` | worker | Chamadas ao Claude. Sem ela o worker sobe, informa IA "não configurada" e não consome a fila |
| `ANTHROPIC_MODEL` | worker | Padrão `claude-opus-5-5` |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | worker | RPCs `worker_*` (chave secreta só no worker) |
| `REDIS_URL` | worker e web | Fila + heartbeat |
| `WORKER_CONCURRENCY` | worker | Gerações simultâneas por processo (padrão 2) |

## 6. Verificação
- pgTAP: 138 (51 em `04_ai_generation.test.sql`).
- Unitários: `site-schema` 8, `ai` 14 (pipeline completo, retomada, reparo, recusa, truncamento, cancelamento, orçamento, injeção de prompt, custo), `queue` 6 (com Redis real), `worker` 8, web 23.
- Lint, typecheck e build de produção (web + worker) limpos; worker executado localmente (heartbeat publicado, reconciliador, encerramento).
- e2e completo novo: `e2e/full/generation.spec.ts` (sem worker → gerador indisponível, protótipos vazios, axe).

**Não verificado neste ambiente**: geração real contra a API da Anthropic (requer a chave). O adaptador segue os tipos do SDK 1.10.0; os testes do pipeline usam um provedor falso que existe **somente nos testes**.

## 7. Limitações e próximos passos
- Pré-visualização é estrutural (o renderer completo e o editor são da Etapa 5).
- "Gerar novamente" cria um novo protótipo; novas versões do mesmo protótipo virão do editor.
- Orçamento mensal alterável apenas via SQL/service role.
- Índice em `generation_jobs.prototype_id` não criado (advisor INFO); avaliar com volume real.
