# DESIGN.md — Painel LeadStudio AI

Sistema visual do **painel** (apps/web + packages/ui), baseado no DESIGN.md
"Resolutai" do catálogo DesignMD (designmd.me/discover/resolutai). Os
**sites gerados para leads** não seguem este arquivo: eles têm temas próprios
(`packages/site-schema`) aplicados via variáveis `--site-*`.

Fonte da verdade dos valores: `packages/ui/src/styles.css`.

## Atmosfera
Escuro, alto contraste, minimalista. Canvas quase preto, superfícies em
camadas separadas por bordas finas, um único acento lima elétrico reservado a
ações primárias, estados ativos e marca. Sombras quase imperceptíveis.

## Cores
| Token | Escuro (padrão) | Claro (derivado) | Uso |
|---|---|---|---|
| `background` | `#0E0F11` | `#FCFFF7` | Fundo da página |
| `surface` | `#1D1D20` | `#FFFFFF` | Cards, painéis, inputs |
| `surface-2` / `surface-3` | `#252528` / `#2F2F32` | `#F2F5ED` / `#EAEDE6` | Hover, áreas elevadas |
| `border` / `border-strong` | `#27272A` / `#3F3F46` | `#D9DBD4` / `#C4C7BD` | Hairlines de 1px |
| `foreground` | `#FAFAFA` | `#1A1D13` | Texto principal |
| `muted-foreground` | `#A1A1AA` | `#5F6259` | Texto secundário |
| `primary` | `#C5FF3D` (texto `#0B0B0C`) | `#4F7000` (texto branco) | CTAs, ativo, foco |
| `warning` | `#EAB308` | `#854D0E` | Alertas |
| `secondary` / `violet-*` | teal `#0F766E` | teal `#0F766E` | Tom "IA"/decorativo |

O lima não é usado para sucesso/erro: esses estados mantêm verde/vermelho
próprios com ícone + texto. Todos os pares texto/fundo passam WCAG AA
(verificado com axe nos dois temas, desktop e mobile).

## Tipografia
- **Poppins** (300–600): interface, texto, botões, rótulos.
- **Newsreader** (500): títulos de exibição (`font-display`), com tracking
  negativo (`-0.02em`). Substitui a Sentient do design original, que só é
  distribuída pela Fontshare.
- Ambas auto-hospedadas (`next/font/local` a partir de `@fontsource`).

## Forma
- Botões: sempre pílula (`rounded-full`), primário sólido em `primary`,
  secundário translúcido com borda hairline.
- Raios: `sm` 8px (badges), `md` 12px (inputs), `lg` 16px (cards),
  `xl` 24px (containers grandes).
- Cards: `surface` + borda 1px `border`, sem sombra pesada.
- Espaçamento em múltiplos de 4px.

## Regras
- Lima só para ação primária, estado ativo, foco e marca.
- Não misturar serifa e sans no mesmo nível hierárquico: `font-display` só em
  títulos de página/hero.
- Hover/foco por opacidade e cor de borda, não por troca forte de cor.
