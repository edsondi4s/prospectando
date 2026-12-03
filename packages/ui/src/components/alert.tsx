import { cva, type VariantProps } from "class-variance-authority"
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react"
import * as React from "react"
import { cn } from "../cn"

const alertVariants = cva("flex gap-3 rounded-md border px-3.5 py-3 text-sm [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0", {
  variants: {
    tone: {
      info: "border-border bg-surface-2 text-foreground [&_svg]:text-primary-text",
      success: "border-transparent bg-success-soft text-foreground [&_svg]:text-success",
      warning: "border-transparent bg-warning-soft text-foreground [&_svg]:text-warning",
      danger: "border-transparent bg-danger-soft text-foreground [&_svg]:text-danger-text",
    },
  },
  defaultVariants: { tone: "info" },
})

const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle } as const

export function Alert({
  className,
  tone = "info",
  title,
  children,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants> & { title?: React.ReactNode }) {
  const Icon = icons[tone ?? "info"]
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn(alertVariants({ tone }), className)} {...props}>
      <Icon aria-hidden />
      <div className="grid gap-0.5">
        {title ? <p className="font-medium">{title}</p> : null}
        {/* Sobre fundos coloridos (aviso, erro, sucesso) o texto secundário não tem contraste AA: usa a cor principal. */}
        {children ? (
          <div className={cn(tone === "info" ? "text-muted-foreground" : "text-foreground", "[&_a]:text-primary-text [&_a]:underline")}>{children}</div>
        ) : null}
      </div>
    </div>
  )
}
