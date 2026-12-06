"use client"

import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { PasswordInput } from "@leadstudio/ui/password-input"
import Link from "next/link"
import { FormError } from "@/components/form-error"
import { useActionForm } from "@/lib/use-action-form"
import { signInSchema } from "@/lib/validation"
import { signInAction } from "../actions"

export function LoginForm({ next }: { next?: string | undefined }) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: signInSchema,
    defaultValues: { email: "", password: "", next },
    action: signInAction,
  })
  const { errors } = form.formState
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field id="email" label="E-mail" error={errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" autoFocus {...form.register("email")} />}
      </Field>
      <Field
        id="password"
        label="Senha"
        error={errors.password?.message}
        aside={
          <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">
            Esqueceu a senha?
          </Link>
        }
      >
        {(p) => <PasswordInput {...p} autoComplete="current-password" {...form.register("password")} />}
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Entrar
      </Button>
    </form>
  )
}
