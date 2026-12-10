"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import Link from "next/link"
import { useState, useTransition } from "react"
import { claimSiteAccessAction } from "@/server/client-claim-actions"

export function ClaimForm({ site, session, suggestedEmail }: { site: string; session: string; suggestedEmail: string }) {
  const [email, setEmail] = useState(suggestedEmail)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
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
          const res = await claimSiteAccessAction({ site, session, email, password, confirm })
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
      <Button type="submit" size="lg" loading={pending} className="w-full">Criar acesso e abrir o painel</Button>
      <p className="text-xs text-muted-foreground">Este acesso é só para o painel do seu site.</p>
    </form>
  )
}
