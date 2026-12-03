import { z } from "zod"

/** Ícones do catálogo (lucide), referenciados por nome nos documentos. */
export const ICONS = [
  "check",
  "star",
  "phone",
  "mail",
  "map-pin",
  "clock",
  "calendar",
  "heart",
  "shield",
  "sparkles",
  "truck",
  "wrench",
  "scissors",
  "utensils",
  "coffee",
  "stethoscope",
  "paw",
  "car",
  "home",
  "briefcase",
  "graduation-cap",
  "dumbbell",
  "leaf",
  "camera",
  "music",
  "shopping-bag",
  "users",
  "award",
  "message-circle",
  "instagram",
  "facebook",
  "whatsapp",
] as const
export const iconSchema = z.enum(ICONS)
export type IconName = z.infer<typeof iconSchema>
