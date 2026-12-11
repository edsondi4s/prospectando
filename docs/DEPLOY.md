# Deploy e ambientes

## Ambientes
| | Desenvolvimento | Produção |
|---|---|---|
| Branch | `develop` | `main` |
| Vercel | Preview (domínio fixo `prospectando-dev.vercel.app` ligado à branch `develop`) | Production (`prospectando-web.vercel.app`) |
| Supabase | projeto de desenvolvimento | projeto de produção |
| Stripe | modo teste (`sk_test_`, webhook de teste) | modo real (`sk_live_`, webhook live) |
| Redis / worker | próprios de dev | próprios de produção |
| Sites publicados | `SITES_ROOT_DOMAIN` vazio ou domínio de testes | domínio real dos sites |

Local: `pnpm dev` com `.env.local` apontando para o projeto de desenvolvimento.

### Fluxo
1. Todo trabalho vai para `develop` → a Vercel publica em `prospectando-dev.vercel.app`.
2. Testar em dev (Stripe em modo teste).
3. Migrations novas: aplicar no Supabase de dev durante o trabalho; **em produção, aplicar antes do merge** (o código novo pode depender delas).
4. Pull Request `develop` → `main`; com o CI verde e aprovado, a Vercel publica em produção.
5. Nunca fazer push direto na `main` (proteja a branch em *Settings → Branches* do GitHub).

### Configuração única
- **GitHub**: branch padrão `main`; proteção da `main` (exigir PR e CI).
- **Vercel**: *Settings → Git → Production Branch* = `main`; *Settings → Domains* → `prospectando-dev.vercel.app` ligado ao Git branch `develop`.
- **Variáveis** (*Settings → Environment Variables*): cada uma duas vezes, uma só em **Production** e outra só em **Preview**, com os valores do ambiente: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `REDIS_URL`, `SHARE_LINK_KEY`, `RESEND_API_KEY`, `SITES_ROOT_DOMAIN` etc. Segredos como *Sensitive*. Mudou variável → novo deploy (as `NEXT_PUBLIC_` entram no build).
- **Supabase**: em cada projeto, *Authentication → URL Configuration* com o endereço do próprio ambiente (Site URL e Redirect URLs). Sem isso, login e cadastro em dev voltam para produção.
- **Stripe**: um webhook (eventos de contas conectadas, lista na seção 2) por ambiente: teste (na área restrita cujas chaves estão em Preview) → `https://prospectando-dev.vercel.app/api/stripe/webhook?x-vercel-protection-bypass=<chave>`, pois o Preview tem proteção de acesso da Vercel e responde 401 sem ela (*Settings → Deployment Protection → Protection Bypass for Automation*); live → `https://prospectando-web.vercel.app/api/stripe/webhook`. Ativar o Connect também no modo live.
- **Worker** (Railway): um serviço por ambiente, cada um com Supabase e Redis do seu ambiente (dev é opcional se não for gerar sites por IA lá).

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
- **Fotos dos sites**: opcionais e gratuitas. `UNSPLASH_ACCESS_KEY` + `UNSPLASH_APP_NAME`, no app web (modelo pronto e editor) e no worker (geração por IA). Sem chave, as imagens ficam como placeholder. O vídeo de fundo da abertura vem de um link do YouTube colado no editor (sem chave). `PEXELS_API_KEY` não é mais usada e pode ser apagada. (O Pixabay também foi removido; o bucket `stock-media` da migration `20261214000100_stock_media` só guarda cópias antigas.)
- **Mapa**: não exige configuração. Usa tiles públicos do OpenStreetMap, sujeitos à política de uso justo (operations.osmfoundation.org/policies/tiles). Com volume alto, troque `TILE_URL` em `apps/web/src/components/prospecting/prospect-map.tsx` por um provedor de tiles e ajuste a CSP em `src/lib/csp.ts`. Exiba sempre a atribuição do OpenStreetMap (ODbL).
- Domínio do painel separado do domínio dos sites publicados (ADR-007/008).
- **`NEXT_PUBLIC_APP_URL`**: a URL pública do painel (ex.: `https://prospectando-web.vercel.app`). Não importe o valor do `.env.local` (`http://localhost:3000`). Se ficar vazio ou com localhost, na Vercel o app usa o domínio de produção informado pela própria Vercel (`VERCEL_PROJECT_PRODUCTION_URL`), para os links de convite, compartilhamento e e-mail não apontarem para localhost.

**Sites publicados na Vercel (passo a passo)**
1. O domínio `*.vercel.app` não aceita subdomínios curinga: os sites precisam de um domínio seu, diferente do painel (ex.: `meusites.com.br`).
2. Na Vercel, em *Settings → Domains*, adicione `meusites.com.br` e `*.meusites.com.br`. O curinga exige os nameservers da Vercel no domínio (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`), que emitem o SSL de cada subdomínio.
3. Defina `SITES_ROOT_DOMAIN=meusites.com.br` e faça um novo deploy. Os sites passam a abrir em `https://<endereco>.meusites.com.br`.
4. Domínios dos clientes (funcionam mesmo sem o passo 3): o `NEXT_PUBLIC_APP_URL` precisa ser o endereço do painel, porque todo outro host (exceto `*.vercel.app`) é tratado como site de cliente. A Vercel só serve e emite SSL para domínios cadastrados no projeto: com `VERCEL_API_TOKEN` e `VERCEL_PROJECT_ID` (e `VERCEL_TEAM_ID`, se o projeto for de um time), o painel cadastra e remove cada domínio sozinho pela API oficial, e o "Verificar agora" confere na Vercel se o DNS já aponta para ela. Sem essas variáveis, adicione cada domínio à mão em *Settings → Domains*. Use `SITES_CNAME_TARGET=cname.vercel-dns.com` e `SITES_A_RECORDS=76.76.21.21` nas instruções de DNS.

**Assinaturas dos sites (Stripe Connect, ADR-015)** — opcional; sem as variáveis, a cobrança fica desativada.
1. No Stripe da plataforma, ative o **Connect** (*Settings → Connect*). Comece no **modo de teste**.
2. *Developers → Webhooks → Add endpoint*: URL `https://<painel>/api/stripe/webhook`, escuta **eventos de contas conectadas** ("Connected accounts"), com: `account.updated`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `customer.subscription.trial_will_end` (teste grátis), `invoice.created`, `invoice.paid`, `invoice.payment_failed`, `invoice.finalized`, `invoice.updated`, `invoice.voided`, `invoice.marked_uncollectible`.
3. Na Vercel (marcadas como *Sensitive*): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (o `whsec_` do endpoint), `SUPABASE_SECRET_KEY` e, se quiser cobrar taxa, `STRIPE_PLATFORM_FEE_PERCENT`. Faça um novo deploy.
4. No painel: *Organização → Pagamentos → Conectar Stripe* (admin) e crie os planos. Teste com o cartão `4242 4242 4242 4242`; para simular falha, `4000 0000 0000 0341` e avance o relógio de teste no Stripe.
5. Para produção, repita os passos 2 e 3 no modo *live* (`sk_live_`, novo `whsec_`).

### Landing page ("/")
- `LANDING_ORG_SLUG` (Config, Production e Preview): slug da organização dona da landing. Os administradores dela ganham a aba **Configurações → Landing page** (pixels, scripts, métricas e mapa de calor da landing), e os planos ativos dela aparecem na seção de preços. Sem a variável, a landing funciona sem preços e sem essa aba.

## 2.1 Worker de IA (Railway ou similar, processo Node contínuo)
- Build: `pnpm install --frozen-lockfile && pnpm --filter @leadstudio/worker build`; start: `pnpm --filter @leadstudio/worker start` (Node 22).
- Variáveis (ver `apps/worker/.env.example`): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (chave secreta; no app web só para a cobrança, ver ADR-015), `REDIS_URL` (o mesmo do app web), `ANTHROPIC_API_KEY` ou `OPENROUTER_API_KEY`, opcionais `AI_PROVIDER`, `ANTHROPIC_MODEL`, `OPENROUTER_MODEL`, `OPENROUTER_MAX_TOKENS`, `UNSPLASH_ACCESS_KEY`, `UNSPLASH_APP_NAME` (fotos reais), `WORKER_CONCURRENCY`.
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

## Pendências de produção (configurar depois)
1. **E-mails (Resend)**: SMTP no leadstudio-prod e template de confirmação com `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (funciona em qualquer aparelho).
2. **Worker + Redis de produção**: hospedar o worker (Railway ou similar) e um Redis próprio de prod (ex.: Upstash, plano pago por causa do consumo do BullMQ); separar `REDIS_URL` de Production e Preview na Vercel.
3. **Stripe live**: chaves live em Production, webhook live para `https://prospectando-web.vercel.app/api/stripe/webhook` (o destino que já existe no modo live aponta para o dev: trocar a URL e usar o `whsec_` dele em Production), reconectar a conta e criar os planos em prod.
4. **Promover `develop` → `main`** por PR (inclui a mensagem de confirmação em outro aparelho).
