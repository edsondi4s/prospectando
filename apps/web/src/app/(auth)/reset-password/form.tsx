"use client"

import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { FormError } from "@/components/form-error"
import { useActionForm } from "@/lib/use-action-form"
import { newPasswordSchema } from "@/lib/validation"
import { resetPasswordAction } from "../actions"

export function ResetPasswordForm() {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: newPasswordSchema,
    defaultValues: { password: "", confirm: "" },
    action: resetPasswordAction,
  })
  const { errors } = form.formState
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field
        id="password"
        label="Nova senha"
        description="Mínimo de 12 caracteres, com maiúscula, minúscula e número."
        error={errors.password?.message}
      >
        {(p) => <Input {...p} type="password" autoComplete="new-password" autoFocus {...form.register("password")} />}
      </Field>
      <Field id="confirm" label="Confirme a nova senha" error={errors.confirm?.message}>
        {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Salvar nova senha
      </Button>
    </form>
  )
}
