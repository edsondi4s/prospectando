"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import Link from "next/link"
import { useState, useTransition } from "react"
import { claimSiteAccessAction } from "@/server/client-claim-actions"

export function ClaimForm({ site, session, suggestedEmail, agencyName }: { site: string; session: string; suggestedEmail: string; agencyName: string }) {
  const [email, setEmail] = useState(suggestedEmail)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [allowCatalog, setAllowCatalog] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [existing, setExisting] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (existing) {
    return (
      <div className="grid gap-4">
        <Alert tone="info">{existing}</Alert>
        <Button asChild><Link href="/login?next=/cliente">Entrar com minha senha</Link></Button>
        <p className="text-xs text-muted-foreground">Esqueceu a senha? Use “Esqueceu a senha?” na tela de entrada.</p>
      </div>
    )
  }

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        setFieldErrors({})
        start(async () => {
          const res = await claimSiteAccessAction({ site, session, email, password, confirm, allowCatalog })
          if (!res) return
          if (res.ok) setExisting(res.message ?? "Entre com a senha da sua conta.")
          else {
            setError(res.fieldErrors ? null : res.error)
            setFieldErrors(res.fieldErrors ?? {})
          }
        })
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field id="email" label="E-mail de acesso" description="Sugerimos o e-mail usado no pagamento. Você pode trocar." error={fieldErrors.email}>
        {(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field id="password" label="Crie uma senha" description="Mínimo de 12 caracteres, com maiúscula, minúscula e número." error={fieldErrors.password}>
        {(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field id="confirm" label="Repita a senha" error={fieldErrors.confirm}>
        {(p) => <Input {...p} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      </Field>
      <label htmlFor="allow-catalog" className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-2/50 p-3 text-sm">
        <input
          id="allow-catalog"
          type="checkbox"
          checked={allowCatalog}
          onChange={(e) => setAllowCatalog(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
        />
        <span className="grid gap-0.5">
          <span className="font-medium">Permitir que {agencyName} cadastre meus produtos e serviços</span>
          <span className="text-xs text-muted-foreground">Opcional. Sem essa permissão, só você vê e altera o catálogo do site. Você pode mudar isso depois no painel.</span>
        </span>
      </label>
      <Button type="submit" size="lg" loading={pending} className="w-full">Criar acesso e abrir o painel</Button>
      <p className="text-xs text-muted-foreground">Este acesso é só para o painel do seu site.</p>
    </form>
  )
}
