"use client"

import { Button } from "@leadstudio/ui/button"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { z } from "zod"
import { FormError } from "@/components/form-error"
import { useActionForm } from "@/lib/use-action-form"
import { totpCodeSchema } from "@/lib/validation"
import { verifyMfaAction } from "./actions"

const schema = z.object({ factorId: z.string().min(1), code: totpCodeSchema, next: z.string().optional() })

export function MfaChallengeForm({ factors, next }: { factors: { id: string; name: string }[]; next: string }) {
  const { form, onSubmit, pending, formError } = useActionForm({
    schema,
    defaultValues: { factorId: factors[0]?.id ?? "", code: "", next },
    action: verifyMfaAction,
  })
  const { errors } = form.formState
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormError message={formError && !errors.code ? formError : null} />
      {factors.length > 1 ? (
        <Field id="factorId" label="Autenticador">
          {(p) => (
            <NativeSelect {...p} {...form.register("factorId")}>
              {factors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      ) : null}
      <Field id="code" label="Código" error={errors.code?.message}>
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            className="h-12 text-center font-mono text-xl tracking-[0.5em]"
            {...form.register("code")}
          />
        )}
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Verificar
      </Button>
    </form>
  )
}
