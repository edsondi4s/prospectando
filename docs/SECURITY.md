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
| Criar/editar diretrizes de IA (leitura: todos) | ✅ | ✅ | — | — |
| Editar protótipos (editor, SEO, tema) | ✅ | ✅ | ✅ | — |
| Publicar / despublicar | ✅ | ✅ | ✅ | — |
| Domínios custom | ✅ | — | ✅ | — |
| Scripts custom em sites | ✅ | — | ✅ (requer aprovação Admin para ativar) | — |
| Integrações tipadas (pixels/analytics) | ✅ | ✅ | ✅ | — |
| Enviar propostas (e-mail/WhatsApp) | ✅ | ✅ | — | ✅ |
| Editar modelos de proposta | ✅ | ✅ | — | — |
| Ver assinaturas e financeiro | ✅ | ✅ | — | — |
| Conectar Stripe, planos, cancelar assinaturas | ✅ | — | — | — |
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
| Segredos | Somente em variáveis de ambiente do servidor/worker ou Supabase Vault; nenhuma chave privada com prefixo `NEXT_PUBLIC_`; a prospecção (OpenStreetMap) não usa chave. |
| Criptografia | TLS em tudo; dados em repouso cifrados pelo provedor; segredos de org no Vault; tokens de convite/verificação armazenados como hash. |
| Auditoria | `audit_logs` append-only para auth, membros, papéis, publicação, domínios, scripts, exclusões, exportações. |
| Headers | HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag: noindex` no admin. |
| Dependências | Lockfile, Dependabot/Renovate, `pnpm audit` no CI, CodeQL. |
| Backups | PITR + dumps diários + restauração testada. |

## 2.1 Controles da Etapa 3 (leads e prospecção)
- **Isolamento**: todas as tabelas com `organization_id`, RLS forçada e FKs compostas `(organization_id, id)` — um lead, tag, estágio ou membro de outra organização não pode ser referenciado (testado em pgTAP).
- **RBAC em profundidade**: matriz no servidor + políticas por operação + triggers (atribuir/excluir lead somente admin/gestor; lembrete para terceiros somente gestor). Cartões do kanban só mudam via RPC.
- **Prospecção (OpenStreetMap)**: chamadas só no servidor; hosts definidos pelo operador (`OVERPASS_URL`/`NOMINATIM_URL`, somente https; o usuário nunca escolhe a URL), `redirect: "error"`, timeout de 25 s por instância; termo do usuário reduzido a letras/dígitos/espaços antes de entrar na consulta Overpass (sem injeção); valores de tag só do catálogo; resposta validada campo a campo (URLs só `http/https`, e-mail validado). Autocomplete de região (IBGE/ViaCEP) também só no servidor, com URLs fixas, entrada validada (CEP de 8 dígitos, código IBGE de 7, UF de 2 letras) e rate limit de 120/min. Quota mensal com lock por organização, rate limit por usuário (30 buscas/10 min) e registro de uso append-only.
- **Importação**: o cliente não é fonte confiável — Zod no servidor, score e URLs recalculados, constraints no banco, limite de 60 itens, auditoria `leads.imported`.
- **XSS**: notas e dados externos renderizados como texto pelo React; links externos com `rel="noopener noreferrer nofollow"`.
- **CSP**: na rota de prospecção libera apenas `img-src https://tile.openstreetmap.org` (nenhum script ou conexão de terceiros).
- **Mídia dos sites gerados**: fotos só de banco licenciado (Unsplash), pela API oficial, com a chave (`UNSPLASH_ACCESS_KEY`) só no servidor e no worker (nunca no navegador). O Pexels foi removido (sem busca nem chave); fotos e vídeos dele já gravados em sites continuam aparecendo.
  - O schema do documento aceita só: `images.pexels.com`/`videos.pexels.com` (sites antigos); `images.unsplash.com/photo-…` (com `ixid`); e, para cópias antigas do Pixabay (integração removida; só leitura), o caminho relativo da cópia no bucket `stock-media` da organização (`org/{org}/pixabay/…`). Links de crédito só de `www.pexels.com`, `unsplash.com` (com UTM) e `pixabay.com`. Imagem e crédito precisam ser do mesmo banco.
  - Escolha no editor: o navegador só envia `{banco, id}`; o servidor refaz a busca pelo id e monta a mídia (nunca usa URL vinda do navegador).
  - Pixabay: integração removida (sem busca, sem chave, sem novas cópias). As cópias já gravadas no bucket público `stock-media` continuam aparecendo nos sites existentes; a política de Storage do bucket não mudou.
  - A CSP do painel libera em `img-src` os hosts das prévias (`images.pexels.com`, `images.unsplash.com`, `i.ytimg.com`) e em `media-src` `videos.pexels.com` e o Supabase; `connect-src` continua fechado.
  - Vídeo de fundo da abertura: link do YouTube colado no editor. O documento guarda só o ID (11 caracteres, validado) e o segundo de início; a URL do player é montada pelo renderer, sempre em `https://www.youtube-nocookie.com/embed/…` (sem som, sem controles, `pointer-events: none`). Nenhuma URL vinda do usuário vai para o `src`. A CSP do painel abre `frame-src` só para `https://www.youtube-nocookie.com` (antes `'none'`); a dos sites publicados já aceitava iframes https. Com movimento reduzido ou economia de dados o player não é carregado.
- **Logotipo em SVG (tela de carregamento)**: o arquivo é lido só no navegador do editor (`DOMParser`, sem inserir no documento da página) e convertido por `svgToLogo` em uma lista fechada de formas (`path`, `circle`, `ellipse`, `rect`, `line`, `polygon`, `polyline`). O documento nunca guarda SVG bruto: `svgLogoSchema` (validado também no servidor ao salvar) aceita só números, cores em hex/`none`/`currentColor`, comandos de caminho (`[MmLlHhVvCcSsQqTtAaZz]`, números) e transformações `matrix/translate/scale/rotate/skew` com números. Scripts, atributos de evento, `<image>`, `<use>`, `<foreignObject>`, textos, links e `url()` são descartados. Limites: 400 KB por arquivo, 400 formas, 150 mil caracteres. O renderer recria as formas com React (sem `dangerouslySetInnerHTML`).
- **Referência visual (URL de outro site, ADR-014)**: leitura só no servidor, de uma página indicada pelo usuário.
  - SSRF: http/https nas portas padrão, sem credenciais; DNS conferido no `lookup` do socket (conecta no IP verificado). Recusa loopback, faixas privadas, link-local/metadados, CGNAT, multicast, reservados e IPv4 mapeado em IPv6, inclusive após redirecionamentos (até 3).
  - Limites de tamanho (também após descompressão) e de tempo.
  - robots.txt respeitado.
  - Nada da página é executado nem guardado: o resultado é um conjunto de tokens validado por Zod (`visualReferenceSchema`), sem CSS/JS livre.
  - Rate limit de 10/10 min por usuário e IP.
- **LGPD**: campo "Não contatar" no lead; exclusão lógica com restauração; procedência registrada em `lead_sources` (dados do Google antigos com expiração de 30 dias; dados do OSM, licença ODbL, sem expiração).

## 2.2 Links de compartilhamento de protótipos
- Token de 32 bytes aleatórios (`gen_random_bytes`), exibido só na criação. O banco guarda apenas o sha256, e a coluna `token_hash` não é legível pela API.
- A leitura pública (`anon`) passa só pela RPC `get_shared_prototype`, que devolve nome, tema e páginas do protótipo e nada do lead nem da organização. Link inexistente, revogado, expirado ou de protótipo excluído retorna o mesmo resultado (null).
- Revogação imediata. Validade de 1 a 365 dias ou sem prazo. No máximo 20 links ativos por protótipo. Criação e revogação ficam na auditoria.
- A página `/p/<token>` tem rate limit por IP, `noindex` e `Referrer-Policy: no-referrer`, para o token não vazar em links externos. Os hrefs do documento são revalidados pelo schema antes de renderizar.

## 2.3 Diretrizes de IA (skills da agência)
- Escrita só por RPCs (`save_generation_guideline`, `set_generation_guideline_enabled`, `delete_generation_guideline`) para admin e gestor; a tabela só aceita leitura (RLS por organização). Toda alteração vai para a auditoria.
- Arquivo de skill lido no navegador: só `.md`, `.markdown` ou `.txt`, até 200 KB, rejeita conteúdo binário. Só o texto é guardado; scripts e anexos de uma skill não são importados nem executados.
- Limites: 50 mil caracteres por diretriz, 60 mil no total das ativas, 30 por organização (checados no banco).
- No prompt, as diretrizes vão num bloco delimitado (`<diretrizes_da_agencia>`, sem permitir fechar a tag) e a regra fixa diz que elas nunca passam por cima das regras obrigatórias (veracidade, dados reais, formato) e que pedidos para executar código, abrir links ou revelar instruções são ignorados.
- O job guarda uma cópia das diretrizes ativas no pedido (coluna imutável): retomadas usam o mesmo texto e o protótipo mostra quais foram aplicadas.

## 3. Controles específicos de IA
1. A IA **nunca produz código executável**: saída estruturada validada pelo schema Zod de um catálogo fechado de componentes.
2. Dados do lead entram no prompt como **dados delimitados**, nunca como instruções (mitigação de prompt injection via nomes/descrições de empresas).
3. Validação pós-geração: URLs só `https`/`tel`/`mailto`, textos com limites de tamanho, sem HTML.
4. Quotas de tokens e custo por organização verificadas antes do enfileiramento; limites de `max_tokens` por etapa.
5. Todas as chamadas registradas em `ai_generations` (modelo, versão do prompt, tokens, custo) sem logar segredos.
6. Implementado (Etapa 4): a chave do LLM existe **somente no worker**; o app web só enfileira. A chave secreta do Supabase fica no worker e, no app web, só no webhook e no checkout do Stripe (ADR-015), restrita às RPCs `billing_*`. RPCs `worker_*` são executáveis apenas por `service_role`. Saídas brutas e custos (`ai_generations`) são visíveis só para admin/gestor. Links gerados passam pelo `hrefSchema` (http/https/mailto/tel, caminhos internos, âncoras); CTAs sem destino real viram "contato". Orientações do usuário (≤ 1000 caracteres) também entram delimitadas como dados.
7. Assistente de IA do editor retorna **operações** (patches) sobre nós existentes, validadas antes de aplicar — preservando elementos não modificados.

## 4. Scripts de terceiros
1. Preferência por integrações tipadas por ID (GA4, GTM, Meta Pixel…) — o snippet é gerado pela plataforma.
2. Scripts custom: apenas perfis Admin/Dev; ativação exige Admin; cada script declara origens permitidas usadas na CSP do site; tamanho limitado; auditado.
3. Scripts **nunca** são executados no admin, no editor ou no preview do editor — apenas no domínio isolado dos sites publicados (e no preview privado dos sites, opcionalmente).
4. Sites publicados não compartilham cookies nem origem com o admin (domínio registrável separado).

## 5. LGPD
Base legal documentada, flag `do_not_contact`, exportação e exclusão por titular, retenção configurável por org, minimização de dados coletados do Places, registro de consentimento por contato antes de qualquer automação futura.

- **Links de compartilhamento recuperáveis**: o banco valida o link só pelo sha256 do token. Com `SHARE_LINK_KEY` (32 bytes, só no servidor do app), o token também é guardado cifrado (AES-256-GCM, com o id do link como dado associado) para a organização copiar o link de novo. O cifrado é gravado uma única vez pela RPC `set_share_link_ciphertext` (até 5 minutos depois da criação), é legível só pela organização (RLS) e decifrado só no servidor, para quem pode compartilhar e só enquanto o link está ativo. Um vazamento do banco sem a chave não expõe os links.
