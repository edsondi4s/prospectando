"use client"

import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { FormError } from "@/components/form-error"
import { useActionForm } from "@/lib/use-action-form"
import { signUpSchema } from "@/lib/validation"
import { signUpAction } from "../actions"

export function SignUpForm() {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: signUpSchema,
    defaultValues: { fullName: "", email: "", password: "", acceptTerms: false as unknown as true },
    action: signUpAction,
  })
  const { errors } = form.formState
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field id="fullName" label="Nome completo" error={errors.fullName?.message}>
        {(p) => <Input {...p} autoComplete="name" autoFocus {...form.register("fullName")} />}
      </Field>
      <Field id="email" label="E-mail de trabalho" error={errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" {...form.register("email")} />}
      </Field>
      <Field
        id="password"
        label="Senha"
        description="Mínimo de 12 caracteres, com maiúscula, minúscula e número."
        error={errors.password?.message}
      >
        {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("password")} />}
      </Field>
      <div className="grid gap-1.5">
        <label className="flex items-start gap-2.5 text-sm text-muted-foreground">
          <input
            type="checkbox"
            className="mt-0.5 size-4 rounded border-border accent-primary"
            aria-invalid={errors.acceptTerms ? true : undefined}
            {...form.register("acceptTerms")}
          />
          <span>Concordo com os Termos de Uso e com o tratamento de dados conforme a Política de Privacidade (LGPD).</span>
        </label>
        {errors.acceptTerms ? (
          <p role="alert" className="text-xs font-medium text-danger-text">
            {errors.acceptTerms.message}
          </p>
        ) : null}
      </div>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Criar conta
      </Button>
    </form>
  )
}
