import { STARTER_TEMPLATES, type StarterTemplate } from "@leadstudio/site-schema"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import {
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ClipboardList,
  CreditCard,
  Gift,
  Globe,
  Kanban,
  LayoutTemplate,
  MapPin,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wand2,
} from "lucide-react"
import Link from "next/link"
import { Logo } from "@/components/logo"
import { TemplateThumb } from "@/components/generation/starter-template-thumb"
import type { LandingPlan } from "@/lib/landing"

/*
 * Conteúdo da landing do LeadStudio. Usa container queries (@container) em vez
 * de breakpoints da janela: assim o mesmo conteúdo serve à página e ao mapa de
 * calor das configurações, desenhado na largura de cada aparelho.
 */

const steps = [
  { icon: MapPin, title: "Prospecte", body: "Escolha o nicho e a região. O LeadStudio encontra empresas em dados abertos e mostra quem ainda não tem site." },
  { icon: Wand2, title: "Gere o site", body: "Em minutos, um protótipo pronto com o nome, os serviços e o visual do negócio, a partir de modelos ou da IA." },
  { icon: CreditCard, title: "Venda a assinatura", body: "Envie o link. O cliente vê o site, assina pelo Stripe e o site vai para o ar sozinho." },
]

const features = [
  { icon: MapPin, title: "Prospecção por nicho e região", body: "Busca em dados abertos do OpenStreetMap, sem scraping, com deduplicação e pastas por nicho e cidade." },
  { icon: Kanban, title: "Pipeline do seu jeito", body: "Crie, renomeie e exclua etapas. Os cartões avançam sozinhos quando o protótipo fica pronto ou o cliente assina." },
  { icon: LayoutTemplate, title: "Modelos e IA", body: "Mais de 20 estilos visuais, com recomendações para cada nicho, ou um site escrito pela IA a partir do negócio." },
  { icon: MousePointerClick, title: "Editor visual simples", body: "Clique no texto para editar e na foto para trocar. Seções, cores, fontes e versões para quem quer ir além." },
  { icon: Globe, title: "Publicação com domínio próprio", body: "O site vai para o ar com SSL, SEO técnico e o domínio do cliente, com instruções de DNS prontas para enviar." },
  { icon: CreditCard, title: "Cobrança recorrente", body: "Planos mensais ou anuais, taxa de implantação e recebimento direto na sua conta Stripe." },
  { icon: Gift, title: "Teste grátis", body: "Ofereça dias de teste com cartão cadastrado. A cobrança começa sozinha no fim do período." },
  { icon: ClipboardList, title: "Formulário “Crie seu site”", body: "Um link para o cliente preencher os dados da empresa em etapas curtas e receber o protótipo na hora." },
  { icon: UserRound, title: "Painel do cliente", body: "Seu cliente atualiza textos, fotos, catálogo, domínio e pixels sem mexer no visual que você entregou." },
  { icon: BarChart3, title: "Métricas e mapa de calor", body: "Visitantes, origem, contatos pelo WhatsApp e onde as pessoas clicam, sem cookies." },
  { icon: Bell, title: "Notificações", body: "Saiba quando alguém assina, paga, atrasa, cancela ou quando o cliente muda o site." },
  { icon: ShieldCheck, title: "Segurança e LGPD", body: "Dados isolados por organização, permissões por papel, autenticação em dois fatores e auditoria." },
]

const audiences = [
  { title: "Agências", body: "Padronize a entrega, venda sites como assinatura e acompanhe tudo num só painel." },
  { title: "Freelancers", body: "Chegue à primeira conversa com o site pronto e transforme visitas em receita recorrente." },
  { title: "Social media", body: "Ofereça o site junto com as redes e mantenha o cliente com você todo mês." },
]

const faqs = [
  {
    q: "De onde vêm os leads?",
    a: "Da base aberta do OpenStreetMap, consultada pelos serviços oficiais. Nada de copiar dados de plataformas que proíbem isso.",
  },
  {
    q: "Preciso saber programar?",
    a: "Não. O site sai pronto de um modelo ou da IA, e você ajusta clicando nos textos e nas fotos.",
  },
  {
    q: "Como recebo dos meus clientes?",
    a: "Você conecta a sua conta Stripe e cria os planos. O cliente paga pelo link do protótipo e o dinheiro cai na sua conta.",
  },
  {
    q: "O cliente consegue editar o próprio site?",
    a: "Sim. Depois de assinar, ele cria a senha e acessa um painel só dele, sem ver os seus leads nem as suas finanças.",
  },
  {
    q: "Posso usar o domínio do meu cliente?",
    a: "Pode. O painel mostra os registros de DNS e permite enviar as instruções para quem cuida do domínio.",
  },
]

const SHOWCASE = ["vitrine", "panorama", "romantico", "luxo", "tech", "natural", "industrial", "pop"]

function money(cents: number, currency: string) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100)
}

function SectionTitle({ id, eyebrow, title, body }: { id: string; eyebrow: string; title: string; body?: string }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      <p className="text-xs font-semibold tracking-[0.14em] text-primary-text uppercase">{eyebrow}</p>
      <h2 id={id} className="mt-3 font-display text-[28px] leading-tight font-medium tracking-[-0.02em] text-balance @3xl:text-[40px]">
        {title}
      </h2>
      {body ? <p className="mt-4 text-muted-foreground text-pretty">{body}</p> : null}
    </div>
  )
}

export function LandingContent({ description, plans }: { description: string; plans: LandingPlan[] }) {
  const templates = SHOWCASE.flatMap((id) => STARTER_TEMPLATES.filter((t) => t.id === id)) as StarterTemplate[]
  return (
    <div className="@container relative isolate overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 h-[38rem] bg-[radial-gradient(60%_50%_at_50%_0%,color-mix(in_oklab,var(--primary)_28%,transparent),transparent_70%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[48rem] bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_65%)] bg-[size:64px_64px] opacity-40"
      />

      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 @2xl:px-6">
        <Logo />
        <nav aria-label="Principal" className="flex items-center gap-1 @2xl:gap-2">
          <a href="#como-funciona" className="hidden rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground @4xl:inline">
            Como funciona
          </a>
          <a href="#recursos" className="hidden rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground @4xl:inline">
            Recursos
          </a>
          {plans.length > 0 ? (
            <a href="#precos" className="hidden rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground @4xl:inline">
              Preços
            </a>
          ) : null}
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Entrar</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">Criar conta</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto flex max-w-4xl flex-col items-center px-4 pt-14 pb-16 text-center @2xl:px-6 @2xl:pt-24">
          <Badge tone="primary" className="mb-6">
            <Sparkles aria-hidden /> Prospecção + sites + assinatura
          </Badge>
          <h1 className="font-display text-[38px] leading-[1.08] font-medium tracking-[-0.025em] text-balance @2xl:text-[60px]">
            Encontre clientes.
            <br />
            <span className="text-primary-text">Entregue o site antes da reunião.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-base text-muted-foreground text-pretty @2xl:text-lg">{description}</p>
          <div className="mt-10 flex w-full flex-col gap-3 @lg:w-auto @2xl:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">
                Começar agora <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href="#como-funciona">Ver como funciona</a>
            </Button>
          </div>
        </section>

        <section aria-labelledby="como-funciona" className="mx-auto max-w-6xl scroll-mt-6 px-4 pb-20 @2xl:px-6">
          <SectionTitle id="como-funciona" eyebrow="Como funciona" title="Do mapa à assinatura em três passos" />
          <ol className="grid gap-4 @3xl:grid-cols-3">
            {steps.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="relative rounded-xl border border-border bg-surface p-6">
                <span className="absolute top-5 right-5 font-display text-3xl font-medium text-muted-foreground/30 tabular-nums" aria-hidden>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="mb-4 flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Icon aria-hidden className="size-5" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight">
                  <span className="sr-only">Passo {i + 1}: </span>
                  {title}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="recursos" className="mx-auto max-w-6xl scroll-mt-6 px-4 pb-20 @2xl:px-6">
          <SectionTitle id="recursos" eyebrow="Recursos" title="Tudo o que a operação precisa" body="Da prospecção ao pós-venda, sem planilhas nem ferramentas soltas." />
          <ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border @2xl:grid-cols-2 @4xl:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="bg-surface p-6 transition-colors hover:bg-surface-2/60">
                <div className="mb-4 flex size-9 items-center justify-center rounded-lg border border-border bg-surface-2 text-primary-text">
                  <Icon aria-hidden className="size-4" />
                </div>
                <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        {templates.length > 0 ? (
          <section aria-labelledby="modelos" className="mx-auto max-w-6xl px-4 pb-20 @2xl:px-6">
            <SectionTitle id="modelos" eyebrow="Modelos" title="Um estilo para cada negócio" body="Recomendados por nicho e trocáveis a qualquer momento, sem perder textos e fotos." />
            <ul className="grid grid-cols-2 gap-4 @3xl:grid-cols-4">
              {templates.map((t) => (
                <li key={t.id} className="overflow-hidden rounded-xl border border-border bg-surface">
                  <div aria-hidden>
                    <TemplateThumb template={t} />
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-medium">{t.label}</p>
                    <p className="text-xs text-muted-foreground">{t.tags.slice(0, 2).join(" · ")}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="para-quem" className="mx-auto max-w-6xl px-4 pb-20 @2xl:px-6">
          <SectionTitle id="para-quem" eyebrow="Para quem é" title="Feito para quem vende presença digital" />
          <ul className="grid gap-4 @3xl:grid-cols-3">
            {audiences.map((a) => (
              <li key={a.title} className="rounded-xl border border-border bg-surface p-6">
                <h3 className="text-lg font-semibold tracking-tight">{a.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{a.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {plans.length > 0 ? (
          <section aria-labelledby="precos" className="mx-auto max-w-6xl scroll-mt-6 px-4 pb-20 @2xl:px-6">
            <SectionTitle id="precos" eyebrow="Preços" title="Planos" />
            <ul className={`mx-auto grid max-w-5xl gap-4 ${plans.length > 1 ? "@3xl:grid-cols-2" : "max-w-md"} ${plans.length > 2 ? "@5xl:grid-cols-3" : ""}`}>
              {plans.map((plan) => (
                <li key={plan.id} className="flex flex-col rounded-xl border border-border bg-surface p-6">
                  <h3 className="text-lg font-semibold tracking-tight">{plan.name}</h3>
                  {plan.description ? <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p> : null}
                  <p className="mt-5 flex items-baseline gap-1">
                    <span className="font-display text-4xl font-medium tracking-tight tabular-nums">{money(plan.amountCents, plan.currency)}</span>
                    <span className="text-sm text-muted-foreground">{plan.interval === "year" ? "/ano" : "/mês"}</span>
                  </p>
                  <ul className="mt-5 grid gap-2 text-sm">
                    {plan.trialDays > 0 ? (
                      <li className="flex gap-2">
                        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" /> {plan.trialDays} dias grátis para testar
                      </li>
                    ) : null}
                    {plan.setupFeeCents > 0 ? (
                      <li className="flex gap-2">
                        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" /> Implantação de {money(plan.setupFeeCents, plan.currency)}
                        {plan.trialDays > 0 ? ", cobrada no fim do teste" : ""}
                      </li>
                    ) : null}
                    <li className="flex gap-2">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" /> Cancele quando quiser
                    </li>
                  </ul>
                  <Button asChild className="mt-6 w-full">
                    <Link href="/signup">Começar agora</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="perguntas" className="mx-auto max-w-3xl px-4 pb-20 @2xl:px-6">
          <SectionTitle id="perguntas" eyebrow="Dúvidas" title="Perguntas frequentes" />
          <div className="divide-y divide-border rounded-xl border border-border bg-surface">
            {faqs.map((f) => (
              <details key={f.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden className="text-xl leading-none text-muted-foreground transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="comecar" className="mx-auto max-w-6xl px-4 pb-24 @2xl:px-6">
          <div className="rounded-2xl border border-border bg-surface-2 px-6 py-12 text-center @3xl:py-16">
            <h2 id="comecar" className="font-display text-[28px] leading-tight font-medium tracking-[-0.02em] text-balance @3xl:text-[40px]">
              Seu próximo cliente já está no mapa.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">Crie a conta, escolha um nicho e gere o primeiro site hoje.</p>
            <Button asChild size="lg" className="mt-8">
              <Link href="/signup">
                Criar conta <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground @2xl:flex-row @2xl:px-6">
          <span>© {new Date().getFullYear()} LeadStudio AI</span>
          <span>Dados tratados conforme a LGPD.</span>
        </div>
      </footer>
    </div>
  )
}
