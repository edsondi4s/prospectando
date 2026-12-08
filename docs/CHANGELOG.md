# Registro de etapas

## Etapa 1 — Análise e arquitetura (2026-12-02)
- Repositório inspecionado: vazio (greenfield), sem dependências herdadas.
- Definidos: arquitetura de 3 apps (`web`, `sites`, `worker`) + pacotes compartilhados; modelo de dados multi-tenant com RLS; matriz RBAC; controles de segurança; estratégia de IA, filas, editor e publicação; riscos (Places ToS, LGPD, Instagram, WhatsApp opt-in, SSRF, XSS).
- Pendências para iniciar a Etapa 2: validação de ADR-006 (editor) e ADR-008 (hospedagem); projeto Supabase de desenvolvimento; provedor SMTP.

## Etapa 2 — Fundação (2026-12-02)
Decisões da Etapa 1 aprovadas: editor próprio (ADR-006), Vercel + Railway + Supabase (ADR-008), Anthropic como provedor inicial de IA, chaves da plataforma com quotas por organização.

**Implementado**
- Monorepo pnpm + Turborepo, TypeScript estrito, ESLint (sem `any`).
- `packages/ui`: tokens (claro/escuro, contraste AA verificado), Button, Input, Field, Card, Badge, Alert, Dialog, DropdownMenu, Switch, Table, Tooltip, Avatar, Toaster etc.
- `packages/security`: matriz RBAC, rate limiting em Redis (janela deslizante atômica, fail-closed em produção), `safeRedirectPath`.
- `packages/observability`: logger pino com redação de segredos. `packages/db`: tipos e mapeamento de erros.
- Banco: `organizations`, `profiles`, `organization_members`, `organization_invitations`, `audit_logs`; RLS forçada; FKs anti-IDOR; invariante "≥1 admin"; MFA por organização aplicado nas políticas; RPCs transacionais com auditoria; gestão de sessões.
- App web (Next.js 16): proxy com renovação de sessão, CSP com nonce, `noindex` no painel, desvio para MFA pendente; cadastro, verificação, login, recuperação/redefinição de senha, MFA (cadastro, desafio, remoção), sessões (listar/encerrar), perfil, onboarding, organizações, membros, convites (e-mail via Resend ou link manual), papéis, auditoria paginada, exclusão/saída de organização; tela explícita de "configuração necessária".
- CI: lint, typecheck, unitários, build, e2e público, pgTAP, e2e completo com Supabase local.

**Verificado localmente**
- 49 testes pgTAP (RLS, RBAC, MFA, convites, auditoria append-only, sessões, cascata).
- 54 testes unitários. 27 e2e públicos (desktop e mobile), incluindo axe WCAG 2.1 AA nos temas claro e escuro.
- Lighthouse da landing (mobile): Performance 96–98, Acessibilidade 100, Boas práticas 100, SEO 100. LCP com throttling real (DevTools): 1,6 s. A estimativa simulada (Lantern) indica 2,5–2,9 s, embora o LCP observado ocorra em 0,1 s. Monitorar com dados de campo (Web Vitals) na Etapa 7.

**Não verificado neste ambiente (sem Docker)**
- `e2e/full/organization-lifecycle.spec.ts` e a aplicação das migrations sobre o schema `auth` real do Supabase: executados apenas pelo job `e2e-full` do CI.

**Pendências registradas**
- Páginas de Termos de Uso e Política de Privacidade (conteúdo jurídico) — o cadastro já exige o aceite.
- Troca de e-mail da conta e upload de avatar.
- Tipos do banco gerados automaticamente (`supabase gen types`) no CI.
- Sentry (aguarda DSN).

**Dependências da Etapa 3**: projeto Supabase de desenvolvimento, Redis gerenciado (TCP), chaves Google Places API (New) + Maps JavaScript API (restrita por referrer).

## Etapa 3 — Módulos operacionais (2026-12-02)
**Implementado**: ver [stages/ETAPA-3.md](stages/ETAPA-3.md) §6 — leads, página do lead, kanban, prospecção via Google Places, dashboard, renomeação de estágios.

**Decisão revista**: cache Redis de resultados do Places removido (termos do Google proíbem armazenar o conteúdo além de `place_id`); o custo é controlado por quota.

**Verificado localmente**
- 86 testes pgTAP (37 novos: isolamento, RBAC por papel, kanban, append-only, importação/dedupe, quota, métricas).
- Testes unitários: 13 (`packages/core`) + 23 (web) + demais pacotes; lint e typecheck limpos em 18 tarefas do Turbo; build de produção.
- 27 e2e públicos sem regressão.

**CI**
- Job `e2e-full` corrigido: compatibilidade com Supabase CLI 3.x (`[local_smtp]`, versão fixada), serviço Redis (o rate limit é fail-closed em produção), espera de conclusão do login nos helpers, impressão do contexto de falha.
- Novo e2e `e2e/full/leads-pipeline.spec.ts` (lead manual → nota/tag → estágio → kanban → dashboard → prospecção "não configurada", com axe).

**Bug corrigido (encontrado pelo e2e completo)**
- O cliente Redis do rate limiting usava `enableOfflineQueue: false`: comandos emitidos antes de a conexão concluir falhavam e, por ser fail-closed, **as primeiras requisições após cada cold start eram bloqueadas** com "Muitas tentativas" (ex.: cadastro). Agora usa fila offline com `connectTimeout` 2 s e `commandTimeout` 1 s, mantendo falha rápida se o Redis estiver fora. Teste de integração com Redis real (`rate-limit.redis.test.ts`, serviço Redis no job `quality`) e teste de falha rápida sem Redis.

- `pipeline_cards` sem restrição única em `(organization_id, lead_id)`: o PostgREST tratava o embedding do cartão como lista, e a página do lead não exibia o estágio. Corrigido na migration `20261203000300` (+1 teste pgTAP, 87 no total).

**Supabase hospedado (`leadstudio-dev`)**
- Projeto criado (us-east-1) e as 8 migrations aplicadas; histórico de versões alinhado aos arquivos do repositório (`supabase db push` reconhece o estado).
- Advisors: segurança sem achados além do esperado (RPCs SECURITY DEFINER executáveis por `authenticated`, todas validam papel/MFA internamente; nada executável por `anon`; RLS em 17/17 tabelas). Desempenho: 8 políticas reavaliavam `auth.uid()` por linha → migration `20261203000400_rls_initplan` usa `(select auth.uid())`. Itens INFO (FKs para `auth.users` sem índice, índices ainda não usados) aceitos por ora.
- e2e completo: seletor ambíguo "Leads ativos" no teste do dashboard corrigido.

**Pendências**
- Verificar a prospecção com chave real do Google (busca, paginação, importação).
- UI de múltiplos contatos (`lead_contacts`); notificações de lembretes (Etapa 4).

## Correção: busca OSM estourando o tempo (2026-12-02)
- Primeiro teste real (no computador do usuário): "padaria" num raio de 2 km retornou "A busca demorou demais". Causa: a busca pelo nome usava uma regex como primeiro filtro, e o Overpass varria o índice global de nomes.
- A consulta agora usa filtros exatos e indexados para nichos do catálogo (`["shop"="bakery"]`). A busca pelo nome só roda para termos fora do catálogo, restrita a estabelecimentos da área. A saída usa `qt`, que é mais barata.
- Fallback entre instâncias públicas do Overpass quando uma está sobrecarregada.
- 26 testes em `core`. Ainda falta confirmar com dados reais no computador do usuário (o ambiente de nuvem continua bloqueado pelos servidores do OSM).

## Prospecção com OpenStreetMap (2026-12-02)
- **Busca de empresas sem chave e sem custo**: o Google Places foi substituído por dados abertos do OpenStreetMap: Overpass para os estabelecimentos e Nominatim para a região digitada (`packages/core/src/osm.ts`). Catálogo com ~50 nichos em português mapeados para tags do OSM, mais busca pelo nome sem acento.
- Região por texto (bairro/cidade; estados são recusados) ou clique no mapa com raio de 1 a 50 km. Até 100 resultados por busca, os mais promissores primeiro. Os resultados voltam ao mapa como pontos (roxos = sem website).
- Removidos: `packages/core/src/places.ts`, `GOOGLE_PLACES_API_KEY`, `PLACES_COST_MICROS_PER_REQUEST`, o filtro de avaliação e a paginação. Novas variáveis opcionais: `OVERPASS_URL`, `NOMINATIM_URL`.
- Pontuação **v2**: sem site 50 / só rede social 35, telefone 25, e-mail 15, endereço 10. Cadastro e edição manual usam o mesmo cálculo.
- Banco (`20261205000100_osm_provider.sql`, `20261205000200_osm_prospecting.sql`, já aplicadas no projeto hospedado): provedor `openstreetmap`, uso `osm.search` (custo 0), deduplicação por id externo de qualquer provedor, importação de e-mail válido, procedência sem expiração.
- Uso justo: Nominatim com 1 req/s por processo e cache de 24 h; Overpass com timeout e limites; User-Agent identificando o app; atribuição ODbL no mapa e na lista.
- Página do lead: link "Ver no OpenStreetMap" quando há coordenadas.
- Verificado: 24 testes em `core` (catálogo, escape da consulta, parse, throttle, erros), 23 no web, pgTAP 146 (8 novos), typecheck/lint de todo o monorepo, build; mapa com pontos e escape de nomes testados no navegador.
- **Não verificado com dados reais**: Overpass e Nominatim falharam do lado deles neste ambiente (503 e conexões encerradas). Testar no computador local.

## Mapa sem chave (2026-12-02)
- Prospecção: Google Maps JS substituído por **Leaflet 1.9.4 + OpenStreetMap**, sem chave de API. O mapa fica sempre visível e serve só para escolher centro e raio; botão "Usar o centro do mapa" para uso por teclado.
- Resultados do Places deixam de ser exibidos no mapa (os termos do Google proíbem em mapas de terceiros) e aparecem apenas na lista. ADR-011 revisada.
- Removidos `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`, `@types/google.maps` e a integração "Google Maps" do painel.
- CSP: na rota de prospecção libera só `img-src https://tile.openstreetmap.org` (nenhum script ou conexão de terceiros).
- Verificado: typecheck, lint, 23 testes unitários, build; clique, círculo de raio e botão testados no navegador. Os tiles não carregam no ambiente de CI/sandbox (rede bloqueada); verificar visualmente em máquina local.

## Etapa 4 — IA (2026-12-02)
**Implementado**: ver [stages/ETAPA-4.md](stages/ETAPA-4.md) — `packages/site-schema` (SiteDocument v1, catálogo fechado, contraste, auditoria SEO/a11y), `packages/ai` (interface de provedor, adaptador Anthropic com saída estruturada, esforço por etapa e fallback de recusa no servidor, prompts versionados com hash, custo por chamada, reparo), `packages/queue` (BullMQ + heartbeat), `apps/worker` (pipeline de 10 etapas com checkpoints, retomada, heartbeat, reconciliador), web (gerar site, progresso em tempo real, cancelar/tentar novamente, orçamento, lista e detalhe de protótipos com versões).

**Banco**: migration `20261204000100_ai_generation.sql` (+51 testes pgTAP, 138 no total). Aplicada ao `leadstudio-dev` (versão alinhada; `generation_jobs` no Realtime). Advisors: nenhuma RPC `worker_*` executável por `authenticated`/`anon`; avisos restantes iguais aos da Etapa 3 (RPCs de usuário com validação interna; INFOs de índices).

**Bug corrigido**: excluir um usuário era bloqueado pelos triggers de imutabilidade (`created_by`/`author_id`) e append-only (`actor_id`/`user_id`) que impediam o `on delete set null`. Agora a autoria é anonimizada e qualquer outra alteração segue proibida (coberto por pgTAP).

**Verificado localmente**: lint/typecheck/test em 10 pacotes; build de produção do web e do worker; worker executado (heartbeat, reconciliador, encerramento). Provedor falso apenas nos testes.

**Não verificado**: geração real (requer `ANTHROPIC_API_KEY` no worker); e2e completo roda no CI.

**Dependências da Etapa 5**: worker implantado com a chave da Anthropic e a chave secreta do Supabase; geração real validada.

## Prospecção: sugestão de nichos e autocomplete de região (2026-12-02)
- **Nichos**: catálogo movido para `packages/core/src/niches.ts` (seguro no navegador). O campo sugere os nichos do catálogo enquanto se digita, exibe chips com os 10 mais procurados e informa se o termo foi reconhecido (busca por categoria) ou é livre (busca pelo nome).
- **Região com autocomplete** (combobox acessível, teclado e leitor de tela):
  - Cidades e estados pela API de localidades do **IBGE**, sem chave. A lista de municípios é baixada uma vez por processo, fica 24 h em memória e a busca é local. Se o IBGE falhar, os estados continuam disponíveis.
  - **CEP** pelo **ViaCEP**: o bairro é localizado no Nominatim e vira o centro de uma busca com raio de 2 km. Se o bairro não for encontrado, busca na cidade do CEP.
  - O Nominatim não é usado no autocomplete, porque a política da OSMF proíbe.
- **Cidade escolhida na lista**: busca dentro do limite oficial do município no OSM (`IBGE:GEOCODIGO`), o que vale também para municípios grandes que antes eram recusados como "região muito ampla". Se o município não tiver esse limite no OSM, a busca volta para a geocodificação pelo nome.
- **Estado inteiro**: busca pelo limite `ISO3166-2` (ex.: `BR-SP`). Exige um nicho do catálogo (busca por nome no estado inteiro seria pesada demais) e tem timeout de 90 s.
- Novo rate limit `autocomplete` (120/min por usuário). Texto livre (bairro + cidade) continua funcionando como antes.
- Verificado:
  - 38 testes em `core`.
  - Typecheck e lint.
  - IBGE e ViaCEP consultados com dados reais neste ambiente.
  - Layout conferido no navegador.
  - e2e completo ganhou passos para os chips, para a seleção de estado e para o CEP incompleto.
- Não verificado aqui: a consulta Overpass por limite administrativo, porque o Overpass está bloqueado neste ambiente.

## Geração de protótipos: diagnóstico e execução local (2026-12-02)
- `pnpm worker:diagnose`: confere as variáveis do worker, o Redis (incluindo a versão), a chave secreta do Supabase (com uma RPC só de leitura) e a chave e o modelo da Anthropic. Não altera dados nem imprime chaves, e cada falha vem com a correção sugerida.
- `pnpm worker:diagnose --gerar-teste`: executa o pipeline real de 10 etapas com um lead de exemplo, sem gravar no banco. Mostra o custo de cada chamada e salva o `SiteDocument` em `apps/worker/generation-test.json`.
- Novo guia [GERACAO-LOCAL.md](GERACAO-LOCAL.md) com Redis no Windows (Memurai, Docker ou WSL), chaves, diagnóstico e execução.
- Verificado neste ambiente: os caminhos de erro do diagnóstico (Redis inacessível, chave da Anthropic inválida com 401 real, variáveis ausentes).
- **Não verificado**: a geração real. Não há como guardar aqui uma chave da Anthropic como segredo de rede; o teste deve ser feito no computador local com `--gerar-teste`.

## Correção: busca por região e mapa (2026-12-02)
- **"A busca demorou demais" em raios pequenos**: a falta de resposta do servidor público era tratada como "consulta pesada".
  - A mensagem agora separa os dois casos. "Servidores sobrecarregados" aparece quando a instância não responde. "Reduza a área" aparece só quando o Overpass avisa que a consulta é pesada.
  - A busca por raio usa uma caixa (filtro indexado) no lugar de `around:` e recorta pela distância no servidor.
  - A mesma consulta fica em cache por 10 min.
  - Uma instância que falha vai para o fim da fila por 3 min. Timeout por instância: 25 s.
- **Quota**: buscas que falham no OSM deixaram de contar (migration `20261206000100_osm_failed_search_quota.sql`, aplicada no projeto hospedado). O registro de uso continua só de inclusão.
- **Mapa não mudava ao escolher a região**: cidade ou estado escolhido agora é localizado e o contorno oficial aparece no mapa. CEP mostra o círculo de 2 km. Região digitada mostra a área consultada após a busca. Clicar no mapa troca a região pelo círculo.
- Verificado:
  - 42 testes em `core`.
  - 148 pgTAP (2 novos).
  - Typecheck e lint.
- **Não verificado aqui**: Overpass e Nominatim reais, porque estão bloqueados neste ambiente.

## Prospecção sem mapa e com quantidade de leads (2026-12-02)
- Mapa removido da prospecção por enquanto, por causa da instabilidade dos servidores públicos do OpenStreetMap. Também saíram o raio e o clique no mapa, a dependência Leaflet e a liberação de `tile.openstreetmap.org` na CSP.
- A busca usa nicho, região (cidade ou estado da lista, CEP ou bairro + cidade) e **quantidade de leads** (10, 20, 50 ou 100; padrão 20).
- O CEP busca num raio fixo de 2 km em torno do bairro.
- A quantidade também reduz a carga: o Overpass recebe só 4× o número pedido (mín. 40, máx. 400), em vez de sempre 400.
- Verificado:
  - 43 testes em `core`.
  - Testes do web.
  - Typecheck, lint e build.
  - Formulário conferido no navegador.
  - O e2e confere que o mapa não aparece e que o campo de quantidade funciona.

## Correção: "servidores sobrecarregados" em buscas pequenas (2026-12-02)
- Causa: o cliente esperava 25 s, o mesmo limite pedido ao Overpass, e desistia enquanto a consulta ainda estava na fila do servidor público.
- Agora a consulta pede 20 s e o cliente espera 35 s. Para cidade são 40 s e 55 s; para estado, 90 s e 105 s.
- Se uma instância não responder em 6 s, a próxima começa em paralelo. A primeira resposta válida vence e as outras são canceladas.
- O log de erro passa a trazer cada tentativa: instância, código, status HTTP e tempo.
- Verificado: 45 testes em `core`, com disparo paralelo (relógio simulado) e registro das tentativas.
- Não verificado aqui: o Overpass real, que está bloqueado neste ambiente.

## Geração de sites: diretrizes de design e escrita (2026-12-02)
- Os princípios das skills de design (direção de arte, tipografia e escrita para interfaces) foram incorporados ao gerador, reescritos com palavras próprias em `packages/ai/src/prompts/design.ts`.
- Novos prompts v2, já ativos:
  - `visual_identity`: conceito tirado do negócio, revisão contra padrões genéricos e sugestão de fontes por segmento.
  - `page_structure`: hero com o que é mais característico do negócio, home com 3 a 7 seções e sem seções redundantes.
  - `copywriting`: botões que dizem o que acontece, caixa normal e sem enfeites de template.
  - As versões v1 continuam no repositório. O `prompt_hash` registra qual versão gerou cada site.
- Verificações automáticas com reparo (até 2 tentativas):
  - fontes diferentes da mesma categoria;
  - creme com terracota ou fundo quase preto com neon, a menos que as instruções do usuário peçam;
  - botões vagos ("Saiba mais", "Enviar"), títulos em caixa alta, setas, ponto médio e rótulos "palavra — fragmento".
- A auditoria do site (`site-schema`) passa a mostrar avisos de escrita (`copy.*`) em títulos e botões.
- Verificado: testes de `site-schema` (12) e de `ai` (21), typecheck e lint.
- Não verificado aqui: a geração real com o Claude. Rode `pnpm worker:diagnose --gerar-teste` para comparar.

## Site por modelo pronto, sem IA (2026-12-02)
- No lead, **Criar site com modelo pronto** monta o protótipo na hora, sem chave de API, Redis, worker nem custo.
- O site usa só dados reais do lead: nome, telefone, e-mail, endereço, cidade e avaliação do Google, quando existirem.
- O resto vem de um modelo por segmento (12 segmentos mais um genérico): paleta, par de fontes, textos-base e serviços típicos do ramo.
  - Cada segmento tem duas variantes, escolhidas pelo nome do lead.
  - Os serviços listados são os comuns do ramo e devem ser revisados antes de mostrar ao cliente.
- Sem telefone, nenhum botão aponta para WhatsApp: todos levam à seção de contato.
- O documento é validado e auditado no servidor antes de ser gravado. Erros de auditoria bloqueiam.
- Banco:
  - nova RPC `create_template_prototype`, idempotente, que verifica papel e lead da organização e não roda com geração por IA em andamento;
  - coluna `generation_jobs.engine` (`ai` | `template`);
  - versão com motivo `template`.
- Com o worker de IA configurado, os dois botões aparecem. A IA continua sendo a opção sob medida.
- Verificado:
  - `site-schema`: 17 testes, todos os segmentos sem erros de schema nem de auditoria;
  - pgTAP: 162 testes, 14 novos;
  - typecheck e lint;
  - migration aplicada no leadstudio-dev.
- O e2e completo (criação real e página do protótipo) roda no CI.

## Correção: "resposta inesperada" do OpenStreetMap (2026-12-03)
- Causa: uma instância pública do Overpass sobrecarregada respondeu com uma página de erro (HTML) em vez de JSON. O cliente tratava isso como erro da consulta e encerrava a busca sem tentar as outras instâncias.
- Agora a página de erro é classificada (`busy`, `rate_limited` ou `invalid_response`) e a busca segue para a próxima instância. Só uma consulta inválida (HTTP 400) encerra a busca de imediato.
- Se todas as instâncias falharem, a mensagem pede para tentar de novo em alguns instantes.
- Verificado: 47 testes em `core`, 2 novos (página de erro com status 200 e classificação).

## Prospecção: busca e resultados lado a lado (2026-12-03)
- Em telas largas, o formulário de busca fica à esquerda, fixo ao rolar, e os resultados à direita. No celular, os resultados ficam abaixo da busca.
- Sem resultados, a área da direita mostra um espaço vazio com "Sem resultados":
  - antes da primeira busca, com a orientação de como buscar;
  - depois de uma busca sem empresas, com sugestões de outro nicho ou de uma região maior.
- Durante a busca aparece "Buscando empresas…".
- Verificado no navegador, em tela larga e no celular, sem rolagem horizontal. O e2e confere o estado vazio.

## Link do protótipo para o cliente (2026-12-03)
- Na página do protótipo, o cartão **Compartilhar com o cliente** cria um link público (`/p/<token>`), somente leitura e sem login. Validade de 7 dias, 30 dias (padrão) ou sem prazo.
- O link completo aparece uma vez, com botões de copiar e abrir. Depois, a lista mostra cada link com situação (ativo, expirado ou revogado), validade, quantas vezes foi aberto e quando. Cada link pode ser revogado.
- A primeira abertura vira atividade no lead ("o cliente abriu o protótipo").
- Página pública:
  - links que funcionam (WhatsApp, telefone, e-mail e seções);
  - ícones de verdade e títulos com a hierarquia correta;
  - selo discreto "Prévia do protótipo, ainda não publicada";
  - fora do Google, sem Referer e com limite de acessos por IP.
- Banco: tabela `prototype_share_links` (só o hash do token) e as RPCs `create_prototype_share_link`, `revoke_prototype_share_link` e `get_shared_prototype` (anon).
- Verificado:
  - pgTAP: 178 testes, 16 novos (anon, revogação, isolamento, contagem e atividade);
  - typecheck e lint;
  - modo público conferido no navegador, em tela larga e no celular, sem rolagem horizontal;
  - migration aplicada no leadstudio-dev.
- O e2e completo (criar link, abrir sem login, revogar) roda no CI.
- Limitação: as fontes do tema ainda não são carregadas. O texto usa a fonte padrão até a etapa de publicação.

## Diretrizes de IA: orientações e skills .md (2026-12-03)
- Nova página **Diretrizes de IA** (menu Organização). Admin e gestor criam diretrizes escrevendo o texto ou importando um arquivo de skill (`.md`, `.markdown`, `.txt`). Os demais papéis só leem.
- Ao importar, o cabeçalho da skill (`name`, `description`) preenche título e descrição, e o corpo vira o texto. Tudo aparece para revisão antes de salvar e continua editável. Só o texto é usado; scripts e anexos não são importados.
- Cada diretriz vale para todos os segmentos ou para segmentos escolhidos, e pode ser ativada ou desativada. A página mostra o total de caracteres ativos (limite de 60 mil).
- Geração por IA: as etapas de posicionamento, plano do site, estrutura, textos e identidade visual recebem as diretrizes que valem para o segmento do lead (novas versões de prompt: positioning v2, site_plan v2, page_structure v3, copywriting v3, visual_identity v3). As regras fixas continuam valendo acima delas. O site por modelo pronto não usa diretrizes.
- O pedido de geração copia as diretrizes ativas para o job. O protótipo mostra o cartão **Diretrizes aplicadas**, e o diálogo de geração informa quantas estão ativas.
- Banco: tabela `generation_guidelines`, RPCs de escrita com auditoria e limites, coluna `generation_jobs.guidelines`. `request_site_generation` e `worker_generation_context` atualizadas.
- Verificado:
  - pgTAP: 196 testes, 18 novos (papéis, limites, isolamento, cópia no job);
  - unitários do pacote de IA: 30 (parser de skill, filtro por segmento, injeção nas etapas certas, tag não fecha);
  - typecheck e lint;
  - tela conferida no navegador, incluindo importação de `.md`;
  - migration aplicada no leadstudio-dev.
- O e2e completo (importar skill, desativar, excluir, axe) roda no CI.

## OpenRouter como provedor de IA (2026-12-03)
- O worker aceita o **OpenRouter** além da Anthropic, para testar a geração sem custo com modelos gratuitos. Basta `OPENROUTER_API_KEY` no `apps/worker/.env.local`; o modelo padrão `openrouter/free` escolhe um modelo gratuito com suporte a resposta estruturada.
- Escolha do provedor: `AI_PROVIDER` ou, se vazio, Anthropic quando houver a chave dela, senão OpenRouter.
- Adaptador (`packages/ai/src/providers/openrouter.ts`): Chat Completions com `response_format: json_schema` e o schema também no system; limpa raciocínio exposto e cercas de código; nova tentativa com espera em 429/5xx; teto de tokens de saída configurável. A resposta continua passando pela validação e pelo reparo do pipeline.
- Custo: usa o custo informado pelo OpenRouter; modelos `:free` e `openrouter/free` custam zero e não consomem o orçamento de IA.
- `pnpm worker:diagnose` valida a chave e o modelo do OpenRouter e avisa sobre o limite diário de contas sem créditos.
- Verificado: unitários do adaptador com fetch falso (só nos testes) e da escolha do provedor; typecheck e lint. A chamada real ao OpenRouter não foi feita aqui, porque o ambiente da sessão bloqueia o domínio; ela é conferida pelo `pnpm worker:diagnose --gerar-teste` na sua máquina.

## Sites gerados seguem as escolhas visuais e as diretrizes (2026-12-03)
- Problema: o protótipo saía sempre com a mesma cara. O renderizador ignorava fontes, escala tipográfica, cantos e sombras escolhidos pela IA, e cada seção tinha um único layout. As diretrizes chegavam à IA, mas não havia como elas mudarem a aparência.
- Renderizador (`site-preview.tsx`):
  - aplica as 15 fontes do catálogo, auto-hospedadas via `@fontsource` (só o subconjunto latino; nada vem do Google);
  - escala tipográfica, raio de cantos em botões, cards, imagens e campos, sombras, e tamanhos responsivos dos títulos.
- Layout no tema (`theme.layout`, opcional): abertura (lado a lado, invertida, centralizada ou faixa), seção sobre, serviços (cards, lista ou linhas), estilo dos cards, cabeçalho (claro, escuro ou na cor da marca), títulos em maiúsculas e ritmo dos fundos. Documentos antigos usam o padrão.
- IA: identidade visual v4 escolhe o layout e traduz as diretrizes visuais da agência para tokens e layout, citando-as na justificativa. Saída sem layout é reparada.
- Modelo pronto: duas composições diferentes por segmento.
- A página do protótipo mostra o layout escolhido no cartão Identidade visual.
- Verificado: unitários (site-schema 23, IA 41), typecheck, lint e build; layouts conferidos no navegador com as fontes carregadas.
- Protótipos já gerados ganham fontes, cantos e sombras, mas o layout novo só aparece em uma nova geração.

## Sites premium: fotos e vídeos reais, hero imersivo e animações (2026-12-03)
- Problema: mesmo com fontes e layouts variados, o protótipo tinha cara de genérico. Todas as imagens eram placeholders tracejados e nada se mexia.
- Fotos e vídeos de banco licenciado, pela API oficial do **Pexels** (gratuita, uso comercial permitido, crédito ao autor). Basta `PEXELS_API_KEY`: no worker para a geração por IA e no web para o modelo pronto. Sem a chave, tudo continua funcionando com placeholders.
  - Cada imagem é buscada pela descrição escrita pela IA (em português) e completada por palavras-chave em inglês da identidade visual. As fotos não se repetem no site.
  - O documento só aceita URLs de `images.pexels.com` e `videos.pexels.com` (validado no schema). A CSP libera apenas esses dois hosts, para imagem e vídeo.
  - Falha na busca (chave inválida, limite, rede) nunca derruba a geração. As imagens que faltarem ficam como placeholder.
  - A chave fica só no servidor e no worker; o navegador recebe apenas as URLs públicas das fotos.
- Novo layout de abertura **immersive**: foto ou vídeo em tela cheia, camada escura, título grande em branco e um leve zoom de entrada. O vídeo é MP4 HD sem som e em loop, e não carrega para quem prefere menos movimento ou economia de dados. Sem mídia disponível, a abertura vira centralizada.
- Chamada final com foto de fundo e camada na cor da marca. Galeria em mosaico, com a primeira foto em destaque.
- Movimento:
  - blocos aparecem suavemente ao rolar, com atraso escalonado em cards, itens e perguntas;
  - cards e botões sobem levemente ao passar o mouse, e as fotos dão um zoom sutil;
  - no link público, o cabeçalho fica fixo com fundo desfocado.
  - Tudo respeita `prefers-reduced-motion`, e sem JavaScript o conteúdo aparece direto.
- Créditos: o nome do autor aparece sobre cada foto e no rodapé do hero; o site traz a linha "Fotos e vídeos: Pexels".
- IA: identidade visual **v5** (ativa) inclui o hero imersivo e o campo `imagery` (palavras-chave e busca do vídeo, em inglês). O texto da v4 foi congelado com as opções antigas.
- Modelo pronto: a segunda composição usa o hero imersivo quando houver fotos.
- `pnpm worker:diagnose` confere a chave do Pexels e a geração de teste já busca as fotos.
- Verificado:
  - unitários: site-schema 28, IA 50, web 23, worker 12; o cliente do Pexels foi testado com fetch falso (só nos testes);
  - typecheck e lint de todo o monorepo;
  - visual conferido no navegador: hero imersivo, foto no "Sobre", chamada com foto de fundo, revelação ao rolar e crédito.
  - O ambiente desta sessão bloqueia os domínios do Pexels. Por isso, no screenshot as fotos foram imagens locais servidas pelo Playwright, e a chamada real à API é conferida com `pnpm worker:diagnose` na sua máquina.
- Protótipos já gerados não mudam: as fotos e o hero imersivo aparecem nas próximas gerações.

## Escolha do modelo do OpenRouter e diagnóstico da geração (2026-12-03)
- **Escolha do modelo:** com o OpenRouter no worker, o diálogo "Gerar site com IA" mostra o campo **Modelo de IA**. As opções são:
  - recomendados para sites, gratuitos e pagos (com preço por milhão de tokens);
  - "Outro", para digitar o id do modelo;
  - "Padrão do worker" (`OPENROUTER_MODEL`).
  A última escolha fica lembrada no navegador.
- A lista vem do catálogo público do OpenRouter (`/api/v1/models`, sem chave), lida no servidor com cache de 1 hora. Só entram modelos de texto que aceitam resposta estruturada.
  - Recomendados: o modelo mais novo de cada família que existir no momento (Claude Sonnet, Gemini Flash, GPT mini, DeepSeek) e o gratuito com maior contexto.
  - Sem acesso ao catálogo, o campo aceita o id digitado.
- O modelo escolhido vai no pedido (`generation_jobs.input.model`) e é validado no app e no worker. O worker cria o provedor daquele modelo com a mesma chave, e "Tentar novamente" reaproveita o mesmo modelo. O painel mostra o modelo usado.
- **Por que a IA não aparece:** quando a geração com IA está indisponível, admin e gestor veem o motivo e como resolver:
  - `REDIS_URL` ausente no web;
  - Redis desligado;
  - worker parado;
  - worker sem chave de IA;
  - chave colocada por engano em `apps/web/.env.local` (ela só é lida pelo worker).
- **Falhas mais claras:** a mensagem de erro do job agora traz o detalhe do provedor, como modelo inexistente, falta de créditos ou etapa que não produziu JSON válido. Em falhas de formato, sugere trocar de modelo. Chaves nunca aparecem.
- O heartbeat do worker informa o provedor e o modelo padrão.
- Verificado:
  - unitários com fetch falso (só nos testes): web 27, worker 15, queue;
  - typecheck e lint;
  - e2e atualizado.
  - O catálogo real do OpenRouter não foi acessado aqui (domínio bloqueado nesta sessão).


## Geração mais tolerante e nova tentativa com outro modelo (2026-12-03)
- **Correção automática de erros mecânicos** antes de validar cada etapa (sem inventar conteúdo):
  - texto acima do limite é cortado no último espaço; lista com itens demais fica com os primeiros;
  - chaves fora do formato são removidas;
  - JSON com BOM ou vírgula sobrando antes de `}`/`]` é aceito.
- **Última tentativa com ressalvas:** se o formato está certo e só restam regras de estilo da etapa (ex.: título de SEO curto), a saída é aceita e as ressalvas ficam registradas em `ai_generations.validation_errors` com o prefixo "(aceito)". O checkpoint é reaproveitado ao retomar.
- A mensagem de falha de formato agora lista os primeiros problemas encontrados.
- **"Tentar com outro modelo"** (job de IA com falha ou cancelado, worker no OpenRouter): escolhe outro modelo e retoma da última etapa concluída.
  - Migration `20261210000100_retry_generation_model`: `retry_generation(p_job, p_model)` valida o id, grava o modelo em `input.model` e registra na auditoria. `p_model` vazio volta ao padrão do worker; ausente mantém o modelo do job.
- Verificado: pgTAP (204), unitários (ai 53, worker 15, web 27), typecheck e lint. Chamada real a modelos do OpenRouter não testada aqui (domínio bloqueado nesta sessão).

## Google Gemini gratuito como provedor de IA (2026-12-03)
- Novo provedor **Gemini** no worker (API REST `generateContent` do Google AI Studio). A chave é gratuita e não exige cartão. Variáveis: `GEMINI_API_KEY`, `GEMINI_MODEL` (padrão `gemini-flash-latest`), `GEMINI_MAX_TOKENS`, `GEMINI_TIER`.
- Resposta estruturada com `responseMimeType: application/json` e `responseJsonSchema`. O schema é reduzido às palavras-chave aceitas pelo Gemini; se o modelo recusar o schema, repete pedindo só JSON. Limites por minuto respeitam o `retryDelay` do Google. Cota do dia esgotada não é repetida.
- Com várias chaves, o padrão segue a ordem Anthropic, Gemini, OpenRouter. Com Gemini e OpenRouter, os dois aparecem na escolha de modelo: Gemini como `gemini/<modelo>` (Flash e Flash-Lite no topo, gratuitos).
- O heartbeat informa os provedores que aceitam escolha de modelo (`choosable`); o app valida o modelo contra eles.
- `pnpm worker:diagnose` confere a chave e o modelo do Gemini.
- Verificado: unitários com fetch falso (ai, worker, queue, web), typecheck e lint. Chamada real ao Gemini não testada aqui: sem chave nesta sessão.

## Sites com visual premium e responsivo (2026-12-03)
Vale para o modelo pronto e para os sites gerados por IA (mesmo compositor e renderer). Princípios tirados de análises públicas de design (DESIGN.md do getdesign.md, só como referência, sem copiar marcas): tipografia display grande, coluna contida com respiro, grades com linhas finas e índices numerados, faixas escuras de contraste e fotografia em destaque.
- **Hero:** título display fluido (até 72 px), rótulo com traço, parágrafo de abertura, botão principal com seta e botão "Ver contatos". O hero imersivo alinha o texto à coluna, como capa de revista. A avaliação do Google só aparece se vier dos dados do lead.
- **Seções:** abertura editorial (rótulo, título e introdução lado a lado), cards numerados (01, 02…) com ícone em tom da marca e elevação suave, perguntas frequentes em duas colunas com divisórias, chamada final em duas colunas.
- **Contato:** cartão com telefone, WhatsApp, e-mail e endereço (com ícones e links), e botões "Falar no WhatsApp" e "Ligar agora".
- **Cabeçalho:** monograma, links com sublinhado animado, efeito de vidro e **menu no celular** (sem JavaScript).
- **Rodapé:** faixa escura em três colunas (marca, navegação e contato) e "Voltar ao topo".
- **Sem fotos** (sem `PEXELS_API_KEY`): placeholders em degradê com as cores da marca, no lugar da caixa tracejada.
- Schema: `text.variant` opcional (`eyebrow`, `lead`, `stat`, `label`); documentos antigos continuam válidos.
- Verificado: unitários (auditoria sem problemas nos modelos prontos), typecheck, lint e axe WCAG 2.1 AA sem violações em 4 segmentos, com e sem fotos, em desktop e celular. Capturas em `docs/screenshots/site-premium-*.png`.

## Painel com o design Resolutai (2026-12-03)
- Novo `DESIGN.md` na raiz, baseado no DESIGN.md "Resolutai" (DesignMD): canvas `#0E0F11`, superfícies `#1D1D20`, acento lima `#C5FF3D`; tema claro derivado com lima escurecido (`#4F7000`) para contraste AA.
- Tokens de `packages/ui/src/styles.css` reescritos (cores, raios 8/12/16/24px). Botões em pílula; avatar, seletor de organização, logo e favicon em lima.
- Tipografia: Poppins (interface) + Newsreader (títulos, `font-display`), auto-hospedadas. Newsreader substitui a Sentient do original, sem distribuição em pacote.
- Sites gerados para leads não mudam (têm temas próprios).
- Verificado: typecheck, lint, testes; axe com 0 violações em `/`, `/login`, `/signup` e página de componentes, tema escuro e claro, 1280px e 390px. Prints em `docs/screenshots/painel-resolutai-*.png`.

## Excluir lead e editor avançado do site (2026-12-03)
**Excluir lead** (commit anterior): "Excluir definitivamente" no lead (Admin/Gerente) apaga o lead, os sites dele (versões, páginas, scripts, gerações) e as imagens enviadas no Storage. "Mover para a lixeira" continua disponível.

**Editor** em `/o/{org}/prototypes/{id}/edit` (Admin, Gerente, Desenvolvedor):
- **Seções:** adicionar, mover, duplicar, excluir, com desfazer/refazer (Ctrl+Z, Ctrl+Shift+Z). Clique na pré-visualização seleciona a seção.
- **Modelos por seção (templates):**
  - Abertura: 6 modelos. Sobre: 4. Serviços e Diferenciais: 5 cada.
  - Galeria: 3. Perguntas: 3. Chamada: 3. Contato: 3.
  - Cada modelo aparece em miniatura real, com o tema do site. Trocar o modelo mantém o texto e as fotos.
- **Conteúdo:** formulário por tipo de seção, validado pelo mesmo schema da geração. Seções antigas (sem origem) são editadas elemento a elemento.
- **Imagens:** envio próprio, banco de fotos (Pexels, chave só no servidor) e biblioteca das imagens já enviadas.
  - O envio reduz para até 2000 px e converte para WebP no navegador.
  - O arquivo vai para o bucket `site-assets`, com escrita restrita por organização.
- **Tema:** 10 papéis de cor (com verificação e correção de contraste), fontes de títulos e textos, escala, cantos, respiro, sombras, cabeçalho, cards e ritmo dos fundos.
- **Negócio:** nome, telefone, e-mail e endereço. Mudanças remontam botões de WhatsApp e ligação, contatos e rodapé.
- **Responsividade:** pré-visualização em computador, tablet e celular. Cada seção pode ser ocultada no celular/tablet ou no computador; no editor, a seção oculta aparece esmaecida.
- **SEO:** análise com nota e "Corrigir automaticamente", que é determinístico e não inventa fatos:
  - título e descrição a partir dos dados reais;
  - H1 único;
  - texto alternativo nas imagens.
  - Também: prévia no Google, `noindex` por página ou no site, imagem de compartilhamento, verificação do Search Console e JSON-LD LocalBusiness com os dados reais.
- **Velocidade:** análise com nota (prioridade do LCP, imagens grandes, animações, vídeo, tamanho da página).
  - "Otimizar automaticamente" ajusta a prioridade das imagens e o excesso de animações.
  - Opções: desligar animações; trocar o vídeo da abertura pela foto. Valem também no link compartilhado.
- **Pixels e scripts:**
  - GA4, GTM, Google Ads, Meta Pixel, TikTok Pixel, Clarity e Hotjar recebem só o ID; o código oficial é gerado pela plataforma.
  - Scripts personalizados exigem origens https declaradas e nascem desativados. Só o Admin ativa, e qualquer alteração exige nova aprovação.
  - Pixels e scripts **não rodam** no painel, no editor nem no link compartilhado. Rodarão só no site publicado, em domínio isolado (Etapa 6, ainda não implementada).
- **Salvamento:**
  - automático após 2,5 s de pausa, com controle de revisão: se outra aba ou pessoa salvou antes, nada é sobrescrito e o editor pede para recarregar;
  - "Criar versão" guarda um snapshot no histórico.

Migrations: `20261211000100_lead_delete_editor`, `20261212000100_shared_prototype_performance` e `20261212000200_prototype_fill_fix` (aplicadas no projeto de desenvolvimento). A última corrige o trigger que copia `business`/`language` da versão: com snapshot sem `business`, ele zerava `language`. O shim de testes ganhou `storage.buckets`/`storage.objects`.
- pgTAP: 231 testes passando localmente (Postgres 16 + shim).

**Verificado:**
- 30 tarefas de lint, typecheck e testes; site-schema com 47 testes. Os testes cobrem todos os modelos de todas as seções (documento válido, H1 único, sem erros de auditoria), operações, SEO automático, velocidade e snippets.
- Interface conferida no navegador com um site de modelo pronto: troca de modelo, edição, desfazer, ocultar no celular, nova seção, abas.

**Não verificado aqui:**
- Sem Supabase local neste ambiente, o salvamento real, o envio de imagens e os pixels e scripts não foram exercitados no navegador. Eles são cobertos pelo pgTAP `09_lead_delete_editor` e pelo e2e `e2e/full/editor.spec.ts`, que rodam no CI.
- A busca no banco de fotos depende de `PEXELS_API_KEY`.
- Capturas: `docs/screenshots/editor-secao.png` e `docs/screenshots/editor-modelos.png`.

## Layouts por seção no editor (2026-12-03)
Cada tipo de seção ganhou layouts estruturalmente diferentes, escolhidos em miniatura no editor. Trocar o layout mantém texto e fotos.
- **Abertura (10):** texto e imagem, imagem e texto, centralizado, foto de fundo (texto à esquerda), foto de fundo centralizada, **vídeo de fundo** (texto na parte de baixo, estilo cinema), card sobre a foto, painel dividido, faixa de cor, tipográfico.
- **Sobre (8):** imagem à esquerda/direita, foto larga no topo, foto de fundo, card sobre a foto, editorial, só texto, destaques em cards.
- **Serviços e Diferenciais (8 cada):** cards, lista, linhas, editorial numerado, ícones centralizados, título ao lado, passo a passo, faixa de destaque.
- **Galeria (7):** mosaico, alturas variadas, destaque e lista, faixa deslizante, texto e fotos, grade uniforme, fotos largas.
- **Perguntas (5):** duas colunas, **sanfona** (abre ao clicar, funciona sem JavaScript), sanfona com título ao lado, coluna única, cards.
- **Chamada (6):** faixa com botão, centralizado, foto de fundo, card, com WhatsApp e telefone, discreto.
- **Contato (5):** texto e contatos, card por canal, faixa de cor, centralizado, compacto.

**Detalhes:**
- Layouts com foto de fundo funcionam sem foto: o fundo usa um degradê com as cores da marca até uma foto ser escolhida. Antes, a abertura "Foto de fundo" sem foto virava "Centralizado".
- Escolha do vídeo de fundo no editor: busca no banco de vídeos (Pexels) pelo servidor, com prévia ao passar o mouse. A chave nunca chega ao navegador.
- Ícones sobre a cor da marca passam a usar a cor de texto claro (antes sumiam).
- Schema: `backdrop.image` agora é opcional; `overlay` ganhou `none` (foto limpa com card). Novo componente `accordion`; `gallery.layout` aceita `mosaic`, `masonry` ou `strip`. O conteúdo das seções (usado pela IA) não mudou.

**Testes novos:**
- Todo layout gera estrutura diferente dos outros do mesmo tipo.
- Todo layout é válido como primeira seção (H1 único) e com fotos e vídeo reais.
- O vídeo só aparece nos layouts que o usam.
- E2E: cada cadastro do e2e completo usa um IP de teste próprio. O limite de 5 cadastros por hora por IP continua valendo; com 6 cadastros no conjunto, o CI esbarrava nele.

- Animações de entrada: o que já está na tela ao abrir o site aparece direto. Antes, começava transparente e podia ser lido pela verificação de acessibilidade no meio do esmaecimento; isso também atrasava o LCP. Só o conteúdo abaixo da dobra anima ao rolar.

**Verificado:** 59 layouts renderizados no navegador em computador e celular (390 px), sem erros no console e sem rolagem horizontal.

## Exclusão em lote de leads e protótipos (2026-12-04)
- **Leads:** caixa de seleção em cada linha e "selecionar todos desta página". A barra de ações mostra quantos estão selecionados e oferece:
  - mover para a lixeira (reversível; os sites continuam);
  - excluir definitivamente (exige confirmação). Leva junto os sites de cada lead, e a confirmação informa quantos.
- **Protótipos:** a mesma seleção na lista, mais o botão "Excluir" na página do protótipo. A exclusão apaga páginas, versões, links compartilhados, imagens enviadas, pixels e scripts. O lead continua.
- **Permissões:** só Admin e Gerente (`leads.delete` e a nova `prototypes.delete`), checado na action e no banco.
- **Limites e segurança:**
  - até 100 itens por vez;
  - ids de outra organização são ignorados;
  - uma auditoria por item (`lead.deleted`, `prototype.deleted`), sem o nome do lead.
- As imagens dos sites excluídos são removidas do Storage depois da exclusão no banco.

Migration `20261213000100_bulk_delete` (`delete_leads` e `delete_prototypes`), aplicada no projeto de desenvolvimento.
- pgTAP `10_bulk_delete`: 16 testes; total local de 247.
- E2E `e2e/full/bulk-delete.spec.ts`.

## Correção — modelos que não geram texto (2026-12-04)

- A lista de modelos do OpenRouter só mostra modelos cuja única saída é texto. Modelos que também geram música, áudio ou imagem (ex.: `google/lyria-3-pro-preview`) saíam na lista e faziam a etapa `analyze_lead` falhar com "A resposta não é um JSON válido".
- Famílias conhecidas de mídia (Lyria, Imagen, Veo, Whisper, TTS, áudio, imagem, embeddings, moderação) ficam de fora mesmo quando o catálogo não informa as saídas.
- "Tentar novamente" sem trocar de modelo confere o modelo do job; se ele não serve mais, pede para usar "Tentar com outro modelo".
- O formulário esquece o modelo lembrado que saiu do catálogo e volta ao padrão.

## Modelos adequados para sites e novos bancos de mídia (2026-12-04)

**Modelos**
- A lista do OpenRouter mostra só modelos adequados para criar sites: famílias que seguem o esquema JSON em respostas longas e escrevem bem em português (Claude, Gemini, GPT-4o/4.1/5, DeepSeek, Qwen grandes, Llama 3.3 70B/4, Mistral Large/Medium, Grok, Kimi K2, GLM 4.5+), com contexto de 64 mil tokens ou mais.
- Ficam de fora modelos pequenos, de código, de busca, de visão, de raciocínio lento e versões de teste. Outro id continua aceito em "Outro (digitar o id)".
- Recomendados: Claude Sonnet, Gemini Flash, Gemini Pro, GPT mini, DeepSeek e o gratuito com maior contexto entre os adequados. Os demais ficam em "Também adequados", do mais barato ao mais caro.

**Bancos de fotos e vídeos**
- Além do Pexels: **Unsplash** (só fotos) e **Pixabay** (fotos e vídeos). Um ou mais podem ser configurados; ordem de uso Pexels, Unsplash, Pixabay; chave inválida ou limite atingido passa para o próximo.
- Unsplash: foto exibida da CDN deles com o `ixid`, aviso de download ao usar, crédito com UTM e sem fotos pagas (Unsplash+). Na geração, até 4 buscas por descrição (limite de 50/hora do modo demonstração).
- Pixabay: a mídia escolhida é baixada e copiada para o bucket `stock-media` da organização (a API não permite usar os links dela de forma permanente); buscas em cache por 24 horas.
- Editor: busca de fotos e de vídeo com escolha do banco; o servidor refaz a escolha pelo id.
- Crédito no site com o nome do banco certo. `pnpm worker:diagnose` confere cada chave.

Migration `20261214000100_stock_media` (bucket `stock-media` e política de escrita), aplicada no projeto de desenvolvimento.
- pgTAP `11_stock_media`: 10 testes; total local de 257.
- Testes unitários dos três bancos com `fetch` falso (só em teste).

## Link de compartilhamento copiável depois (2026-12-04)

- O link para o cliente continua disponível para copiar e abrir depois de atualizar a página, enquanto estiver ativo (antes aparecia só na criação).
- Guardado cifrado com `SHARE_LINK_KEY` (só no servidor); o banco continua validando o link pelo sha256. Sem a chave, vale o comportamento antigo.
- Links criados antes desta mudança não podem ser recuperados: crie um novo e revogue o antigo.

Migration `20261215000100_share_link_ciphertext` (coluna `token_ciphertext` e RPC `set_share_link_ciphertext`), aplicada no projeto de desenvolvimento.
- pgTAP `12_share_link_ciphertext`: 8 testes; total local de 265.
- E2E `generation.spec.ts` confere o link depois de recarregar.

## Correção — "Redis indisponível" ao abrir um lead (2026-12-04)

- A primeira consulta ao estado do worker depois que o servidor sobe (ou recompila em desenvolvimento) acontecia antes de a conexão com o Redis abrir e falhava ("Stream isn't writeable"); a tela mostrava "Geração com IA indisponível" até a página ser atualizada.
- Agora a consulta espera a conexão ficar pronta (até 2 s); com o Redis desligado de fato, o aviso continua aparecendo. Conexão encerrada é recriada.

## Galeria de modelos no site pronto (2026-12-04)

- "Criar site com modelo pronto" abre uma galeria com 7 modelos e miniatura de cada um (cores, fontes, raio e sombras reais): Essencial (o layout do segmento, como antes), Editorial, Minimal, Vibrante, Noturno, Corporativo e Acolhedor.
- Os tokens dos modelos premium (proporção de cores, par de fontes, escala de raio e sombra) vieram de design systems do DesignMD, adaptados para fontes do catálogo e nomes próprios; nenhum modelo usa marca ou nome de empresa.
- Modelos premium têm 8 seções: abertura, sobre, serviços, como funciona, galeria (só quando o banco de imagens encontra todas as fotos), perguntas frequentes, chamada e contato. As respostas das perguntas usam só dados reais do lead (telefone, e-mail, endereço).
- Sem foto, as seções que dependem de imagem trocam para um modelo tipográfico (nada de espaço vazio). Noturno e Minimal usam vídeo de fundo quando o banco encontra um.
- Testes: todos os modelos, com e sem mídia, geram documento válido, sem erros de auditoria de SEO e com contraste AA; sem telefone, nenhum cita WhatsApp. Conferido visualmente em 1280 px e 390 px (sem rolagem horizontal).

## Cabeçalho, rodapé e rolagem do menu (2026-12-04)

- **Rolagem suave:** os links do menu (e "Voltar ao topo") rolam suavemente até a seção, param logo abaixo do cabeçalho fixo, atualizam o endereço (#secao) e levam o foco do teclado para a seção. Quem prefere menos movimento rola direto. No celular, o menu fecha ao escolher um link (e com Esc ou clique fora).
- **Logotipo:** o cabeçalho aceita logotipo enviado (JPG, PNG ou WebP, otimizado no navegador, até 800 px), com tamanho (pequeno, médio, grande), opção de mostrar ou não o nome ao lado e de repetir no rodapé. Só imagens enviadas ao próprio protótipo são aceitas.
- **Disposição do cabeçalho:** clássico, centralizado (logo no centro e menu abaixo) ou compacto (menu sempre recolhido); a cor do cabeçalho também fica no painel Site.
- **Rodapé:** disposição em colunas, centralizada ou compacta, e cor (contraste, suave ou cor da marca).
- **Tema escuro:** o rodapé passa a usar a superfície (escura) em vez de virar um bloco claro; vale para o modelo pronto e para a geração com IA.
- Conferido no Chromium com a página hidratada: rolagem com posições intermediárias, parada a 80 px do topo, menu do celular fechando, sem rolagem horizontal em 390 px.
- Contraste: a cor principal dos modelos Editorial e Noturno ficava abaixo de 4,5:1 nos rótulos pequenos (o e2e com axe acusou). Editorial usa um terracota mais escuro; Noturno usa violeta claro com texto escuro nos botões. Novo teste exige 4,5:1 da cor principal com fundo e superfície em todos os modelos; axe sem violações nos 7 modelos (1280 e 390 px).

## Geração com modelos gratuitos do OpenRouter (2026-12-04)

- **Textos por página:** a etapa "Textos" passa a pedir uma página por chamada (com os títulos de SEO já usados e as demais páginas como contexto) e junta o resultado, validando o site inteiro no fim. Cada resposta fica bem menor e cabe no limite de saída dos modelos gratuitos.
- **Resposta cortada:** em vez de falhar no primeiro corte, a etapa tenta de novo pedindo só o JSON e textos mais curtos; só falha (`llm_truncated`) se todas as tentativas forem cortadas.
- **Raciocínio:** pedidos ao OpenRouter enviam raciocínio baixo e fora da resposta, para os modelos que pensam antes de responder não gastarem o limite de saída; modelos sem raciocínio ignoram o campo.
- Testes: uma chamada por página com o site completo no checkpoint, repetição após corte com a instrução de resposta curta e falha só depois de esgotar as tentativas.
- **Resposta vazia por raciocínio:** quando o modelo gasta todo o limite pensando e não devolve texto (visto com um modelo gratuito na etapa "Identidade visual"), o registro da chamada diz isso e a nova tentativa dobra o limite de saída (até o teto do provedor). Com `openrouter/free`, cada tentativa pode cair em outro modelo.

## Sites da IA com os modelos de seção premium (2026-12-04)

- **Modelo por seção:** a identidade visual (prompt v6) passa a escolher o modelo de cada seção no mesmo catálogo do editor e dos modelos prontos (abertura com card sobre a foto, painel, vídeo; serviços numerados, passo a passo, faixa; galeria em mosaico ou alturas variadas; perguntas em sanfona; chamada em card ou com foto de fundo etc.). A etapa recebe a estrutura das páginas e é reparada se faltar modelo para alguma seção usada ou se tudo ficar no modelo mais simples. As diretrizes da agência sobre seções, abertura, galeria e movimento são traduzidas para esses modelos.
- **Sem foto, sem buraco:** se o banco de mídia não trouxer a imagem, o modelo escolhido vira um equivalente tipográfico (abertura "Tipográfico", sobre "Editorial", chamada centralizada; vídeo vira foto de fundo quando só há foto). O vídeo de fundo é buscado quando a abertura escolhida é vídeo ou foto de fundo.
- **Home como vitrine:** a estrutura das páginas (prompt v4) pede de 5 a 8 seções na página inicial, sempre com serviços, e de 2 a 5 nas demais.
- Saídas antigas (sem modelo por seção) continuam usando o padrão do layout do tema.

## Filtros na página de protótipos (2026-12-06)

- Busca por cliente, nome do protótipo, nicho ou cidade, sem diferenciar acentos e maiúsculas, enquanto digita.
- Filtros por nicho e cidade (só os que existem na organização, com contagem), origem (gerado com IA ou modelo pronto), status e ordenação (mais recentes, mais antigos, cliente A–Z). Tudo fica na URL, então dá para compartilhar ou voltar com o histórico.
- A tabela ganhou as colunas Nicho, Cidade e Origem; paginação de 50 em 50 e aviso quando nenhum protótipo atende aos filtros. A seleção em lote continua valendo para os itens filtrados.
- Testes de unidade da busca e dos filtros; o e2e de exclusão em lote também busca pelo cliente antes de excluir.

## Cabeçalho transparente sobre a abertura com foto (2026-12-06)

- Quando a primeira seção da página é uma abertura com foto ou vídeo de fundo (camada escura), a foto passa a começar no topo da página, por trás do cabeçalho fixo, que fica transparente e com texto claro. Antes, o cabeçalho ocupava uma faixa sólida acima da foto.
- Ao rolar a página, o cabeçalho volta à cor escolhida no painel Site, com desfoque. A altura do cabeçalho é medida no navegador (vale para as disposições clássica, centralizada e compacta) e o conteúdo da abertura desce o mesmo tanto, sem ficar por baixo do menu.
- Aberturas sem foto de fundo e o editor continuam como antes. Conferido no Chromium em 1280 e 390 px, com tema escuro e claro, sem rolagem horizontal.

## Globo 3D na prospecção (2026-12-06)

- A área de resultados da prospecção abre com um globo 3D interativo (WebGL, biblioteca `cobe`, ~6 KB, MIT). Em repouso ele gira devagar mostrando o Brasil; durante a busca acelera com um feixe de varredura; com os resultados, vira até o centro da área buscada (círculo do CEP ou retângulo da cidade/estado), aproxima e marca cada empresa com um ponto na cor do score (alto, médio, baixo), com legenda e contagem.
- Dá para girar arrastando (mouse ou toque). Quem prefere menos movimento vê o globo parado, indo direto à região. A animação pausa fora da tela e com a aba em segundo plano; sem WebGL, o painel mostra só o texto.
- Os textos do painel acompanham a busca (título com nicho e região, quantidade encontrada e aviso de nenhum resultado), anunciados a leitores de tela. A tabela de resultados continua abaixo, como antes.
- Conferido no Chromium em 1280 e 390 px (repouso, buscando e com resultados), sem erros no console e sem rolagem horizontal. O e2e da prospecção passa a checar o painel e roda o axe na página.
- Cores do globo na identidade do sistema: continentes, brilho, varredura e fundo em verde-limão (a cor principal do app); score alto em limão, médio em âmbar e baixo em cinza.

## Publicação, domínio próprio e métricas dos sites (2026-12-06)

- **Publicar:** o card "Publicação", na página do protótipo, coloca o site no ar num endereço (`endereco.<domínio dos sites>`; em desenvolvimento, `endereco.localhost:3000`). O site publicado é uma cópia congelada: mudanças no editor só vão ao ar ao publicar de novo, e o card avisa quando há alterações pendentes. Também é possível tirar o site do ar.
- **Domínio próprio:** até 5 domínios por site. O card mostra o TXT de verificação e, se configurado, o CNAME ou A, com botão de copiar. O worker confere o DNS e marca o domínio como ativo. Com um domínio ativo, o subdomínio redireciona para ele (301). `/api/tls/allowed` responde ao `ask` do Caddy para emitir SSL só para o que está publicado.
- **Site publicado:**
  - servido pelo mesmo app, em outro domínio, sem cookies e com CSP própria (nonce);
  - pixels e scripts aprovados rodam só ali;
  - SEO com canonical, Open Graph, JSON-LD, `robots.txt` e `sitemap.xml` por site, além do `noindex` quando configurado.
- **Métricas próprias (sem cookies):** a página "Métricas do site" mostra:
  - pessoas no site agora, atualizado a cada 30 s;
  - visitantes, páginas vistas, contatos gerados, taxa de contato, tempo médio e saídas sem interação, comparados com o período anterior (7, 30 ou 90 dias);
  - visitantes por dia;
  - origem (Google, Instagram, WhatsApp, anúncios via UTM/gclid/fbclid, direto…), contatos por canal (WhatsApp, ligação, e-mail, mapa, formulário, botões), páginas, aparelhos, cidades, campanhas, dias da semana, horários de pico, elementos mais clicados, navegadores e novos × recorrentes;
  - mapa de calor de cliques por página e aparelho, sobre a página publicada, com linhas de rolagem ("82% chegam até aqui");
  - um "Resumo para o cliente" em linguagem simples e o botão "Imprimir relatório" (layout de impressão sem o menu).
- **Privacidade:** o visitante é um código anônimo que muda todo dia. O IP não é guardado, o texto digitado nunca é enviado, robôs são descartados e a retenção é de 13 meses. A coleta tem limites por IP e por visitante. Os números podem ser forjados por quem enviar eventos falsos (ADR-013).
- **Testes:** pgTAP (32 novos: publicação, domínios, isolamento, coleta, agregações, heatmap), unitários (hosts, CSP do site, slug, user-agent, scripts, insights, verificação DNS do worker). O roteamento por host foi conferido com curl. O tracker (visita, UTM, cliques, conversões, sem vazar o que é digitado), o card de publicação e o mapa de calor foram conferidos no Chromium.
- **Não verificado aqui:** a renderização do site publicado de ponta a ponta. A rede do ambiente bloqueia o Supabase a partir do Node.

## Performance, SEO e acessibilidade dos sites publicados (2026-12-06)

Medido com Lighthouse em build de produção (`next build && next start`). O modo `pnpm dev` não minifica o JS, compila cada rota na primeira visita (por isso o `robots.txt` dava tempo esgotado) e adiciona centenas de marcações de depuração do React, então não serve para medir.

- **Menos peso no site do cliente:** o layout raiz ficou mínimo. Fontes do painel (Poppins e Newsreader, ~92 KB pré-carregados), tema, toasts e tooltips foram para `AdminRoot`, usado só nas telas do painel. O site publicado não baixa mais nada disso (−92 KB de fontes e ~30 KB de JS).
- **Resposta mais rápida:** a leitura do site publicado (`public_site`, via GET) fica 60 s no cache de dados do Next. Publicar, tirar do ar ou remover domínio invalida o cache na hora.
- **Sem reflow forçado na carga:**
  - a animação de entrada usa a primeira leitura do IntersectionObserver;
  - a altura do cabeçalho vem do ResizeObserver;
  - a rolagem do tracker é medida uma vez por quadro;
  - a visita é registrada depois da primeira pintura.
- **Cache de voltar/avançar (bfcache):** o HTML dos sites sai com `Cache-Control: private, no-cache` em vez de `no-store` (sempre revalidado, nonce novo a cada visita), e a coleta deixou de responder `no-store`.
- **SEO:**
  - descrição de reserva (nome, ramo e cidade) quando a página não tem uma;
  - Twitter Card;
  - `theme-color` com a cor do site (antes, a do painel);
  - `lang` do documento quando o site não é em português.
- **Resultado (página inicial de um site do modelo pronto):**

  | Teste | Performance | Acessibilidade | Boas práticas | SEO | Outras métricas |
  |---|---|---|---|---|---|
  | Celular, limitação real (DevTools) | 97 | 100 | 100 | 100 | LCP 1,6 s, CLS 0 |
  | Desktop | 100 | 100 | 100 | 100 | |
  | Celular, simulação Lantern | 92 | | | | |

  O restante apontado ("JS não usado" ~49 KB e "JS legado" ~13 KB) é o runtime do React/Next.js necessário à hidratação.

## Banco de fotos: Pixabay removido e grade da busca (2026-12-07)

- **Pixabay removido:** busca, cliente da API, cópia para o Storage, `PIXABAY_API_KEY` (web e worker), hosts do Pixabay na CSP do painel, diagnóstico e documentação. Os bancos ativos são Pexels e Unsplash. A busca e a escolha no editor aceitam só esses dois.
- **Sites existentes continuam iguais:** fotos e vídeos do Pixabay já escolhidos foram copiados para o bucket `stock-media` e o documento guarda esse caminho. O schema continua aceitando essas cópias (só leitura), para nenhum documento ficar inválido nem site publicado sair do ar. O bucket e a migration não mudaram.
- **Grade da busca de fotos/vídeos:** as miniaturas se sobrepunham no modal. Agora há uma área de rolagem própria, separada da grade (2 colunas no celular, 3 a partir de `sm`), com quadros de proporção fixa 4:3, crédito sobre um degradê e foco visível.

## Site a partir de um site de referência (2026-12-07)

- **Criar com o visual de outro site:** no "modelo pronto" e no "Gerar com IA", o usuário cola a URL de um site. O servidor lê aquela página e as folhas de estilo dela e mostra o que encontrou antes de criar:
  - cores e fontes;
  - menu (disposição, transparente sobre a abertura, cor);
  - animações de entrada (AOS, Animate.css, Elementor, Webflow, Framer, GSAP), velocidade, efeito ao passar o mouse e parallax;
  - formato dos botões;
  - modelo da abertura e das seções, e quais seções existem.

  O site é montado com esse estilo e com os dados do cliente. Textos, fotos, logotipo e marca da referência não são usados (ADR-014).
- **Tema:** novos `theme.motion` (entrada: suave, surgir, subida, zoom, desfoque, lateral ou nenhuma; velocidade; efeito de mouse; parallax ou zoom lento na abertura) e `theme.buttons` (reto, arredondado ou pílula; preenchido ou só contorno; maiúsculas). Ambos são editáveis no editor em Tema → "Animações e botões". Todos respeitam "reduzir movimento".
- **Fontes:** +10 fontes de licença aberta, auto-hospedadas: Manrope, Plus Jakarta Sans, Space Grotesk, Outfit, Sora, Figtree, Archivo, Cormorant Garamond, Fraunces e Libre Baskerville. Fontes comerciais da referência viram a mais parecida do catálogo, e a troca é explicada ao usuário.
- **Segurança:** busca protegida contra SSRF (IP conferido no socket, redirecionamentos rechecados), limites de tamanho e tempo, robots.txt e rate limit (SECURITY §2.1).
- **Testes:**
  - analisador: páginas no estilo WordPress/Elementor/AOS e Framer, página vazia de SPA, cores (hex/rgb/hsl/oklch) e fontes;
  - SSRF: 25 casos de IP e URL; redirecionamento para metadados e para host interno; bomba de compressão; tempo esgotado;
  - robots.txt;
  - montagem do site com referência e aplicação em site gerado pela IA (conteúdo inalterado).
- **Não verificado aqui:** a leitura de sites reais. A rede deste ambiente bloqueia sites externos, então a calibragem foi feita com páginas de teste que imitam os construtores mais comuns.

## Variedade de layouts e estilo visual (2026-12-07)
Antes, mesmo com referência, os sites mudavam só cores, fontes e textos: rótulo sempre com traço, cards e botões iguais, três menus.

**Implementado**
- `theme.look` (opcional): rótulo acima dos títulos (traço, nenhum, etiqueta, ponto, `//`, barra), cards (vidro, contorno, brutalista, suave, borda em degradê, neon), botões (sem seta, seta em círculo, brilho, brutalista, sublinhado, reflexo), títulos (degradê, compactos), textura de fundo (granulado, grade, pontos, brilho na abertura), efeito ao rolar (zoom, parallax, revelar, inclinar) e barra de leitura. Aplicado por CSS (`globals.css`) com atributos na raiz; efeitos de rolagem com `animation-timeline` e desligados com movimento reduzido.
- Menus novos: flutuante (pílula), dividido (logo no centro) e minimalista (painel em tela cheia).
- Componentes novos: faixa animada (`marquee`, seção "Faixa animada" com 4 modelos), carrossel (`grid.layout = carousel`, setas + rolagem nativa), cards empilhados ao rolar (`grid.layout = stack`) e bloco fixo (`stack.sticky`).
- Modelos de seção novos: serviços/diferenciais "Carrossel", "Cards empilhados", "Título fixo"; galeria "Carrossel" e "Faixa em movimento".
- 5 modelos prontos novos na galeria: Neon (escuro com verde-limão, menu centralizado, botões pílula com brilho, ticker), Brutalista, Vidro, Ateliê e Suíço.
- Referência visual detecta esses estilos (etiqueta/sem traço, cards e botões, menu em pílula, ticker, carrossel, sticky, granulado, títulos compactos ou em degradê).
- Editor: grupo "Estilo visual" no tema; menus novos no painel Site; formulário da faixa animada.
- O H1 vai para a primeira seção com título (a faixa animada não tem). Seções na cor da marca passam a herdar a cor de contraste no texto.

## Vídeo do YouTube na abertura; Pexels removido (2026-12-07)
**Implementado**
- Abertura com vídeo de fundo: no editor, Imagens → "Colar link do YouTube". Aceita links de vídeo, Shorts, youtu.be, embed e live, com `?t=` para o ponto de início; mostra prévia antes de usar.
- O documento guarda só `{ provider: "youtube", id, start? }` (`heroVideoSchema`). O renderer monta o player sem cookies (`youtube-nocookie.com`), sem som, em loop e sem controles. Ele cobre a seção como uma foto (`object-cover` com unidades de container) e aparece com fade depois de carregar. Sem foto escolhida, a miniatura do vídeo fica por baixo enquanto carrega.
- O vídeo só aparece quando o player avisa que está tocando (mensagens do iframe, `enablejsapi` com `origin`; origem e janela conferidas), então a tela de carregamento e o título inicial do YouTube não ficam por cima da foto. O iframe é ampliado (1,2×) para cortar o título e a marca nas bordas; a opção "Cortar faixas pretas" (`crop`) amplia 1,42× para vídeos em formato de cinema.
- Movimento reduzido ou economia de dados: o player não é carregado, fica só a foto. No editor o vídeo continua desligado.
- CSP do painel: `frame-src https://www.youtube-nocookie.com` e `img-src https://i.ytimg.com` (prévia).
- **Pexels removido**: cliente, `PEXELS_API_KEY` (web e worker), busca e escolha de vídeos no editor, diagnóstico e documentação. As fotos automáticas vêm só do Unsplash. Fotos e vídeos do Pexels já gravados em sites continuam aparecendo (schema e CSP mantêm os hosts só para leitura).
- **Testes:** leitura de links do YouTube (8 formatos aceitos; hosts falsos, `javascript:` e IDs inválidos recusados), URL do player, schema; `resolveMedia` com banco falso; CSP.
- **Não verificado aqui:** o vídeo tocando de verdade. A rede deste ambiente bloqueia o YouTube; o enquadramento foi conferido com um player simulado (computador e celular).

## Tela de carregamento, logotipo SVG animado e liquid glass (2026-12-07)
**Implementado**
- **Tela de carregamento** (Tema → "Tela de carregamento"): vem no HTML do servidor e aparece no primeiro quadro. Sai quando a página termina de carregar e, se a abertura tem vídeo, quando o vídeo já está tocando sem a interface do player. Máximo de 8 s; sem JavaScript, some sozinha em 10 s. Rolagem travada enquanto aparece; não aparece no editor.
  - Indicadores: anel girando, três pontos, barra de progresso, contador em %, nenhum.
  - Animação do logotipo: desenhar e preencher, peças em sequência, pulsar, surgir.
  - Saídas: esmaecer, cortina para cima, zoom, abrir ao meio. Fundo: cor do site, da marca ou do texto.
  - Modelos prontos: Elegante, Cortina, Impacto, Clássico, Mínimo. Prévia animada no painel.
  - Movimento reduzido: sem animações, saída rápida.
- **Logotipo em SVG**: enviado no painel e convertido em formas validadas (`svgToLogo`, `svgLogoSchema`). Grupos achatados, cores e transformações herdadas, classes de `<style>` do Illustrator/Figma lidas. Degradês viram a cor do texto; textos precisam estar em contornos. O que foi ignorado é informado.
- **Liquid glass** (`theme.look.glass = "liquid"`, em "Estilo visual" → Vidro): menu (todas as variantes; continua de vidro no topo da abertura), menu do celular, cards "Vidro fosco", rótulos "Etiqueta" e botões transparentes sobre fotos. Desfoque, saturação, reflexo e bordas de luz em todos os navegadores. No Chrome/Edge, refração real (filtro SVG em `backdrop-filter`). Com "reduzir transparência", o vidro fica quase opaco.
- **YouTube**: depois que o vídeo começa, espera 3,2 s (os botões de pausar/avançar do player no celular somem) antes de mostrar; com a tela de carregamento ligada, ela cobre esse tempo.
- **Correções**: o texto sobre foto escura fica sempre claro (antes, a abertura do modelo Neon herdava a cor de contraste da marca e o botão ficava com texto escuro). O crédito do rodapé citava sempre o Pexels; agora lista os bancos realmente usados (Unsplash, Pexels, Pixabay), e vídeo do YouTube não entra.
- **Testes:** conversão do SVG (herança, classes, descarte de script/imagem/texto/eventos, limite de formas, cores) e schemas da tela de carregamento e do vidro.
- **Não verificado aqui:** o vídeo real do YouTube e o comportamento no celular de verdade (a rede bloqueia o YouTube; o tempo foi testado com player simulado).
- **Menu minimalista animado**: o painel em tela cheia abre de cima para baixo e os links entram em sequência (subindo com desfoque), seguidos do botão. Os links ganham número (01, 02…). Ao passar o mouse ou focar pelo teclado, os outros links apagam e o atual avança, sublinha e mostra uma seta. Com movimento reduzido, só um fade curto.

## Configurações do site separadas do editor + SEO completo (2026-12-07)
- **Editor visual enxuto**: só Seções, Tema e Logotipo. Com o site no ar, aparece o botão "Configurações".
- **Nova página "Configurações do site"** (`/o/<org>/prototypes/<id>/settings`), liberada só depois da primeira publicação: Publicação e domínio (endereço, domínio próprio, DNS), Negócio, Páginas e SEO, Ícone e compartilhamento, Velocidade, Pixels e scripts. Salvamento automático com controle de revisão (igual ao editor) e botão "Publicar alterações", que grava o que estiver pendente antes de publicar. Seção por âncora (`#seo`, `#tracking`…).
- Na página do protótipo, o cartão de publicação não mostra mais os domínios (foram para as configurações) e ganhou o atalho "Configurações do site".
- **SEO do site publicado**:
  - Favicon enviado (quadrado, otimizado no navegador) ou gerado com a inicial na cor da marca (`/site-icon`, 32 a 512 px, `/favicon.ico`, ícone Apple 180 px).
  - Meta description padrão do site (usada nas páginas sem descrição própria) com reserva gerada por nome, categoria e cidade.
  - Imagem de compartilhamento enviada, por link ou gerada automaticamente (1200×630, `/og-image`, nome, página, cidade e cores da marca). Prévias do WhatsApp/redes e do Google no painel.
  - Título "Página · Site" nas páginas internas sem título SEO; canônico; Open Graph e Twitter `summary_large_image`; `max-image-preview:large`; `noindex` por página respeitado também no sitemap; manifesto (`/manifest.webmanifest`) para o atalho no celular.
  - Os sites publicados não herdam mais o ícone do LeadStudio (o ícone do painel virou `/leadstudio-icon.svg`).
- Carregamento do site no servidor compartilhado entre editor e configurações (`lib/site-workspace.ts`).
- **Testes:** título, descrição, imagem social, ícones, robots, manifesto e validação do favicon/imagem social.
- **Correção**: miniaturas dos modelos de seção (e a pré-visualização do editor) apareciam vazias em sites com o efeito de rolagem "Revelar": a animação ligada à rolagem usava o painel do editor como referência e deixava o conteúdo transparente. Os efeitos de rolagem agora só valem no site de verdade.
- **Correção (deploy na Vercel)**: links de compartilhamento, convites, e-mails e metadados saíam com `http://localhost:3000` quando `NEXT_PUBLIC_APP_URL` vinha do `.env.local`. Na Vercel, valor vazio ou localhost agora é trocado pelo domínio de produção informado pela própria Vercel (`lib/app-url.ts`). Passo a passo do domínio dos sites publicados na Vercel em `docs/DEPLOY.md`.
- **Correção**: domínios próprios dos clientes não abriam sem `SITES_ROOT_DOMAIN` (o host caía no painel). Agora qualquer host diferente do painel é tratado como domínio de cliente (servido só se verificado); endereços `*.vercel.app` (produção e previews) são sempre o painel.

## Globo 3D de acessos nas métricas (2026-12-07)
- **Mapa de acessos**: globo 3D (WebGL, biblioteca `cobe`, MIT, sem requisições externas) na página "Métricas do site", com um ponto por cidade (maior = mais visitantes; verde = gente no site agora). Gira sozinho, dá para arrastar, e clicar num local da lista vira o globo até ele. Segue o tema claro/escuro; sem WebGL, fica só a lista. Com "reduzir movimento", não gira sozinho.
- **Coleta**: além de país, estado e cidade, grava latitude/longitude aproximadas vindas da hospedagem (cabeçalhos `x-vercel-ip-latitude`/`longitude`), **arredondadas no banco a 0,1° (~11 km)**. O IP continua não sendo gravado. Visitas antigas, sem coordenadas, aparecem na capital do estado (Brasil) ou no centro do país.
- Migration `20261217000100_site_geo` (colunas `lat`/`lon` em `site_events`, `track_site_events` atualizada, nova `site_places`, SECURITY INVOKER com RLS), aplicada no Supabase de desenvolvimento.
- **Testes:** agrupamento e reserva dos locais, ângulos do globo, leitura das coordenadas nos cabeçalhos; pgTAP (arredondamento, `site_places`). O pgTAP não rodou aqui (sem Postgres local); a coleta e a agregação foram conferidas no banco dev numa transação desfeita.

## Pipeline automático, sites publicados e miniaturas (2026-12-08)
- **Pipeline automático** (no banco, por triggers): o card do lead anda sozinho — geração iniciada → "Protótipo em criação"; protótipo pronto → "Protótipo pronto"; link de compartilhamento criado → "Proposta enviada"; site publicado → nova etapa **"Site no ar"**. Só avança (nunca puxa um card que já está mais à frente), exceto nas reversões: geração falhou sem protótipo → "Qualificado"; despublicado → "Convertido"; último protótipo excluído → "Qualificado". Cada mudança automática entra no histórico do lead com o motivo. Os cards existentes foram reposicionados conforme o estado atual (sem histórico).
- **Quadro do pipeline**: cada coluna ocupa a altura da tela e rola por dentro; a coluna inteira recebe o card (antes, colunas vazias ou o espaço abaixo dos cards não aceitavam soltar); o quadro se atualiza a cada 15 s e ao voltar para a aba.
- **Sites publicados**: nova aba no menu. Protótipos publicados saem de "Protótipos" e aparecem lá (com endereço e atalho para as métricas); ao despublicar, voltam.
- **Menu**: "Protótipos" e "Sites publicados" mostram a quantidade e uma seta que abre os nichos, cada um levando à lista filtrada.
- **Miniaturas**: as duas listas podem ser vistas em lista ou em miniaturas (topo do site no layout de computador, carregado só quando aparece na tela).
- Migrations `20261218000100_stage_site_published` e `20261218000200_pipeline_automation`, aplicadas no Supabase de desenvolvimento. **Precisam ser aplicadas também no banco de produção.**
- **Testes:** contadores/nichos do menu e parâmetro de visualização; pgTAP `14_pipeline_automation` (não rodou aqui, sem Postgres local; o fluxo foi conferido no banco dev numa transação desfeita).

## Propostas, assinaturas dos sites (Stripe), financeiro (2026-12-08)
- **Propostas por e-mail e WhatsApp**: botão "Enviar proposta" no protótipo. Escolhe modelo, plano e canal; o link da prévia (válido por 30 dias) entra no lugar de `{{link}}`. O e-mail sai pelo Resend com resposta para o e-mail do vendedor; o WhatsApp abre a conversa no `wa.me` com a mensagem pronta (sem API não oficial). Cada envio entra no histórico do lead e leva o card para "Proposta enviada".
- **Modelos de proposta** (*Organização → Modelos de proposta*): assunto, texto do e-mail e do WhatsApp, variáveis (`{{cliente}}`, `{{link}}`, `{{plano}}`, `{{valor}}`, `{{vendedor}}`, `{{empresa}}`) e pré-visualização. Cada organização começa com um modelo padrão.
- **Pagamentos** (*Organização → Pagamentos*, admin): "Conectar Stripe" (Stripe Connect; o cadastro e os dados bancários são feitos na página do Stripe), planos (mensal/anual, taxa de implantação opcional) e carência de 0 a 30 dias (padrão 7).
- **Botão "Quero este site"**: barra fixa no rodapé da prévia com o plano oferecido; leva ao checkout do Stripe (cartão). Pagamento confirmado → card em "Convertido", site passa a exigir assinatura.
- **Site ativo/inativo automático**: com "Exige assinatura" ligado (cartão "Assinatura do site" no protótipo), o site publicado só fica no ar com a assinatura em dia ou dentro da carência; depois disso mostra "Site temporariamente indisponível" e volta sozinho quando o pagamento é confirmado. Sites já existentes não foram alterados (opção desligada).
- **Assinaturas** (*Financeiro → Assinaturas*, admin/gestor): filtros, busca, situação, próxima cobrança, carência; ações de cancelar no fim do período, cancelar agora, desfazer cancelamento, atualizar do Stripe e link da fatura em aberto.
- **Financeiro** (*Financeiro → Financeiro*, admin/gestor): MRR/ARR, recebido no mês (com comparação), em aberto e com cobrança recusada, ativas, ticket médio, novas e canceladas no mês, gráfico de recebido por mês (12 meses), faturas recentes e exportação CSV.
- **Segurança**: webhook com assinatura verificada e idempotente; organização deduzida da conta conectada; checkout com verificação de origem e limite por link; chave secreta do Supabase no app web só para a cobrança (ADR-015); CSP `form-action` liberada só para `checkout.stripe.com`. Novas permissões: `proposals.send`, `proposals.templates`, `billing.read`, `billing.manage`.
- Migrations `20261219000100_billing_proposals` e `20261219000200_proposal_plan`, aplicadas no Supabase de desenvolvimento. **Precisam ser aplicadas também no banco de produção.**
- **Testes:** formatação de valores, modelos e WhatsApp, indicadores do financeiro e CSV, conversão dos objetos do Stripe, permissões; pgTAP `15_billing` (não rodou aqui, sem Postgres local; o fluxo de assinatura, carência e suspensão foi conferido no banco dev numa transação desfeita). O fluxo com o Stripe não foi executado de ponta a ponta neste ambiente (sem chaves).
- **Publicar exige assinatura** (`20261219000300_publish_requires_subscription`): a primeira publicação de um site só é aceita com a assinatura do cliente em dia (ativa, em teste ou na carência); a regra está no banco (`publish_prototype`) e o cartão "Publicação" mostra o aviso no lugar do botão. Sites já publicados continuam podendo receber alterações. Ao publicar com assinatura, o site passa a exigi-la. Nova RPC `prototype_subscription_live` (para a equipe saber se já pode publicar, sem ver o financeiro). Conferido no banco dev (sem assinatura: recusado; com assinatura ativa: publicado). **Aplicar também no banco de produção.**
- **Prospecção mais estável**: quando todas as instâncias públicas do Overpass falham por instabilidade (sobrecarga, 5xx, limite, página de erro), a busca faz uma segunda rodada depois de 2 s; nova instância pública (`maps.mail.ru`); o Nominatim (localização da região) tenta de novo até 3 vezes em falhas passageiras, mantendo o intervalo de 1 requisição/s; tempo máximo da página de prospecção definido em 120 s. Erros da própria consulta (termo inválido, consulta pesada) não são repetidos.
