import * as React from "react"
import { cn } from "../cn"
import { Label } from "./label"

export interface FieldProps {
  id: string
  label: React.ReactNode
  description?: React.ReactNode
  error?: string | undefined
  className?: string
  /** Ação ao lado do rótulo (ex.: "Esqueceu a senha?"). */
  aside?: React.ReactNode
  children: (props: {
    id: string
    "aria-invalid": boolean | undefined
    "aria-describedby": string | undefined
  }) => React.ReactNode
}

/** Campo de formulário acessível: associa rótulo, descrição e erro ao controle. */
export function Field({ id, label, description, error, className, aside, children }: FieldProps) {
  const descriptionId = description ? `${id}-description` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined
  return (
    <div className={cn("grid gap-2", className)}>
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {description && !error ? (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  )
}
