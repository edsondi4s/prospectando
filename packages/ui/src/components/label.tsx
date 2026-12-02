"use client"

import { Label as LabelPrimitive } from "radix-ui"
import * as React from "react"
import { cn } from "../cn"

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      className={cn(
        "text-[13px] leading-none font-medium text-foreground select-none peer-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  )
}
