# LeadStudio AI

Plataforma SaaS multi-tenant de prospecção inteligente (OpenStreetMap, sem chave) e geração automatizada de websites premium com IA, editor visual e publicação com domínios próprios.

## Status

**Etapa 4 — IA: implementada.** Geração de protótipos de sites a partir dos leads: pipeline de 10 etapas no worker (`apps/worker`, BullMQ) com Claude, prompts versionados, custo e orçamento por organização, retomada por checkpoint, progresso em tempo real e versões. Etapas anteriores: fundação (auth, MFA, multi-tenant com RLS, RBAC, auditoria), leads, kanban, prospecção via Google Places e dashboard. Próxima: Etapa 5 (editor visual). Detalhes em [docs/stages/ETAPA-4.md](docs/stages/ETAPA-4.md) e [docs/stages/ETAPA-3.md](docs/stages/ETAPA-3.md).

```bash
pnpm install
pnpm lint && pnpm typecheck && pnpm test   # qualidade
pnpm test:db                               # migrations + pgTAP (Postgres local)
pnpm worker:diagnose                       # confere Redis, Supabase e Anthropic do worker
pnpm build && pnpm test:e2e                # e2e públicos (Playwright + axe)
```

| Documento | Conteúdo |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Visão geral, apps e pacotes, fluxos críticos, performance, observabilidade, riscos, pré-requisitos externos |
| [docs/DATABASE.md](docs/DATABASE.md) | Entidades, relacionamentos, índices, padrão de RLS, migrations |
| [docs/SECURITY.md](docs/SECURITY.md) | Matriz RBAC, controles OWASP, IA, scripts de terceiros, LGPD |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Etapas 2–7 com critérios de saída e dependências |
| [docs/adr/](docs/adr/) | Registros de decisões arquiteturais |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Ambientes, configuração do Supabase, Vercel e CI |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Registro do que foi entregue em cada etapa |
