"use client"

import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { changePasswordAction } from "@/server/account-actions"
import { useActionForm } from "@/lib/use-action-form"
import { changePasswordSchema } from "@/lib/validation"

export function PasswordSection() {
  const [needsNonce, setNeedsNonce] = React.useState(false)
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: changePasswordSchema,
    defaultValues: { password: "", confirm: "", nonce: "" },
    action: changePasswordAction,
    onSuccess: ({ data, message }) => {
      if (data.needsNonce) {
        setNeedsNonce(true)
        toast.info(message ?? "Verifique seu e-mail.")
        return
      }
      setNeedsNonce(false)
      form.reset({ password: "", confirm: "", nonce: "" })
      toast.success(message ?? "Senha alterada.")
    },
  })
  const { errors } = form.formState
  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Senha</CardTitle>
          <CardDescription>Ao alterar a senha, as demais sessões são encerradas.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormError message={formError} />
          </div>
          <Field id="new-password" label="Nova senha" error={errors.password?.message}>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("password")} />}
          </Field>
          <Field id="confirm-password" label="Confirmar nova senha" error={errors.confirm?.message}>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
          </Field>
          {needsNonce ? (
            <Field id="nonce" label="Código enviado por e-mail" error={errors.nonce?.message} className="sm:col-span-2">
              {(p) => <Input {...p} inputMode="numeric" autoComplete="one-time-code" autoFocus className="max-w-48 font-mono" {...form.register("nonce")} />}
            </Field>
          ) : null}
        </CardContent>
        <CardFooter>
          <Button type="submit" loading={pending}>
            {needsNonce ? "Confirmar alteração" : "Alterar senha"}
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
