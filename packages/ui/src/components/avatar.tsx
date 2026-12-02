"use client"

import { Avatar as AvatarPrimitive } from "radix-ui"
import * as React from "react"
import { cn } from "../cn"

export function initialsOf(nameOrEmail: string): string {
  const base = nameOrEmail.split("@")[0] ?? nameOrEmail
  const parts = base.split(/[\s._-]+/).filter(Boolean)
  const letters = parts.length >= 2 ? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}` : base.slice(0, 2)
  return letters.toUpperCase()
}

export function Avatar({
  className,
  name,
  src,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & { name: string; src?: string | null | undefined }) {
  return (
    <AvatarPrimitive.Root
      className={cn("relative flex size-8 shrink-0 overflow-hidden rounded-full bg-surface-3", className)}
      {...props}
    >
      {src ? <AvatarPrimitive.Image src={src} alt="" className="aspect-square size-full object-cover" /> : null}
      <AvatarPrimitive.Fallback
        delayMs={src ? 300 : 0}
        className="flex size-full items-center justify-center bg-gradient-to-br from-primary/80 to-secondary/80 text-[11px] font-semibold text-white"
      >
        {initialsOf(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  )
}
