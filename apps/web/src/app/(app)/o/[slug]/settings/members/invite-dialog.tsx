"use client"

import { ORG_ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS } from "@leadstudio/security"
import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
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
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { Copy, UserPlus } from "lucide-react"
import * as React from "react"
import { z } from "zod"
import { FormError } from "@/components/form-error"
import { inviteMemberAction, type InvitationCreated } from "@/server/organization-actions"
import { useActionForm } from "@/lib/use-action-form"
import { emailSchema, roleSchema } from "@/lib/validation"

const schema = z.object({ orgId: z.string(), email: emailSchema, role: roleSchema })

export function InviteMemberDialog({ orgId, emailConfigured }: { orgId: string; emailConfigured: boolean }) {
  const [open, setOpen] = React.useState(false)
  const [created, setCreated] = React.useState<InvitationCreated | null>(null)
  const { form, onSubmit, pending, formError } = useActionForm({
    schema,
    defaultValues: { orgId, email: "", role: "sales" },
    action: inviteMemberAction,
    onSuccess: ({ data }) => {
      setCreated(data)
      if (data.delivered) toast.success(`Convite enviado para ${data.email}.`)
    },
  })
  const role = form.watch("role")

  const reset = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setCreated(null)
      form.reset({ orgId, email: "", role: "sales" })
    }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden /> Convidar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convidar membro</DialogTitle>
          <DialogDescription>A pessoa receberá acesso após aceitar o convite com o mesmo e-mail.</DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="grid gap-4">
            {created.delivered ? (
              <Alert tone="success">Convite enviado para {created.email}.</Alert>
            ) : (
              <Alert tone="warning" title={created.deliveryIssue === "not_configured" ? "Envio de e-mail não configurado" : "Falha no envio do e-mail"}>
                Copie o link abaixo e envie para {created.email} por um canal seguro. Ele não será exibido novamente.
              </Alert>
            )}
            <div className="flex gap-2">
              <Input readOnly value={created.link} aria-label="Link do convite" className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button
                variant="secondary"
                size="icon"
                aria-label="Copiar link"
                onClick={async () => {
                  await navigator.clipboard.writeText(created.link)
                  toast.success("Link copiado.")
                }}
              >
                <Copy />
              </Button>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Concluir</Button>
              </DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="grid gap-5">
            <FormError message={formError} />
            {!emailConfigured ? (
              <Alert tone="info">O envio de e-mails não está configurado; você receberá o link para enviar manualmente.</Alert>
            ) : null}
            <Field id="invite-email" label="E-mail" error={form.formState.errors.email?.message}>
              {(p) => <Input {...p} type="email" autoComplete="off" autoFocus {...form.register("email")} />}
            </Field>
            <Field id="invite-role" label="Papel" description={ROLE_DESCRIPTIONS[role]}>
              {(p) => (
                <NativeSelect {...p} {...form.register("role")}>
                  {ORG_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary" type="button">
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" loading={pending}>
                Criar convite
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
