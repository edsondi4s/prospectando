# LeadStudio AI

Plataforma SaaS multi-tenant de prospecção inteligente (Google Places) e geração automatizada de websites premium com IA, editor visual e publicação com domínios próprios.

## Status

**Etapa 3 — Módulos operacionais: implementada.** Sobre a fundação (auth completa, MFA, organizações multi-tenant com RLS, convites, RBAC, auditoria): central de leads, página do lead (notas, tags, lembretes, histórico, score), kanban com arrastar e soltar acessível, prospecção via Google Places (quota, deduplicação, importação; mapa opcional) e dashboard com dados reais. Próxima: Etapa 4 (geração de websites com IA). Detalhes em [docs/stages/ETAPA-3.md](docs/stages/ETAPA-3.md).

```bash
pnpm install
pnpm lint && pnpm typecheck && pnpm test   # qualidade
pnpm test:db                               # migrations + pgTAP (Postgres local)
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
