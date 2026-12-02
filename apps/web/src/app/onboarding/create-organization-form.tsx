"use client"

import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import * as React from "react"
import { FormError } from "@/components/form-error"
import { createOrganizationAction } from "@/server/organization-actions"
import { useActionForm } from "@/lib/use-action-form"
import { createOrgSchema, slugify } from "@/lib/validation"

export function CreateOrganizationForm() {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema: createOrgSchema,
    defaultValues: { name: "", slug: "" },
    action: createOrganizationAction,
  })
  const { errors } = form.formState
  // Slug acompanha o nome até ser editado manualmente (setValue não marca como "dirty").
  const nameField = form.register("name", {
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!form.getFieldState("slug").isDirty) form.setValue("slug", slugify(e.target.value))
    },
  })
  const slugField = form.register("slug")
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <Field id="name" label="Nome da organização" error={errors.name?.message}>
        {(p) => <Input {...p} autoFocus autoComplete="organization" {...nameField} />}
      </Field>
      <Field
        id="slug"
        label="Identificador"
        description="Usado nos endereços do painel. Letras minúsculas, números e hífens."
        error={errors.slug?.message}
      >
        {(p) => (
          <div className="flex items-center rounded-md border border-border bg-surface-2 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20">
            <span className="pl-3 font-mono text-[13px] text-muted-foreground select-none">/o/</span>
            <Input
              {...p}
              className="border-0 bg-transparent pl-1 font-mono text-[13px] shadow-none focus-visible:ring-0"
              {...slugField}
            />
          </div>
        )}
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Criar organização
      </Button>
    </form>
  )
}
