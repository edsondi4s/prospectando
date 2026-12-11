"use client"

import { NICHE_CATALOG } from "@leadstudio/core/niches"
import { recommendedTemplates, STARTER_TEMPLATES, type StarterTemplateId } from "@leadstudio/site-schema"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Field } from "@leadstudio/ui/field"
import { Input, Textarea } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { Spinner } from "@leadstudio/ui/spinner"
import { ArrowLeft, ArrowRight, Check, Plus, Search, Sparkles, X } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { TemplateThumb } from "@/components/generation/starter-template-thumb"
import { NicheIcon } from "@/components/leads/niche-icon"
import { submitIntakeAction } from "@/server/intake-actions"
import type { IntakeForm } from "./page"

const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"]
const POPULAR = ["Restaurante", "Salão de beleza", "Barbearia", "Clínica odontológica", "Pet shop", "Academia", "Padaria", "Oficina mecânica", "Loja de roupas", "Pizzaria", "Estética", "Advocacia"]

interface Draft {
  name: string
  niche: string
  city: string
  state: string
  address: string
  phone: string
  email: string
  slogan: string
  about: string
  services: string[]
  templateId: StarterTemplateId | ""
}

const EMPTY: Draft = { name: "", niche: "", city: "", state: "", address: "", phone: "", email: "", slogan: "", about: "", services: [], templateId: "" }

const STEPS = [
  { title: "Qual é o nome do seu negócio?", hint: "É o nome que vai aparecer no topo do site." },
  { title: "Que tipo de negócio é?", hint: "Usamos isso para escolher textos, fotos e o visual." },
  { title: "Onde fica?", hint: "Seus clientes vão ver a cidade no site." },
  { title: "Como os clientes falam com você?", hint: "O botão de WhatsApp do site vai para este número." },
  { title: "Conte um pouco sobre o negócio", hint: "Opcional. Se preferir, usamos um texto pronto que você edita depois." },
  { title: "O que você oferece?", hint: "Opcional. Liste de 2 a 8 serviços ou produtos principais." },
  { title: "Escolha o estilo do site", hint: "Separamos os que mais combinam com o seu tipo de negócio." },
  { title: "Tudo pronto para criar", hint: "Confira os dados. Você poderá mudar tudo depois." },
] as const

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100)
const phoneDigits = (v: string) => v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")

function maskPhone(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

/** Erro do passo atual (null = pode avançar). */
function stepError(step: number, d: Draft): Record<string, string> | null {
  const e: Record<string, string> = {}
  if (step === 0 && d.name.trim().length < 2) e.name = "Informe o nome do negócio."
  if (step === 1 && d.niche.trim().length < 2) e.niche = "Escolha ou digite o tipo de negócio."
  if (step === 2) {
    if (d.city.trim().length < 2) e.city = "Informe a cidade."
    if (!d.state) e.state = "Escolha o estado."
  }
  if (step === 3) {
    const n = phoneDigits(d.phone).length
    if (n !== 10 && n !== 11) e.phone = "Informe um WhatsApp com DDD."
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) e.email = "E-mail inválido."
  }
  if (step === 5 && d.services.filter((s) => s.trim()).length === 1) e.services = "Informe pelo menos dois itens ou deixe em branco."
  if (step === 6 && !d.templateId) e.templateId = "Escolha um estilo."
  return Object.keys(e).length ? e : null
}

/** Formulário em etapas curtas: no fim, cria o site e leva para a prévia. */
export function IntakeWizard({ slug, form }: { slug: string; form: IntakeForm }) {
  const storageKey = `leadstudio:intake:${slug}`
  const [step, setStep] = React.useState(0)
  const [draft, setDraft] = React.useState<Draft>(EMPTY)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [consent, setConsent] = React.useState(false)
  const [honeypot, setHoneypot] = React.useState("")
  const [failure, setFailure] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  const startedAt = React.useRef(0)
  const heading = React.useRef<HTMLHeadingElement>(null)
  const router = useRouter()

  // Rascunho salvo no navegador: quem fecha a aba continua de onde parou.
  React.useEffect(() => {
    startedAt.current = Date.now()
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Draft>
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura o rascunho uma vez, depois de montar
        setDraft({ ...EMPTY, ...saved, services: Array.isArray(saved.services) ? saved.services.slice(0, 8) : [] })
      }
    } catch {
      /* sem armazenamento: segue sem rascunho */
    }
  }, [storageKey])

  React.useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(draft))
    } catch {
      /* ignora */
    }
  }, [draft, storageKey])

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => {
      if (!(key in e)) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  const go = (next: number) => {
    setStep(next)
    setFailure(null)
    requestAnimationFrame(() => heading.current?.focus())
  }

  const recommended = React.useMemo(() => recommendedTemplates({ name: draft.name || "Negócio", niche: draft.niche, category: draft.niche }), [draft.name, draft.niche])
  const recTemplates = recommended.ids.map((id) => STARTER_TEMPLATES.find((t) => t.id === id)).filter((t): t is (typeof STARTER_TEMPLATES)[number] => Boolean(t))

  const next = () => {
    const e = stepError(step, draft)
    if (e) {
      setErrors(e)
      return
    }
    // O estilo marcado precisa estar entre os recomendados para o tipo escolhido.
    if (step === 5 && !recommended.ids.some((id) => id === draft.templateId)) set("templateId", recommended.ids[0] ?? "editorial")
    go(Math.min(step + 1, STEPS.length - 1))
  }

  const submit = () => {
    if (!consent) {
      setErrors({ consent: "É preciso aceitar para continuar." })
      return
    }
    startTransition(async () => {
      setFailure(null)
      const result = await submitIntakeAction({
        slug,
        website: honeypot,
        startedAt: startedAt.current,
        name: draft.name,
        niche: draft.niche,
        slogan: draft.slogan,
        about: draft.about,
        services: draft.services.map((s) => s.trim()).filter(Boolean),
        city: draft.city,
        state: draft.state,
        address: draft.address,
        phone: draft.phone,
        email: draft.email.trim(),
        templateId: draft.templateId,
        consent: true,
      })
      if (!result.ok) {
        setFailure(result.error)
        if (result.fieldErrors) setErrors(result.fieldErrors)
        return
      }
      try {
        window.localStorage.removeItem(storageKey)
      } catch {
        /* ignora */
      }
      router.push(result.data.previewPath)
    })
  }

  const progress = Math.round(((step + 1) / STEPS.length) * 100)
  const plan = form.plan
  const current = STEPS[step] ?? STEPS[0]

  if (pending) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center" role="status" aria-live="polite">
        <Spinner className="size-8" />
        <p className="font-display text-xl">Montando o site de {draft.name}…</p>
        <p className="text-sm text-muted-foreground">Escolhendo fotos, textos e cores. Leva alguns segundos.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 py-6 sm:py-10">
      <header className="flex items-center justify-between gap-3">
        <p className="truncate text-sm font-medium">{form.orgName}</p>
        <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
          Etapa {step + 1} de {STEPS.length}
        </p>
      </header>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso">
        <div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${progress}%` }} />
      </div>

      {step === 0 ? (
        <div className="mt-8 grid gap-2">
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-text">
            <Sparkles aria-hidden className="size-4" /> {form.headline ?? "Crie o site do seu negócio em poucos minutos"}
          </p>
          <p className="text-sm text-muted-foreground">
            {form.intro ??
              `Responda algumas perguntas rápidas e veja seu site pronto na hora.${plan && plan.trialDays > 0 ? ` Depois, teste por ${String(plan.trialDays)} dias grátis.` : ""}`}
          </p>
        </div>
      ) : null}

      <form
        className="mt-8 flex flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          if (step === STEPS.length - 1) submit()
          else next()
        }}
        noValidate
      >
        <h1 ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight outline-none sm:text-3xl">
          {current.title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{current.hint}</p>

        {/* Campo-armadilha para robôs: escondido de pessoas e leitores de tela. */}
        <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
          <label>
            Não preencha
            <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} name="website" />
          </label>
        </div>

        <div className="mt-6 grid gap-5">
          {step === 0 ? (
            <Field id="name" label="Nome do negócio" error={errors.name}>
              {(p) => <Input {...p} autoFocus autoComplete="organization" maxLength={120} value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Pizzaria Bella Napoli" />}
            </Field>
          ) : null}

          {step === 1 ? <NicheStep value={draft.niche} onChange={(v) => set("niche", v)} error={errors.niche} /> : null}

          {step === 2 ? (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
                <Field id="city" label="Cidade" error={errors.city}>
                  {(p) => <Input {...p} autoComplete="address-level2" maxLength={120} value={draft.city} onChange={(e) => set("city", e.target.value)} placeholder="Ex.: Fortaleza" />}
                </Field>
                <Field id="state" label="Estado" error={errors.state}>
                  {(p) => (
                    <NativeSelect {...p} value={draft.state} onChange={(e) => set("state", e.target.value)}>
                      <option value="">UF</option>
                      {UFS.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </div>
              <Field id="address" label="Endereço (opcional)" description="Deixe em branco se atende só online ou em domicílio.">
                {(p) => <Input {...p} autoComplete="street-address" maxLength={400} value={draft.address} onChange={(e) => set("address", e.target.value)} placeholder="Rua, número e bairro" />}
              </Field>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <Field id="phone" label="WhatsApp com DDD" error={errors.phone}>
                {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel-national" value={draft.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} placeholder="(85) 99999-0000" />}
              </Field>
              <Field id="email" label="E-mail (opcional)" error={errors.email} description="Para receber o link do seu site.">
                {(p) => <Input {...p} type="email" inputMode="email" autoComplete="email" maxLength={254} value={draft.email} onChange={(e) => set("email", e.target.value)} placeholder="voce@exemplo.com" />}
              </Field>
            </>
          ) : null}

          {step === 4 ? (
            <>
              <Field id="slogan" label="Frase de destaque (opcional)" description={`${String(draft.slogan.length)}/200`}>
                {(p) => <Input {...p} maxLength={200} value={draft.slogan} onChange={(e) => set("slogan", e.target.value)} placeholder="Ex.: Pizza artesanal no forno a lenha" />}
              </Field>
              <Field id="about" label="Sobre o negócio (opcional)" description={`${String(draft.about.length)}/600`}>
                {(p) => (
                  <Textarea {...p} rows={4} maxLength={600} value={draft.about} onChange={(e) => set("about", e.target.value)} placeholder="Há quanto tempo existe, o que torna o negócio especial, como é o atendimento…" />
                )}
              </Field>
            </>
          ) : null}

          {step === 5 ? <ServicesStep items={draft.services} onChange={(v) => set("services", v)} error={errors.services} /> : null}

          {step === 6 ? (
            <fieldset className="grid gap-3">
              <legend className="sr-only">Estilo do site</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {recTemplates.map((t) => {
                  const selected = draft.templateId === t.id
                  return (
                    <label
                      key={t.id}
                      className={cn(
                        "relative grid cursor-pointer gap-2 rounded-lg border p-2 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        selected ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                      )}
                    >
                      <input type="radio" name="template" value={t.id} checked={selected} onChange={() => set("templateId", t.id)} className="sr-only" />
                      <TemplateThumb template={t} />
                      <span className="flex items-center justify-between gap-2 px-0.5 text-sm font-semibold">
                        {t.label}
                        {selected ? <Check aria-hidden className="size-4 text-primary-text" /> : null}
                      </span>
                      <span className="px-0.5 text-xs text-muted-foreground">{t.description}</span>
                    </label>
                  )
                })}
              </div>
              {errors.templateId ? <p role="alert" className="text-xs font-medium text-danger-text">{errors.templateId}</p> : null}
            </fieldset>
          ) : null}

          {step === 7 ? (
            <div className="grid gap-4">
              <dl className="grid gap-2 rounded-lg border p-4 text-sm">
                <Summary label="Negócio" value={draft.name} onEdit={() => go(0)} />
                <Summary label="Tipo" value={draft.niche} onEdit={() => go(1)} />
                <Summary label="Local" value={`${draft.city} - ${draft.state}`} onEdit={() => go(2)} />
                <Summary label="WhatsApp" value={draft.phone} onEdit={() => go(3)} />
                <Summary label="Estilo" value={STARTER_TEMPLATES.find((t) => t.id === draft.templateId)?.label ?? ""} onEdit={() => go(6)} />
              </dl>
              {plan ? (
                <div className="rounded-lg bg-muted/60 p-4 text-sm">
                  <p className="font-medium">
                    {plan.trialDays > 0 ? `${String(plan.trialDays)} dias grátis, depois ` : ""}
                    {money(plan.amountCents)} {plan.interval === "year" ? "por ano" : "por mês"}
                    {plan.setupFeeCents > 0 ? ` + ${money(plan.setupFeeCents)} de implantação` : ""}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Primeiro você vê o site pronto. Só depois decide se quer {plan.trialDays > 0 ? "começar o teste" : "assinar"}.
                  </p>
                </div>
              ) : null}
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked)
                    setErrors((er) => {
                      const n = { ...er }
                      delete n.consent
                      return n
                    })
                  }}
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? "consent-error" : undefined}
                />
                <span>
                  Autorizo {form.orgName} a usar estes dados para criar meu site e entrar em contato comigo pelo WhatsApp ou e-mail informados.
                </span>
              </label>
              {errors.consent ? (
                <p id="consent-error" role="alert" className="text-xs font-medium text-danger-text">
                  {errors.consent}
                </p>
              ) : null}
            </div>
          ) : null}

          {failure ? <Alert tone="danger">{failure}</Alert> : null}
        </div>

        <div className="sticky bottom-0 mt-auto flex items-center justify-between gap-3 bg-background pt-8 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {step > 0 ? (
            <Button type="button" variant="ghost" onClick={() => go(step - 1)}>
              <ArrowLeft aria-hidden /> Voltar
            </Button>
          ) : (
            <span />
          )}
          {step === STEPS.length - 1 ? (
            <Button type="submit" size="lg">
              <Sparkles aria-hidden /> Criar meu site
            </Button>
          ) : (
            <Button type="submit" size="lg">
              {step === 4 || step === 5 ? (isEmptyOptional(step, draft) ? "Pular" : "Continuar") : "Continuar"} <ArrowRight aria-hidden />
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}

function isEmptyOptional(step: number, d: Draft) {
  if (step === 4) return !d.slogan.trim() && !d.about.trim()
  return d.services.every((s) => !s.trim())
}

function Summary({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium">{value}</span>
        <button type="button" onClick={onEdit} className="shrink-0 text-xs font-medium text-primary-text underline underline-offset-2">
          Editar<span className="sr-only"> {label.toLowerCase()}</span>
        </button>
      </dd>
    </div>
  )
}

function NicheStep({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string | undefined }) {
  const [query, setQuery] = React.useState("")
  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  const q = norm(query.trim())
  const options = q
    ? NICHE_CATALOG.filter((n) => norm(n.label).includes(q) || n.aliases.some((a) => a.includes(q))).map((n) => n.label).slice(0, 12)
    : POPULAR.filter((p) => NICHE_CATALOG.some((n) => n.label === p))
  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Buscar tipo de negócio"
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Busque: pizzaria, dentista, oficina…"
          maxLength={80}
        />
      </div>
      <div role="radiogroup" aria-label="Tipo de negócio" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((label) => {
          const selected = value === label
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(label)}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                selected ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted/50",
              )}
            >
              <NicheIcon niche={label} className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{label}</span>
            </button>
          )
        })}
      </div>
      {q && options.length === 0 ? (
        <Button type="button" variant="secondary" onClick={() => onChange(query.trim().slice(0, 80))}>
          Usar “{query.trim().slice(0, 80)}”
        </Button>
      ) : null}
      {value && !options.includes(value) ? (
        <p className="text-sm">
          Selecionado: <span className="font-medium">{value}</span>
        </p>
      ) : null}
      {error ? <p role="alert" className="text-xs font-medium text-danger-text">{error}</p> : null}
    </div>
  )
}

function ServicesStep({ items, onChange, error }: { items: string[]; onChange: (v: string[]) => void; error?: string | undefined }) {
  const list = items.length ? items : ["", ""]
  return (
    <div className="grid gap-2">
      {list.map((value, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label={`Serviço ou produto ${String(i + 1)}`}
            maxLength={80}
            value={value}
            onChange={(e) => onChange(list.map((v, j) => (j === i ? e.target.value : v)))}
            placeholder={i === 0 ? "Ex.: Pizza margherita" : i === 1 ? "Ex.: Entrega em domicílio" : "Outro item"}
          />
          {list.length > 2 ? (
            <Button type="button" variant="ghost" size="icon" aria-label={`Remover item ${String(i + 1)}`} onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <X aria-hidden />
            </Button>
          ) : null}
        </div>
      ))}
      {list.length < 8 ? (
        <Button type="button" variant="secondary" className="justify-self-start" onClick={() => onChange([...list, ""])}>
          <Plus aria-hidden /> Adicionar item
        </Button>
      ) : null}
      {error ? <p role="alert" className="text-xs font-medium text-danger-text">{error}</p> : null}
    </div>
  )
}
