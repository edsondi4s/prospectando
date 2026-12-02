"use client"

import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { FormError } from "@/components/form-error"
import { updateProfileAction } from "@/server/account-actions"
import { useActionForm } from "@/lib/use-action-form"
import { profileSchema } from "@/lib/validation"

export function ProfileForm({
  email,
  defaults,
}: {
  email: string
  defaults: { fullName: string }
}) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: profileSchema,
    defaultValues: defaults,
    action: updateProfileAction,
    onSuccess: ({ message }) => {
      toast.success(message ?? "Salvo.")
      form.reset(form.getValues())
    },
  })
  return (
    <form onSubmit={onSubmit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Perfil</CardTitle>
          <CardDescription>Visível para os membros das suas organizações.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FormError message={formError} />
          </div>
          <Field id="fullName" label="Nome completo" error={form.formState.errors.fullName?.message}>
            {(p) => <Input {...p} autoComplete="name" {...form.register("fullName")} />}
          </Field>
          <Field id="email" label="E-mail" description="Usado para login e convites.">
            {(p) => <Input {...p} value={email} readOnly disabled />}
          </Field>
        </CardContent>
        <CardFooter>
          <Button type="submit" loading={pending} disabled={!form.formState.isDirty}>
            Salvar
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
