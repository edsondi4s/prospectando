"use client"

import { can, type OrgRole } from "@leadstudio/security"
import { Button } from "@leadstudio/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@leadstudio/ui/dialog"
import { BookOpenText, Columns3, CreditCard, FileText, Globe, LayoutDashboard, LayoutTemplate, Menu, Radar, Repeat, ScrollText, Settings, Users, UsersRound, Wallet } from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { LogoMark } from "../logo"
import { NavGroup, NavLink, type NavNiche } from "./nav-link"
import { OrgSwitcher, type OrgOption } from "./org-switcher"
import { UserMenu } from "./user-menu"

export interface ShellProps {
  current: OrgOption | null
  organizations: OrgOption[]
  user: { name: string; email: string }
  /** Contagem e nichos de protótipos em andamento e de sites publicados. */
  library?: { drafts: LibraryList; published: LibraryList } | null
  children: React.ReactNode
}

export interface LibraryList {
  count: number
  niches: NavNiche[]
}

function SidebarContent({ current, organizations, user, library, onNavigate }: Omit<ShellProps, "children"> & { onNavigate?: () => void }) {
  const base = current ? `/o/${current.slug}` : null
  const role: OrgRole | null = current?.role ?? null
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <OrgSwitcher current={current} organizations={organizations} />
      {base ? (
        <nav aria-label="Navegação principal" className="-mx-1 grid min-h-0 content-start gap-5 overflow-y-auto px-1">
          <div className="grid gap-0.5">
            <NavLink href={base} exact icon={<LayoutDashboard />} onNavigate={onNavigate}>
              Dashboard
            </NavLink>
          </div>
          <div className="grid gap-0.5">
            <p className="px-2.5 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">Comercial</p>
            {can(role, "prospecting.run") ? (
              <NavLink href={`${base}/prospecting`} icon={<Radar />} onNavigate={onNavigate}>
                Prospecção
              </NavLink>
            ) : null}
            <NavLink href={`${base}/leads`} icon={<UsersRound />} onNavigate={onNavigate}>
              Leads
            </NavLink>
            <NavLink href={`${base}/pipeline`} icon={<Columns3 />} onNavigate={onNavigate}>
              Pipeline
            </NavLink>
            {library ? (
              <>
                <NavGroup href={`${base}/prototypes`} icon={<LayoutTemplate />} count={library.drafts.count} niches={library.drafts.niches} onNavigate={onNavigate}>
                  Protótipos
                </NavGroup>
                <NavGroup href={`${base}/sites`} icon={<Globe />} count={library.published.count} niches={library.published.niches} onNavigate={onNavigate}>
                  Sites publicados
                </NavGroup>
              </>
            ) : (
              <>
                <NavLink href={`${base}/prototypes`} icon={<LayoutTemplate />} onNavigate={onNavigate}>
                  Protótipos
                </NavLink>
                <NavLink href={`${base}/sites`} icon={<Globe />} onNavigate={onNavigate}>
                  Sites publicados
                </NavLink>
              </>
            )}
          </div>
          {can(role, "billing.read") ? (
            <div className="grid gap-0.5">
              <p className="px-2.5 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">Financeiro</p>
              <NavLink href={`${base}/subscriptions`} icon={<Repeat />} onNavigate={onNavigate}>
                Assinaturas
              </NavLink>
              <NavLink href={`${base}/finance`} icon={<Wallet />} onNavigate={onNavigate}>
                Financeiro
              </NavLink>
            </div>
          ) : null}
          <div className="grid gap-0.5">
            <p className="px-2.5 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">Organização</p>
            <NavLink href={`${base}/settings`} exact icon={<Settings />} onNavigate={onNavigate}>
              Configurações
            </NavLink>
            <NavLink href={`${base}/settings/members`} icon={<Users />} onNavigate={onNavigate}>
              Membros
            </NavLink>
            <NavLink href={`${base}/settings/guidelines`} icon={<BookOpenText />} onNavigate={onNavigate}>
              Diretrizes de IA
            </NavLink>
            {can(role, "proposals.send") ? (
              <NavLink href={`${base}/settings/proposals`} icon={<FileText />} onNavigate={onNavigate}>
                Modelos de proposta
              </NavLink>
            ) : null}
            {can(role, "billing.read") ? (
              <NavLink href={`${base}/settings/billing`} icon={<CreditCard />} onNavigate={onNavigate}>
                Pagamentos
              </NavLink>
            ) : null}
            {can(role, "audit.read") ? (
              <NavLink href={`${base}/settings/audit`} icon={<ScrollText />} onNavigate={onNavigate}>
                Auditoria
              </NavLink>
            ) : null}
          </div>
        </nav>
      ) : null}
      <div className="mt-auto">
        <UserMenu name={user.name} email={user.email} />
      </div>
    </div>
  )
}

export function AppShell({ children, ...props }: ShellProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr] print:block">
      <aside className="sticky top-0 hidden h-dvh border-r border-border bg-surface/60 lg:block print:hidden">
        <SidebarContent {...props} />
      </aside>

      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur lg:hidden print:hidden">
        <Button variant="ghost" size="icon-sm" aria-label="Abrir menu" onClick={() => setOpen(true)}>
          <Menu />
        </Button>
        <Link href={props.current ? `/o/${props.current.slug}` : "/onboarding"} className="flex items-center gap-2">
          <LogoMark className="size-6" />
          <span className="truncate text-sm font-semibold">{props.current?.name ?? "LeadStudio AI"}</span>
        </Link>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          hideClose
          className="top-0 left-0 h-dvh max-w-[280px] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 p-0 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left"
        >
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <SidebarContent {...props} onNavigate={() => setOpen(false)} />
        </DialogContent>
      </Dialog>

      <main id="conteudo" className="min-w-0 overflow-x-clip">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-10 print:max-w-none print:p-0">{children}</div>
      </main>
    </div>
  )
}
