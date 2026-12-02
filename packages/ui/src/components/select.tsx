import { ChevronDown } from "lucide-react"
import * as React from "react"
import { cn } from "../cn"
import { inputClassName } from "./input"

/** Select nativo estilizado — acessível e leve, adequado a formulários. */
export function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select className={cn(inputClassName, "appearance-none pr-8", className)} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  )
}
