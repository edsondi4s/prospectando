import type { Metadata } from "next"
import Link from "next/link"
import { AuthHeading } from "@/components/auth-heading"
import { ForgotPasswordForm } from "./form"

export const metadata: Metadata = { title: "Recuperar senha" }

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading title="Recuperar senha" description="Informe seu e-mail e enviaremos um link para definir uma nova senha." />
      <ForgotPasswordForm />
      <p className="mt-6 text-sm text-muted-foreground">
        Lembrou?{" "}
        <Link href="/login" className="font-medium text-primary-text hover:underline">
          Voltar para o login
        </Link>
      </p>
    </>
  )
}
