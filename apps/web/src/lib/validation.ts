import { ORG_ROLES } from "@leadstudio/security"
import { z } from "zod"

/** Schemas compartilhados entre cliente (UX) e servidor (autoridade). */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "E-mail muito longo.")
  .pipe(z.email("Informe um e-mail válido."))

export const passwordSchema = z
  .string()
  .min(12, "Use ao menos 12 caracteres.")
  .max(128, "Use no máximo 128 caracteres.")
  .regex(/[a-z]/, "Inclua uma letra minúscula.")
  .regex(/[A-Z]/, "Inclua uma letra maiúscula.")
  .regex(/[0-9]/, "Inclua um número.")

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe sua senha.").max(128),
  next: z.string().max(2048).optional(),
})

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Informe seu nome.").max(120),
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.literal(true, { error: "É necessário aceitar os termos." }),
})

export const emailOnlySchema = z.object({ email: emailSchema })

export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "As senhas não conferem." })

export const changePasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string(), nonce: z.string().trim().max(12).optional() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "As senhas não conferem." })

export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/, "Informe o código de 6 dígitos.")

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use ao menos 3 caracteres.")
  .max(48, "Use no máximo 48 caracteres.")
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])$/, "Use letras minúsculas, números e hífens.")

export const orgNameSchema = z.string().trim().min(2, "Informe o nome.").max(80, "Use no máximo 80 caracteres.")

export const createOrgSchema = z.object({ name: orgNameSchema, slug: slugSchema })

export const roleSchema = z.enum(ORG_ROLES)

export const uuidSchema = z.uuid()

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Informe seu nome.").max(120),
})

/** Gera um slug a partir de um nome (UX — o servidor valida novamente). */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "")
}
