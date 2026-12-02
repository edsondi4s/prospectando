import type { Metadata } from "next"
import { AuthHeading } from "@/components/auth-heading"
import { requireUser } from "@/lib/auth"
import { ResetPasswordForm } from "./form"

export const metadata: Metadata = { title: "Definir nova senha" }

export default async function ResetPasswordPage() {
  const user = await requireUser("/reset-password")
  return (
    <>
      <AuthHeading title="Definir nova senha" description={`Conta: ${user.email ?? ""}`} />
      <ResetPasswordForm />
    </>
  )
}
