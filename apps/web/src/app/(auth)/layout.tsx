import Link from "next/link"
import { Logo } from "@/components/logo"
import { AdminRoot } from "@/components/admin-root"

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="relative hidden overflow-hidden border-r border-border bg-surface lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -left-32 size-[36rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_30%,transparent),transparent)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -bottom-40 size-[30rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--secondary)_22%,transparent),transparent)]"
        />
        <Link href="/" className="relative w-fit">
          <Logo />
        </Link>
        <figure className="relative max-w-md">
          <blockquote className="font-display text-[32px] leading-[1.15] font-medium tracking-[-0.02em] text-balance">
            “Da descoberta do lead ao protótipo publicado — em um único fluxo, com segurança de ponta a ponta.”
          </blockquote>
          <figcaption className="mt-4 text-sm text-muted-foreground">Plataforma LeadStudio AI</figcaption>
        </figure>
        <p className="relative text-xs text-muted-foreground">Dados isolados por organização · MFA · Auditoria</p>
      </aside>
      <main className="flex flex-col px-4 py-8 sm:px-10">
        <Link href="/" className="mb-10 w-fit lg:hidden">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">{children}</div>
      </main>
    </div>
  )
}

/** Painel: fontes, tema e provedores (fora do layout raiz; ver AdminRoot). */
export default function AuthLayout(props: { children: React.ReactNode }) {
  return (
    <AdminRoot>
      <AuthShell {...props} />
    </AdminRoot>
  )
}
