# Deploy e ambientes

## Ambientes
| Ambiente | Supabase | App web | Observações |
|---|---|---|---|
| Desenvolvimento | `supabase start` (Docker) ou projeto `leadstudio-dev` | `pnpm dev` | Templates de e-mail locais em `supabase/templates` |
| Homologação | projeto `leadstudio-staging` | Vercel (Preview/Staging) | Deploy automático a partir de `main` |
| Produção | projeto `leadstudio-prod` (PITR ativo) | Vercel (Production) | Promoção manual com aprovação |

## 1. Supabase (por ambiente)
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
- Domínio do painel separado do domínio dos sites publicados (ADR-007/008).

## 3. CI (GitHub Actions — `.github/workflows/ci.yml`)
- `quality`: lint, typecheck, testes unitários, build e e2e públicos.
- `database`: migrations + pgTAP (RLS e isolamento multi-tenant) em Postgres 16.
- `e2e-full`: sobe a stack Supabase (`supabase start`) e executa o fluxo completo (cadastro, e-mail, organização, convite, RBAC, MFA, auditoria).

## 4. Desenvolvimento local
```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # preencher
supabase start && supabase db reset             # requer Docker
pnpm dev
```
Sem Docker: `pnpm test:db` executa migrations + pgTAP em um Postgres local (`DATABASE_URL_ADMIN`).
