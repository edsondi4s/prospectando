"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { Switch } from "@leadstudio/ui/switch"
import { toast } from "@leadstudio/ui/toaster"
import { Controller } from "react-hook-form"
import { z } from "zod"
import { FormError } from "@/components/form-error"
import { updateOrganizationAction } from "@/server/organization-actions"
import { useActionForm } from "@/lib/use-action-form"
import { orgNameSchema } from "@/lib/validation"

const schema = z.object({ orgId: z.string(), name: orgNameSchema, requireMfa: z.boolean() })

export function GeneralSettingsForm(props: {
  orgId: string
  slug: string
  name: string
  requireMfa: boolean
  canManage: boolean
  sessionIsAal2: boolean
}) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema,
    defaultValues: { orgId: props.orgId, name: props.name, requireMfa: props.requireMfa },
    action: updateOrganizationAction,
    onSuccess: ({ message }) => {
      toast.success(message ?? "Salvo.")
      form.reset(form.getValues())
    },
  })
  const disabled = !props.canManage
  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Geral</CardTitle>
          <CardDescription>
            {props.canManage ? "Somente administradores podem alterar estes dados." : "Visualização — apenas administradores podem editar."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <FormError message={formError} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="name" label="Nome" error={form.formState.errors.name?.message}>
              {(p) => <Input {...p} disabled={disabled} {...form.register("name")} />}
            </Field>
            <Field id="slug" label="Identificador" description="Não pode ser alterado.">
              {(p) => <Input {...p} value={props.slug} readOnly disabled className="font-mono text-[13px]" />}
            </Field>
          </div>
          <div className="flex items-start justify-between gap-6 rounded-md border border-border p-4">
            <div className="grid gap-1">
              <label htmlFor="requireMfa" className="text-sm font-medium">
                Exigir verificação em duas etapas
              </label>
              <p className="text-sm text-muted-foreground">
                Membros só acessam os dados da organização após verificar o MFA na sessão atual. Aplicado também nas políticas do banco.
              </p>
              {props.canManage && !props.requireMfa && !props.sessionIsAal2 ? (
                <Alert tone="warning" className="mt-2">
                  Para ativar, primeiro habilite o MFA na sua conta e verifique a sessão atual.
                </Alert>
              ) : null}
            </div>
            <Controller
              control={form.control}
              name="requireMfa"
              render={({ field }) => (
                <Switch
                  id="requireMfa"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={disabled || (!props.requireMfa && !props.sessionIsAal2)}
                />
              )}
            />
          </div>
        </CardContent>
        {props.canManage ? (
          <CardFooter>
            <Button type="submit" loading={pending} disabled={!form.formState.isDirty}>
              Salvar alterações
            </Button>
          </CardFooter>
        ) : null}
      </Card>
    </form>
  )
}
