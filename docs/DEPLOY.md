# Deploy e ambientes

## Ambientes
| Ambiente | Supabase | App web | Observações |
|---|---|---|---|
| Desenvolvimento | `supabase start` (Docker) ou projeto `leadstudio-dev` | `pnpm dev` | Templates de e-mail locais em `supabase/templates` |
| Homologação | projeto `leadstudio-staging` | Vercel (Preview/Staging) | Deploy automático a partir de `main` |
| Produção | projeto `leadstudio-prod` (PITR ativo) | Vercel (Production) | Promoção manual com aprovação |

## 1. Supabase (por ambiente)
> `leadstudio-dev` (ref `mvoqoacakzmvldzhoknc`, us-east-1) já está com todas as migrations aplicadas (incluindo a da Etapa 4). Faltam os passos 2–7 no painel.

1. Aplicar migrations: `supabase link --project-ref <ref>` e `supabase db push`.
2. **Authentication → Providers → Email**: confirmação de e-mail ativa; senha mínima 12 com letras maiúsculas/minúsculas e dígitos; *Secure password change* ativo; proteção contra senhas vazadas ativa (plano Pro).
3. **Authentication → MFA**: TOTP habilitado.
4. **Authentication → URL Configuration**: `Site URL` = URL pública do app; *Redirect URLs* = `<APP_URL>/auth/callback`, `<APP_URL>/auth/confirm`.
5. **Authentication → Email Templates**: copiar `supabase/templates/confirmation.html` (Confirm signup) e `recovery.html` (Reset password). Os links usam `token_hash` → `/auth/confirm` (funcionam em qualquer dispositivo).
6. **Authentication → SMTP**: configurar SMTP transacional próprio (o SMTP padrão do Supabase tem limite baixo e não serve para produção).
7. **JWT expiry**: 900 s (curto, para que revogação de sessão tenha efeito rápido).
8. **Database → Backups**: PITR em produção.

## 2. App web (Vercel)
- Root directory: `apps/web`; build: `pnpm turbo run build --filter=@leadstudio/web`.
- Variáveis: ver `apps/web/.env.example`. Em produção **REDIS_URL é obrigatório** (o rate limiting recusa operar sem Redis).
- **Prospecção (OpenStreetMap)**: não exige chave. Por padrão usa as instâncias públicas do Overpass e do Nominatim (uso justo). Para volume alto, aponte `OVERPASS_URL` e `NOMINATIM_URL` (https) para instâncias próprias ou contratadas. Ver ADR-011.
- **Fotos e vídeos dos sites**: opcionais e gratuitos; um ou mais bancos. `PIXABAY_API_KEY` (fotos e vídeos), `UNSPLASH_ACCESS_KEY` + `UNSPLASH_APP_NAME` (só fotos) e `PEXELS_API_KEY` (fotos e vídeos), no app web (modelo pronto e editor) e no worker (geração por IA). Ordem de uso: Pexels, Unsplash, Pixabay. Sem nenhuma chave, as imagens ficam como placeholder. O Pixabay exige a migration `20261214000100_stock_media` (bucket `stock-media`).
- **Mapa**: não exige configuração. Usa tiles públicos do OpenStreetMap, sujeitos à política de uso justo (operations.osmfoundation.org/policies/tiles). Com volume alto, troque `TILE_URL` em `apps/web/src/components/prospecting/prospect-map.tsx` por um provedor de tiles e ajuste a CSP em `src/lib/csp.ts`. Exiba sempre a atribuição do OpenStreetMap (ODbL).
- Domínio do painel separado do domínio dos sites publicados (ADR-007/008).

## 2.1 Worker de IA (Railway ou similar, processo Node contínuo)
- Build: `pnpm install --frozen-lockfile && pnpm --filter @leadstudio/worker build`; start: `pnpm --filter @leadstudio/worker start` (Node 22).
- Variáveis (ver `apps/worker/.env.example`): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (chave secreta — **nunca** no app web), `REDIS_URL` (o mesmo do app web), `ANTHROPIC_API_KEY` ou `OPENROUTER_API_KEY`, opcionais `AI_PROVIDER`, `ANTHROPIC_MODEL`, `OPENROUTER_MODEL`, `OPENROUTER_MAX_TOKENS`, `PIXABAY_API_KEY`, `UNSPLASH_ACCESS_KEY`, `UNSPLASH_APP_NAME`, `PEXELS_API_KEY` (fotos e vídeos reais), `WORKER_CONCURRENCY`.
- `SIGTERM` aguarda os jobs ativos; jobs interrompidos são retomados pelo reconciliador a partir do último checkpoint.
- Orçamento mensal de IA por organização: `organizations.ai_monthly_budget_micros` (padrão US$ 20; alterar via SQL/service role).

## 2.2 Sites publicados e domínios dos clientes
Os sites publicados saem do mesmo app web, separados pelo host (ADR-013).

**Variáveis**
- `SITES_ROOT_DOMAIN` (app web): domínio raiz dos subdomínios, por exemplo `meusites.com.br`. Precisa ser um domínio registrável **diferente** do painel. Sem essa variável em produção, a publicação fica indisponível. Em desenvolvimento, o padrão é `localhost`, e o site abre em `http://<endereco>.localhost:3000`.
- `SITES_CNAME_TARGET` e `SITES_A_RECORDS` (app web e worker, opcionais): destino do apontamento, mostrado ao usuário e conferido na verificação. Use um CNAME, como `sites.meusites.com.br`, e/ou IPs separados por vírgula para domínios sem `www`.

**DNS do domínio dos sites**: crie um registro curinga `*.meusites.com.br` apontando para o app web.

**SSL dos domínios dos clientes**
- **Caddy (self-hosted)**: on-demand TLS com `ask`. O Caddy só emite certificado para endereços publicados e domínios verificados.
  ```
  {
    on_demand_tls {
      ask http://127.0.0.1:3000/api/tls/allowed
    }
  }
  https:// {
    tls { on_demand }
    reverse_proxy 127.0.0.1:3000
  }
  ```
- **Vercel ou Cloudflare for SaaS**: adicione o domínio do cliente no projeto (Domains API ou Custom Hostnames) depois que ele for verificado no LeadStudio.

**Worker**: verifica o DNS dos domínios pendentes a cada 30 s (`_leadstudio.<domínio>` TXT) e apaga métricas com mais de 13 meses a cada 6 h. Ele precisa da `SUPABASE_SECRET_KEY`.

**Medir performance**: sempre em build de produção (`pnpm --filter @leadstudio/web build && pnpm --filter @leadstudio/web start`, com `SITES_ROOT_DOMAIN` e `REDIS_URL` definidos). Em `pnpm dev` o Lighthouse mede código sem minificar e a compilação das rotas.

**Métricas**: a coleta chega em `/ls-collect`, no próprio domínio do site. A cidade dos visitantes depende de a borda enviar a geolocalização (`x-vercel-ip-city` ou `cf-ipcity`); sem isso, o painel mostra "Localização indisponível".

## 3. CI (GitHub Actions — `.github/workflows/ci.yml`)
- `quality`: lint, typecheck, testes unitários, build e e2e públicos.
- `database`: migrations + pgTAP (RLS e isolamento multi-tenant) em Postgres 16.
- `e2e-full`: sobe a stack Supabase (CLI 3.5.0 fixada) e um Redis de serviço, e executa os fluxos completos (cadastro, e-mail, organização, convite, RBAC, MFA, auditoria; leads, kanban, dashboard). Em falha, imprime o `error-context.md` do Playwright no log.

## 4. Desenvolvimento local
```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # preencher
supabase start && supabase db reset             # requer Docker
pnpm dev
```
Sem Docker: `pnpm test:db` executa migrations + pgTAP em um Postgres local (`DATABASE_URL_ADMIN`).
