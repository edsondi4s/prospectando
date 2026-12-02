# ADR-005 — Websites como `SiteDocument` JSON tipado

**Contexto.** A mesma representação precisa ser gerada pela IA, editada no editor visual, versionada, auditada para SEO e renderizada nos sites publicados — sem executar código gerado por IA.

**Alternativas.** HTML/CSS gerado (inseguro, difícil de editar estruturalmente); código React gerado (exige sandbox de build/execução, risco alto); **documento JSON com catálogo fechado de componentes**.

**Decisão.** `packages/site-schema` define (Zod, com `schemaVersion` e migrações de schema):

```ts
SiteDocument = {
  schemaVersion: number
  theme: { colors: Palette; typography: { heading: FontId; body: FontId; scale }; radius; spacing; shadows }
  globals: { header: Node; footer: Node }
  pages: Page[]                     // { id, path, title, seo, root: Node }
}
Node = {
  id: string                        // estável; base para patches e preservação de elementos
  type: ComponentType               // 'section' | 'container' | 'group' | 'heading' | 'text' | 'image' | 'button'
                                    // | 'form' | 'gallery' | 'video' | 'icon' | 'header' | 'footer' | ...
  props: PropsOf<type>              // schema por tipo
  style: { base: Style; md?: Partial<Style>; lg?: Partial<Style> }   // responsivo por breakpoint
  animation?: Animation             // conjunto fechado (fade, slide, scale...), respeita prefers-reduced-motion
  children?: Node[]
  meta?: { name?: string; locked?: boolean; hidden?: boolean }       // camadas
}
```

Cada `ComponentType` registra: schema de props, defaults, configuração do inspetor (editor) e componente de renderização (`renderer`). Texto rico = árvore de marks permitidos. Estilos são tokens/valores validados, nunca CSS livre.

**Consequências.** Segurança e consistência por construção; novos componentes exigem registro (deliberado); a IA trabalha num espaço de saída restrito, o que melhora a qualidade e a validação.
