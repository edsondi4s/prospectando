# Segurança — LeadStudio AI

Referências: OWASP ASVS 4.0 (alvo nível 2), OWASP Top 10, LGPD.

## 1. RBAC — matriz de permissões (proposta)

| Permissão | Admin | Gestor | Desenvolvedor | Comercial |
|---|:-:|:-:|:-:|:-:|
| Gerenciar organização, membros, convites, papéis | ✅ | — | — | — |
| Exigir MFA, retenção de dados, integrações (chaves) | ✅ | — | — | — |
| Ver dashboard e relatórios | ✅ | ✅ | ✅ | ✅ (próprios + equipe) |
| Prospectar (busca/importação, consome quota) | ✅ | ✅ | — | ✅ |
| Criar/editar leads, notas, tags, kanban | ✅ | ✅ | leitura | ✅ |
| Excluir leads, atribuir responsáveis | ✅ | ✅ | — | — |
| Solicitar geração de site com IA | ✅ | ✅ | ✅ | ✅ |
| Editar protótipos (editor, SEO, tema) | ✅ | ✅ | ✅ | — |
| Publicar / despublicar | ✅ | ✅ | ✅ | — |
| Domínios custom | ✅ | — | ✅ | — |
| Scripts custom em sites | ✅ | — | ✅ (requer aprovação Admin para ativar) | — |
| Integrações tipadas (pixels/analytics) | ✅ | ✅ | ✅ | — |
| Ver audit logs | ✅ | — | — | — |

Implementação: `packages/security/permissions.ts` (fonte única) usada pelo servidor; as mesmas regras espelhadas em policies RLS. Teste automatizado compara matriz × policies.

## 2. Controles por categoria

| Área | Controle |
|---|---|
| Autenticação | Supabase Auth; verificação de e-mail obrigatória; MFA TOTP com AAL2 exigível por org; senha mínima 12 + checagem de senhas vazadas (HIBP do Supabase); rate limit em login/reset; listagem e revogação de sessões. |
| Autorização | `requireOrgContext(permission)` em toda Server Action/Route Handler + RLS como segunda barreira; FKs compostas por `organization_id` (anti-IDOR). |
| Validação | Zod em toda entrada server-side; nada confiado do cliente (inclusive `organization_id`). |
| CSRF | Server Actions (checagem de Origin do Next.js) + verificação de `Origin`/`Sec-Fetch-Site` em Route Handlers mutáveis; cookies `SameSite=Lax`, `Secure`, `HttpOnly`. |
| XSS | React escapando por padrão; sem `dangerouslySetInnerHTML` exceto JSON-LD serializado com escape; texto rico como árvore de marks; validação de URLs; CSP com nonce no admin. |
| CSP | Admin: `default-src 'self'`, scripts com nonce + `strict-dynamic`, `frame-ancestors 'none'`. Sites: CSP gerada por site a partir das integrações habilitadas. |
| SSRF | Requisições a URLs de terceiros somente no worker, via `ssrfGuard` (ver ARCHITECTURE R-10). |
| Rate limiting | Redis sliding window por IP + usuário + organização; limites específicos para auth, prospecção e geração. |
| Segredos | Somente em variáveis de ambiente do servidor/worker ou Supabase Vault; nenhuma chave privada com prefixo `NEXT_PUBLIC_`; a chave do Maps JS é pública por natureza e restrita por referrer/API no Google Cloud. |
| Criptografia | TLS em tudo; dados em repouso cifrados pelo provedor; segredos de org no Vault; tokens de convite/verificação armazenados como hash. |
| Auditoria | `audit_logs` append-only para auth, membros, papéis, publicação, domínios, scripts, exclusões, exportações. |
| Headers | HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag: noindex` no admin. |
| Dependências | Lockfile, Dependabot/Renovate, `pnpm audit` no CI, CodeQL. |
| Backups | PITR + dumps diários + restauração testada. |

## 3. Controles específicos de IA
1. A IA **nunca produz código executável**: saída estruturada validada pelo schema Zod de um catálogo fechado de componentes.
2. Dados do lead entram no prompt como **dados delimitados**, nunca como instruções (mitigação de prompt injection via nomes/descrições de empresas).
3. Validação pós-geração: URLs só `https`/`tel`/`mailto`, textos com limites de tamanho, sem HTML.
4. Quotas de tokens e custo por organização verificadas antes do enfileiramento; limites de `max_tokens` por etapa.
5. Todas as chamadas registradas em `ai_generations` (modelo, versão do prompt, tokens, custo) sem logar segredos.
6. Assistente de IA do editor retorna **operações** (patches) sobre nós existentes, validadas antes de aplicar — preservando elementos não modificados.

## 4. Scripts de terceiros
1. Preferência por integrações tipadas por ID (GA4, GTM, Meta Pixel…) — o snippet é gerado pela plataforma.
2. Scripts custom: apenas perfis Admin/Dev; ativação exige Admin; cada script declara origens permitidas usadas na CSP do site; tamanho limitado; auditado.
3. Scripts **nunca** são executados no admin, no editor ou no preview do editor — apenas no domínio isolado dos sites publicados (e no preview privado dos sites, opcionalmente).
4. Sites publicados não compartilham cookies nem origem com o admin (domínio registrável separado).

## 5. LGPD
Base legal documentada, flag `do_not_contact`, exportação e exclusão por titular, retenção configurável por org, minimização de dados coletados do Places, registro de consentimento por contato antes de qualquer automação futura.
