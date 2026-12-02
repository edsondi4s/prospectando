# ADR-008 — Hospedagem, CDN e domínios customizados

**Status: requer validação** (envolve contratação de serviços).

| Opção | Domínios custom + SSL | Prós | Contras |
|---|---|---|---|
| **Vercel** (web + sites) | Domains API: adicionar domínio ao projeto, verificação, SSL automático, wildcard para subdomínios | Integração nativa com Next.js (ISR, revalidação, CDN, previews por PR); menor esforço operacional | Custo por uso; limites de domínios por projeto conforme plano; workers precisam de outro host |
| Cloudflare for SaaS | Custom Hostnames com SSL automático | Excelente para milhares de domínios; WAF | Next.js em Workers via OpenNext exige adaptação; mais peças |
| Self-hosted (Caddy on-demand TLS + Node) | Let's Encrypt sob demanda | Custo previsível, controle total | Operação de infraestrutura, CDN e escalabilidade por nossa conta |

**Decisão proposta.**
- `apps/web` e `apps/sites` na **Vercel** (projetos separados; `sites` com domínio wildcard `*.<dominio-dos-sites>`).
- Domínios custom via **Vercel Domains API** atrás da interface `DomainProvider` (`addDomain`, `getStatus`, `removeDomain`), permitindo migrar para Cloudflare for SaaS se o volume exigir.
- `apps/worker` + Redis em **Railway** (ou Fly.io/Render) — processos long-running.
- Supabase Cloud com 3 projetos (dev/staging/prod).
- CI/CD com GitHub Actions: PR → lint/typecheck/testes/pgTAP/e2e; merge em `main` → staging; tag/aprovação → produção.

**Consequências.** Domínio do admin e domínio dos sites precisam ser registráveis distintos (ex.: `leadstudio.ai` e `leadstudio.site`).
