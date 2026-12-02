# ADR-006 — Editor visual

**Status: requer validação.**

**Contexto.** Requisitos: DnD, camadas, agrupamento, duplicação, propriedades por breakpoint, animações, undo/redo, autosave com controle de concorrência, versões, preview, biblioteca e assistente de IA que preserva nós não alterados — tudo sobre o `SiteDocument` (ADR-005).

| Opção | Prós | Contras |
|---|---|---|
| GrapesJS | Muito completo, maduro | Modelo HTML/CSS próprio; conflita com renderizador independente e com a política de não executar HTML livre. **Descartado.** |
| Craft.js | React, serializável | Manutenção irregular; modelo próprio de nós. |
| Puck (MIT) | React, dados em JSON, DnD pronto, extensível; acelera o MVP | Modelo de dados próprio (conversão de/para `SiteDocument`), suporte limitado a estilos responsivos por nó, camadas/agrupamento e histórico precisariam ser estendidos; dependência central de terceiro. |
| **Próprio sobre `@dnd-kit` + `editor-core`** | Controle total do modelo, do histórico (comandos/patches), da concorrência e do assistente de IA; sem conversões | Maior esforço (Etapa 5 é a maior do projeto). |

**Decisão proposta.** Editor próprio:
- `editor-core` (sem React): store do documento, comandos (`insert`, `move`, `update-props`, `update-style`, `group`, `ungroup`, `duplicate`, `remove`) que produzem *patches* e *inverse patches* (Immer) → undo/redo, autosave incremental e aplicação segura de sugestões da IA.
- Canvas em `iframe` same-origin renderizando o `renderer` real (isolamento de CSS, breakpoints reais), sem scripts de terceiros.
- Painéis: biblioteca, camadas (árvore), propriedades (gerado do schema de cada componente), tema.

**Alternativa se prazo for prioridade:** Puck como base, com adaptador `SiteDocument ⇄ Puck Data`, aceitando as limitações acima.
