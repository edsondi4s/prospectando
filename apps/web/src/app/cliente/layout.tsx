import Link from "next/link"
import { AdminRoot } from "@/components/admin-root"
import { Logo } from "@/components/logo"
import { SignOutButton } from "@/components/sign-out-button"
import { requireUser } from "@/lib/auth"

/** Painel do cliente da agência: só os sites liberados para ele. */
export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/cliente")
  return (
    <AdminRoot>
      <div className="flex min-h-dvh flex-col bg-background">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-8">
          <Link href="/cliente" aria-label="Meus sites"><Logo /></Link>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="hidden sm:inline">{user.email}</span>
            <SignOutButton />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">{children}</main>
      </div>
    </AdminRoot>
  )
}
