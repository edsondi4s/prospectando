"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { useActionForm } from "@/lib/use-action-form"
import { emailOnlySchema } from "@/lib/validation"
import { requestPasswordResetAction } from "../actions"

export function ForgotPasswordForm() {
  const [sent, setSent] = React.useState<string | null>(null)
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: emailOnlySchema,
    defaultValues: { email: "" },
    action: requestPasswordResetAction,
    onSuccess: ({ message }) => setSent(message ?? "Verifique seu e-mail."),
  })
  if (sent) return <Alert tone="success">{sent}</Alert>
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field id="email" label="E-mail" error={form.formState.errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" autoFocus {...form.register("email")} />}
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Enviar link
      </Button>
    </form>
  )
}
