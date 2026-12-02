"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import * as React from "react"
import { useForm, type DefaultValues, type FieldValues, type Path } from "react-hook-form"
import type { z } from "zod"
import type { ActionResult } from "./action"

/**
 * Integra React Hook Form + Zod (validação imediata no cliente) com uma
 * Server Action (validação autoritativa no servidor). Erros de campo vindos do
 * servidor são aplicados ao formulário.
 */
export function useActionForm<TSchema extends z.ZodType<FieldValues, FieldValues>, TResult>(options: {
  schema: TSchema
  defaultValues: DefaultValues<z.input<TSchema>>
  action: (values: z.output<TSchema>) => Promise<ActionResult<TResult>>
  onSuccess?: (result: { data: TResult; message?: string | undefined }) => void
}) {
  const form = useForm<z.input<TSchema>, unknown, z.output<TSchema>>({
    resolver: zodResolver(options.schema),
    defaultValues: options.defaultValues,
    mode: "onTouched",
  })
  const [formError, setFormError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null)
    startTransition(async () => {
      const result = await options.action(values)
      if (!result) return
      if (result.ok) {
        options.onSuccess?.({ data: result.data, message: result.message })
        return
      }
      setFormError(result.error)
      for (const [field, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(field as Path<z.input<TSchema>>, { message })
      }
    })
  })

  return { form, onSubmit, pending, formError, setFormError }
}
