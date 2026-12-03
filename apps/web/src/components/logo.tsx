import { cn } from "@leadstudio/ui/cn"

export function LogoMark({ className }: { className?: string }) {
  // Marca em lima elétrico (DESIGN.md) com traço quase preto: legível nos dois temas.
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <rect width="32" height="32" rx="9" fill="#C5FF3D" />
      <path d="M10 9v14h12" stroke="#0E0F11" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="21" cy="11" r="2.4" fill="#0E0F11" />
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
