import { cn } from "@leadstudio/ui/cn"
import { useId } from "react"

export function LogoMark({ className }: { className?: string }) {
  // id único por instância: gradientes com id duplicado deixam de renderizar
  // quando a primeira ocorrência está em um elemento oculto (display: none).
  const gradientId = `ls-g-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#635BFF" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${gradientId})`} />
      <path d="M10 9v14h12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="21" cy="11" r="2.4" fill="#fff" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <LogoMark />
      <span>
        LeadStudio <span className="text-muted-foreground">AI</span>
      </span>
    </span>
  )
}
