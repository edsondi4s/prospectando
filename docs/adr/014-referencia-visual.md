# ADR-014 — Referência visual: estilo de outro site traduzido em tokens

**Contexto.** Ao criar um site, o usuário quer indicar a URL de um site de que gosta e receber o mesmo visual (cores, fontes, menu, animações, efeitos, ordem das seções), com o conteúdo do cliente.

**Alternativas.**
1. Copiar HTML/CSS/JS da página: viola direitos autorais (código, textos, imagens, fontes comerciais), quebra o ADR-005 (CSS/JS livre no documento) e abre XSS e problemas de CSP.
2. Capturar a página num navegador sem interface (Playwright) no servidor: lê o estilo final com mais fidelidade, mas executa código de terceiros no servidor, é pesado e amplia o risco de SSRF (cada recurso carregado).
3. **Ler o HTML e o CSS como texto e traduzir para tokens do catálogo.**

**Decisão.** Alternativa 3.
- `apps/web/src/lib/reference`:
  - `safe-fetch`: busca uma página e as folhas de estilo dela.
  - `robots`: confere o robots.txt (RFC 9309).
  - `analyze`: heurísticas determinísticas, que produzem uma `VisualReference`.
- `VisualReference` (`packages/site-schema/src/reference.ts`) é só um conjunto de tokens validados:
  - cores, fontes do catálogo, escala, raio, sombras, respiro;
  - layout, disposição do menu;
  - `theme.motion` (entrada ao rolar, velocidade, efeito de mouse, efeito na abertura) e `theme.buttons` (formato, preenchimento, caixa do texto);
  - modelo de cada seção e quais seções opcionais existem.
- Texto, URL, imagem e logotipo da referência nunca entram na referência.
- Uso:
  - modelo pronto: `buildStarterSite(..., reference)`;
  - geração por IA: `generation_jobs.input.reference`, que o pipeline aplica no fim com `applyVisualReference`.
- Fontes: a mesma do catálogo quando existe; senão, a mais parecida com licença livre. O catálogo ganhou 10 fontes OFL (ADR-012).

**Segurança (SSRF).**
- Só `http`/`https` nas portas padrão, sem credenciais na URL.
- O DNS é conferido no `lookup` do próprio socket, ou seja, conecta-se no IP verificado. Isso bloqueia:
  - loopback, faixas privadas, link-local/metadados de nuvem, CGNAT, multicast e faixas reservadas;
  - IPv6 equivalentes e IPv4 mapeado.
- Cada redirecionamento passa pelas mesmas checagens (máximo 3).
- Limites:
  - página com no máximo 3 MB;
  - CSS com no máximo 1,5 MB por arquivo, 4 MB no total e até 12 arquivos, mais `@import` de um nível;
  - tempo de 10 s para a página e 6 s por CSS;
  - descompressão limitada (contra bomba de compressão).
- Nada é executado.
- Rate limit de 10 leituras a cada 10 minutos, por usuário e por IP. Permissão `generation.request`.

**Termos e direitos.**
- Uma página, por ação explícita do usuário.
- robots.txt respeitado (user-agent `LeadStudioBot`, ou o grupo `*`). Se o robots.txt der erro 5xx ou estiver inacessível, a leitura é recusada.
- Não segue links nem baixa mídia.

**Consequências.**
- A fidelidade é aproximada: o resultado usa os componentes do catálogo, não o layout exato.
- Sites montados só por JavaScript (SPA) rendem pouco; o usuário recebe um aviso.
- Animações embutidas em pacotes JS podem não ser detectadas. Nesse caso entra a animação padrão, avisada nas notas.
- Em ambientes com proxy de saída obrigatório, a leitura direta não funciona (o `safe-fetch` não usa proxy, de propósito).

**Adendo (2026-12-07) — estilo dos elementos.** A referência passa a levar `look` (rótulos, cards, botões, títulos, textura, efeitos de rolagem) e `ticker` opcionais, e o menu pode ser `floating`, `split` ou `minimal`. Continua sendo só tokens validados: carrossel, faixa animada e blocos fixos são componentes do catálogo (ADR-005), renderizados por CSS/JS próprios, nunca código da referência.
