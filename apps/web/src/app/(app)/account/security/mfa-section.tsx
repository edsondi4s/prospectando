"use client"

import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadstudio/ui/dialog"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { KeyRound, Smartphone } from "lucide-react"
import * as React from "react"
import { FormError } from "@/components/form-error"
import {
  confirmMfaEnrollmentAction,
  removeMfaFactorAction,
  startMfaEnrollmentAction,
  type MfaEnrollment,
} from "@/server/account-actions"

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" })

function EnrollDialog() {
  const [open, setOpen] = React.useState(false)
  const [enrollment, setEnrollment] = React.useState<MfaEnrollment | null>(null)
  const [name, setName] = React.useState("Aplicativo autenticador")
  const [code, setCode] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  const start = () =>
    startTransition(async () => {
      setError(null)
      const result = await startMfaEnrollmentAction({ friendlyName: name })
      if (result.ok) setEnrollment(result.data)
      else setError(result.error)
    })

  const confirm = () =>
    startTransition(async () => {
      if (!enrollment) return
      setError(null)
      const result = await confirmMfaEnrollmentAction({ factorId: enrollment.factorId, code })
      if (result.ok) {
        toast.success(result.message)
        setOpen(false)
        setEnrollment(null)
        setCode("")
      } else setError(result.error)
    })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setEnrollment(null)
          setCode("")
          setError(null)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Smartphone aria-hidden /> Adicionar autenticador
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configurar autenticador</DialogTitle>
          <DialogDescription>Use Google Authenticator, 1Password, Authy ou similar (TOTP).</DialogDescription>
        </DialogHeader>
        <FormError message={error} />
        {!enrollment ? (
          <>
            <Field id="factor-name" label="Nome do dispositivo">
              {(p) => <Input {...p} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancelar</Button>
              </DialogClose>
              <Button onClick={start} loading={pending} disabled={!name.trim()}>
                Continuar
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              confirm()
            }}
          >
            <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-white p-4">
              {/* QR code SVG (data URI) gerado pelo Supabase Auth. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enrollment.qrCode} alt="QR code para configurar o autenticador" width={180} height={180} />
            </div>
            <details className="text-sm text-muted-foreground">
              <summary className="cursor-pointer">Não consegue ler o QR code?</summary>
              <p className="mt-2">Digite esta chave no aplicativo:</p>
              <code className="mt-1 block rounded-md bg-surface-2 p-2 font-mono text-xs break-all text-foreground">{enrollment.secret}</code>
            </details>
            <Field id="enroll-code" label="Código de 6 dígitos">
              {(p) => (
                <Input
                  {...p}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  className="text-center font-mono text-lg tracking-[0.4em]"
                />
              )}
            </Field>
            <DialogFooter>
              <Button type="submit" loading={pending} disabled={code.length !== 6}>
                Ativar
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function RemoveFactor({ id, name, sessionIsAal2 }: { id: string; name: string; sessionIsAal2: boolean }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Button
      variant="danger-ghost"
      size="sm"
      loading={pending}
      disabled={!sessionIsAal2}
      title={sessionIsAal2 ? undefined : "Verifique o MFA nesta sessão para remover"}
      onClick={() =>
        startTransition(async () => {
          const result = await removeMfaFactorAction({ factorId: id })
          if (result.ok) toast.success(result.message)
          else toast.error(result.error)
        })
      }
      aria-label={`Remover ${name}`}
    >
      Remover
    </Button>
  )
}

export function MfaSection({
  factors,
  sessionIsAal2,
}: {
  factors: { id: string; name: string; createdAt: string }[]
  sessionIsAal2: boolean
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            Verificação em duas etapas
            {factors.length > 0 ? <Badge tone="success">Ativa</Badge> : <Badge tone="warning">Desativada</Badge>}
          </CardTitle>
          <CardDescription>Exige um código do seu aplicativo autenticador ao entrar.</CardDescription>
        </div>
        <EnrollDialog />
      </CardHeader>
      <CardContent>
        {factors.length > 0 ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {factors.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex items-center gap-3">
                  <KeyRound aria-hidden className="size-4 text-muted-foreground" />
                  <div className="grid">
                    <span className="text-sm font-medium">{f.name}</span>
                    <span className="text-xs text-muted-foreground">Adicionado em {dateFormat.format(new Date(f.createdAt))}</span>
                  </div>
                </div>
                <RemoveFactor id={f.id} name={f.name} sessionIsAal2={sessionIsAal2} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum autenticador configurado.</p>
        )}
      </CardContent>
    </Card>
  )
}
