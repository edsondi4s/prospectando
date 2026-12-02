"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { Switch } from "@leadstudio/ui/switch"
import * as React from "react"
import { Controller, useForm, type Path } from "react-hook-form"
import { FormError } from "@/components/form-error"
import type { ActionResult } from "@/lib/action"
import { leadFormSchema, type LeadFormInput, type LeadFormValues } from "@/lib/lead-validation"

export const EMPTY_LEAD: LeadFormInput = {
  name: "",
  niche: "",
  category: "",
  websiteUrl: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  doNotContact: false,
}

/**
 * Formulário de lead: validação imediata no cliente e envio dos valores *brutos*
 * para a Server Action, que valida e normaliza novamente (autoridade).
 */
export function LeadForm<T>({
  defaultValues,
  submitLabel,
  action,
  onSuccess,
  footer,
  readOnly = false,
  requireDirty = false,
}: {
  defaultValues: LeadFormInput
  submitLabel: string
  action: (values: LeadFormInput) => Promise<ActionResult<T>>
  onSuccess?: (data: T, message?: string) => void
  footer?: React.ReactNode
  readOnly?: boolean
  /** Desabilita o envio enquanto não houver alterações (edição). */
  requireDirty?: boolean
}) {
  const form = useForm<LeadFormInput, unknown, LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    defaultValues,
    mode: "onTouched",
  })
  const [formError, setFormError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  const errors = form.formState.errors

  const onSubmit = form.handleSubmit(() => {
    setFormError(null)
    const raw = form.getValues()
    startTransition(async () => {
      const result = await action(raw)
      if (result.ok) {
        form.reset(raw)
        onSuccess?.(result.data, result.message)
        return
      }
      setFormError(result.error)
      for (const [key, message] of Object.entries(result.fieldErrors ?? {})) {
        const field = key.replace(/^values\./, "").split(".")[0] as Path<LeadFormInput>
        form.setError(field, { message })
      }
    })
  })

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError} />
      <fieldset disabled={readOnly || pending} className="grid gap-5 sm:grid-cols-2">
        <Field id="lead-name" label="Nome da empresa" error={errors.name?.message} className="sm:col-span-2">
          {(p) => <Input {...p} autoComplete="organization" {...form.register("name")} />}
        </Field>
        <Field id="lead-niche" label="Nicho" description="Ex.: Padaria, Odontologia" error={errors.niche?.message}>
          {(p) => <Input {...p} {...form.register("niche")} />}
        </Field>
        <Field id="lead-category" label="Categoria" error={errors.category?.message}>
          {(p) => <Input {...p} {...form.register("category")} />}
        </Field>
        <Field id="lead-website" label="Website" error={errors.websiteUrl?.message}>
          {(p) => <Input {...p} inputMode="url" placeholder="https://" {...form.register("websiteUrl")} />}
        </Field>
        <Field id="lead-phone" label="Telefone" error={errors.phone?.message}>
          {(p) => <Input {...p} type="tel" autoComplete="off" placeholder="(11) 99999-0001" {...form.register("phone")} />}
        </Field>
        <Field id="lead-email" label="E-mail" error={errors.email?.message} className="sm:col-span-2">
          {(p) => <Input {...p} type="email" autoComplete="off" {...form.register("email")} />}
        </Field>
        <Field id="lead-address" label="Endereço" error={errors.address?.message} className="sm:col-span-2">
          {(p) => <Input {...p} autoComplete="off" {...form.register("address")} />}
        </Field>
        <Field id="lead-city" label="Cidade" error={errors.city?.message}>
          {(p) => <Input {...p} autoComplete="off" {...form.register("city")} />}
        </Field>
        <Field id="lead-state" label="Estado" error={errors.state?.message}>
          {(p) => <Input {...p} autoComplete="off" {...form.register("state")} />}
        </Field>
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3 sm:col-span-2">
          <div className="grid gap-0.5">
            <label htmlFor="lead-dnc" className="text-sm font-medium">
              Não contatar
            </label>
            <p id="lead-dnc-description" className="text-xs text-muted-foreground">
              Registra a oposição do titular ao contato (LGPD). O lead permanece apenas para controle.
            </p>
          </div>
          <Controller
            control={form.control}
            name="doNotContact"
            render={({ field }) => (
              <Switch
                id="lead-dnc"
                aria-describedby="lead-dnc-description"
                checked={field.value ?? false}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </div>
      </fieldset>
      {readOnly ? null : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {footer}
          <Button type="submit" loading={pending} disabled={requireDirty && !form.formState.isDirty}>
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  )
}
