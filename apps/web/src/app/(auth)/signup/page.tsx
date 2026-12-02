import type { Metadata } from "next"
import Link from "next/link"
import { AuthHeading } from "@/components/auth-heading"
import { SignUpForm } from "./signup-form"

export const metadata: Metadata = { title: "Criar conta" }

export default function SignUpPage() {
  return (
    <>
      <AuthHeading
        title="Criar conta"
        description={
          <>
            Já tem conta?{" "}
            <Link href="/login" className="font-medium text-primary-text hover:underline">
              Entrar
            </Link>
          </>
        }
      />
      <SignUpForm />
    </>
  )
}
