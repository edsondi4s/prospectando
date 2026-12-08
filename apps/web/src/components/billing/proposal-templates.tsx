"use client"

import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { cn } from "@leadstudio/ui/cn"
import { Mail, MessageCircle, Plus, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { PROPOSAL_VARIABLES, renderProposal, type ProposalValues } from "@/lib/billing/proposal"
import { deleteProposalTemplateAction, saveProposalTemplateAction } from "@/server/proposal-actions"

export interface TemplateView {
  id: string
  name: string
  subject: string
  emailBody: string
  whatsappBody: string
  isDefault: boolean
}

const SAMPLE: ProposalValues = {
  cliente: "Padaria Pão Quente",
  link: "https://exemplo.com/p/…",
  plano: "Site Essencial",
  valor: "R$ 99,90/mês",
  vendedor: "Ana",
  empresa: "Sua agência",
}

const textareaClass =
  "min-h-40 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-danger"

/** Insere {{variavel}} na posição do cursor do campo de texto. */
function insertAt(el: HTMLTextAreaElement | HTMLInputElement | null, value: string, token: string, onChange: (v: string) => void) {
  const start = el?.selectionStart ?? value.length
  const end = el?.selectionEnd ?? value.length
  onChange(value.slice(0, start) + token + value.slice(end))
  requestAnimationFrame(() => {
    el?.focus()
    el?.setSelectionRange(start + token.length, start + token.length)
  })
}

function Editor({ orgId, template, onSaved, onDeleted }: { orgId: string; template: TemplateView | null; onSaved: (id: string) => void; onDeleted: () => void }) {
  const [form, setForm] = React.useState({
    name: template?.name ?? "",
    subject: template?.subject ?? "",
    emailBody: template?.emailBody ?? "",
    whatsappBody: template?.whatsappBody ?? "",
    isDefault: template?.isDefault ?? false,
  })
  const [focused, setFocused] = React.useState<"subject" | "emailBody" | "whatsappBody">("emailBody")
  const refs = {
    subject: React.useRef<HTMLInputElement>(null),
    emailBody: React.useRef<HTMLTextAreaElement>(null),
    whatsappBody: React.useRef<HTMLTextAreaElement>(null),
  }
  const [error, setError] = React.useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [pending, startTransition] = React.useTransition()
  const [deleting, startDelete] = React.useTransition()
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }))

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const r = await saveProposalTemplateAction({ orgId, templateId: template?.id ?? null, ...form })
      if (r.ok) {
        toast.success(r.message ?? "Salvo.")
        setFieldErrors({})
        onSaved(r.data.id)
      } else {
        setError(r.error)
        setFieldErrors(r.fieldErrors ?? {})
      }
    })
  }

  return (
    <form onSubmit={save} noValidate className="grid gap-5">
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field id="tpl-name" label="Nome do modelo" error={fieldErrors.name}>
          {(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} placeholder="Ex.: Proposta padrão" />}
        </Field>
        <label className="flex h-9 items-center gap-2 text-sm">
          <Switch checked={form.isDefault} onCheckedChange={(v) => set("isDefault", v)} aria-label="Modelo padrão" /> Modelo padrão
        </label>
      </div>

      <div className="grid gap-2">
        <p className="text-xs font-medium text-muted-foreground">Variáveis (clique para inserir no campo selecionado)</p>
        <div className="flex flex-wrap gap-1.5">
          {PROPOSAL_VARIABLES.map((v) => (
            <button
              key={v.key}
              type="button"
              title={v.label}
              onClick={() => insertAt(refs[focused].current, form[focused], `{{${v.key}}}`, (value) => set(focused, value))}
              className="rounded-md border border-border bg-surface-2 px-2 py-0.5 font-mono text-xs hover:border-primary hover:text-primary-text"
            >
              {`{{${v.key}}}`}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Mail aria-hidden className="size-4" /> E-mail
          </h3>
          <Field id="tpl-subject" label="Assunto" error={fieldErrors.subject}>
            {(p) => <Input {...p} ref={refs.subject} value={form.subject} onFocus={() => setFocused("subject")} onChange={(e) => set("subject", e.target.value)} maxLength={200} />}
          </Field>
          <Field id="tpl-email" label="Texto" error={fieldErrors.emailBody}>
            {(p) => (
              <textarea
                {...p}
                ref={refs.emailBody}
                className={cn(textareaClass, "min-h-56")}
                value={form.emailBody}
                onFocus={() => setFocused("emailBody")}
                onChange={(e) => set("emailBody", e.target.value)}
                maxLength={8000}
              />
            )}
          </Field>
          <h3 className="flex items-center gap-2 pt-2 text-sm font-semibold">
            <MessageCircle aria-hidden className="size-4" /> WhatsApp
          </h3>
          <Field id="tpl-whatsapp" label="Mensagem" error={fieldErrors.whatsappBody}>
            {(p) => (
              <textarea
                {...p}
                ref={refs.whatsappBody}
                className={textareaClass}
                value={form.whatsappBody}
                onFocus={() => setFocused("whatsappBody")}
                onChange={(e) => set("whatsappBody", e.target.value)}
                maxLength={3000}
              />
            )}
          </Field>
        </div>

        <div className="grid content-start gap-3">
          <p className="text-xs font-medium text-muted-foreground">Pré-visualização com dados de exemplo</p>
          <div className="rounded-lg border border-border bg-surface-2/50 p-4 text-sm">
            <p className="mb-3 border-b border-border pb-2 font-medium">{renderProposal(form.subject, SAMPLE) || "Assunto"}</p>
            <p className="whitespace-pre-wrap">{renderProposal(form.emailBody, SAMPLE) || "…"}</p>
          </div>
          <div className="max-w-sm justify-self-end rounded-2xl rounded-tr-sm bg-[#d9fdd3] p-3 text-sm whitespace-pre-wrap text-[#111b21] shadow-xs">
            {renderProposal(form.whatsappBody, SAMPLE) || "…"}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-2">
        {template ? (
          <Button
            type="button"
            variant="danger-ghost"
            loading={deleting}
            onClick={() => {
              if (!window.confirm(`Excluir o modelo “${template.name}”?`)) return
              startDelete(async () => {
                const r = await deleteProposalTemplateAction({ orgId, templateId: template.id })
                if (r.ok) {
                  toast.success(r.message ?? "Excluído.")
                  onDeleted()
                } else toast.error(r.error)
              })
            }}
          >
            <Trash2 aria-hidden /> Excluir modelo
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" loading={pending}>
          Salvar modelo
        </Button>
      </div>
    </form>
  )
}

/** Lista de modelos + editor com variáveis e pré-visualização. */
export function ProposalTemplatesManager({ orgId, templates, canEdit }: { orgId: string; templates: TemplateView[]; canEdit: boolean }) {
  const router = useRouter()
  const [selected, setSelected] = React.useState<string | "new">(templates[0]?.id ?? "new")
  const current = selected === "new" ? null : (templates.find((t) => t.id === selected) ?? null)

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <nav aria-label="Modelos" className="grid content-start gap-1">
        {templates.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSelected(t.id)}
            aria-current={selected === t.id ? "true" : undefined}
            className={cn(
              "flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2",
              selected === t.id && "bg-surface-2 font-medium shadow-[inset_0_0_0_1px_var(--border)]",
            )}
          >
            <span className="truncate">{t.name}</span>
            {t.isDefault ? <Badge tone="primary">Padrão</Badge> : null}
          </button>
        ))}
        {canEdit ? (
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => setSelected("new")}>
            <Plus aria-hidden /> Novo modelo
          </Button>
        ) : null}
      </nav>
      <Card>
        <CardHeader>
          <CardTitle>{current ? current.name : "Novo modelo"}</CardTitle>
          <CardDescription>O link da prévia é criado na hora do envio e entra no lugar de {"{{link}}"}.</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <Editor
              key={current?.id ?? "new"}
              orgId={orgId}
              template={current}
              onSaved={(id) => {
                setSelected(id)
                router.refresh()
              }}
              onDeleted={() => {
                setSelected("new")
                router.refresh()
              }}
            />
          ) : current ? (
            <div className="grid gap-3 text-sm whitespace-pre-wrap">
              <p className="font-medium">{current.subject}</p>
              <p>{current.emailBody}</p>
              <p className="text-muted-foreground">{current.whatsappBody}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
