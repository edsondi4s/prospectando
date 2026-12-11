"use client"

import { Button } from "@leadstudio/ui/button"
import { cn } from "@leadstudio/ui/cn"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@leadstudio/ui/dialog"
import {
  AlertTriangle,
  Ban,
  Bell,
  BellOff,
  CalendarX,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  Gift,
  Globe,
  Hourglass,
  LayoutTemplate,
  Lock,
  Package,
  PencilLine,
  RotateCcw,
  Sparkles,
  UserPlus,
  UserRoundCheck,
  X,
} from "lucide-react"
import Link from "next/link"
import * as React from "react"
import {
  listNotificationsAction,
  markNotificationsReadAction,
  unreadNotificationsAction,
  type NotificationItem,
} from "@/server/notification-actions"

const ICONS: Record<string, { icon: React.ReactNode; tone: string }> = {
  "subscription.started": { icon: <CircleDollarSign />, tone: "bg-success-soft text-success" },
  "invoice.paid": { icon: <CircleDollarSign />, tone: "bg-success-soft text-success" },
  "subscription.recovered": { icon: <CheckCircle2 />, tone: "bg-success-soft text-success" },
  "subscription.past_due": { icon: <AlertTriangle />, tone: "bg-warning-soft text-warning" },
  "subscription.cancel_scheduled": { icon: <CalendarX />, tone: "bg-warning-soft text-warning" },
  "subscription.resumed": { icon: <RotateCcw />, tone: "bg-primary-soft text-primary-text" },
  "subscription.trial_started": { icon: <Gift />, tone: "bg-success-soft text-success" },
  "subscription.trial_converted": { icon: <CircleDollarSign />, tone: "bg-success-soft text-success" },
  "subscription.trial_ending": { icon: <Hourglass />, tone: "bg-warning-soft text-warning" },
  "subscription.canceled": { icon: <Ban />, tone: "bg-danger-soft text-danger-text" },
  "lead.form_submitted": { icon: <ClipboardList />, tone: "bg-primary-soft text-primary-text" },
  "prototype.created": { icon: <LayoutTemplate />, tone: "bg-primary-soft text-primary-text" },
  "generation.succeeded": { icon: <Sparkles />, tone: "bg-violet-soft text-violet-text" },
  "generation.failed": { icon: <AlertTriangle />, tone: "bg-danger-soft text-danger-text" },
  "site.published": { icon: <Globe />, tone: "bg-success-soft text-success" },
  "site.unpublished": { icon: <Globe />, tone: "bg-surface-2 text-muted-foreground" },
  "site.client_edited": { icon: <PencilLine />, tone: "bg-primary-soft text-primary-text" },
  "domain.active": { icon: <Globe />, tone: "bg-success-soft text-success" },
  "domain.failed": { icon: <AlertTriangle />, tone: "bg-warning-soft text-warning" },
  "domain.client_added": { icon: <Globe />, tone: "bg-info-soft text-info" },
  "domain.client_removed": { icon: <Globe />, tone: "bg-surface-3 text-muted-foreground" },
  "editor.client_advanced": { icon: <AlertTriangle />, tone: "bg-warning-soft text-warning" },
  "script.client_enabled": { icon: <AlertTriangle />, tone: "bg-warning-soft text-warning" },
  "client.activated": { icon: <UserRoundCheck />, tone: "bg-primary-soft text-primary-text" },
  "member.joined": { icon: <UserPlus />, tone: "bg-primary-soft text-primary-text" },
  "catalog.access_granted": { icon: <Package />, tone: "bg-success-soft text-success" },
  "catalog.access_revoked": { icon: <Lock />, tone: "bg-surface-2 text-muted-foreground" },
}

const rtf = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" })
function ago(iso: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return "agora"
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute")
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour")
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day")
  return new Date(iso).toLocaleDateString("pt-BR")
}

const POLL_MS = 60_000

/**
 * Sino da central de notificações. `variant="rail"` imita um item do menu
 * lateral; `variant="icon"` é o botão compacto da barra do celular.
 */
export function NotificationBell({ orgId, slug, variant }: { orgId: string; slug: string; variant: "rail" | "icon" }) {
  const [open, setOpen] = React.useState(false)
  const [unread, setUnread] = React.useState(0)
  const [items, setItems] = React.useState<NotificationItem[] | null>(null)
  const [error, setError] = React.useState(false)
  const [loading, setLoading] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    const tick = () => {
      if (document.visibilityState !== "visible") return
      unreadNotificationsAction({ orgId }).then(
        (r) => {
          if (alive && r.ok) setUnread(r.data.unread)
        },
        () => undefined,
      )
    }
    tick()
    const id = window.setInterval(tick, POLL_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      alive = false
      window.clearInterval(id)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [orgId])

  const load = React.useCallback(async () => {
    setLoading(true)
    const r = await listNotificationsAction({ orgId })
    setLoading(false)
    if (r.ok) {
      setItems(r.data.items)
      setUnread(r.data.unread)
      setError(false)
    } else setError(true)
  }, [orgId])

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) void load()
  }

  const markRead = async (ids?: string[]) => {
    setItems((prev) => prev?.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)) ?? prev)
    setUnread((u) => (ids ? Math.max(0, u - ids.length) : 0))
    const r = await markNotificationsReadAction({ orgId, ids })
    if (!r.ok) void load()
  }

  const badge = unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null
  const label = badge ? `Notificações, ${unread} não lidas` : "Notificações"

  return (
    <>
      {variant === "rail" ? (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label={label}
          className="group relative flex h-9 w-full items-center gap-3 rounded-full px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0"
        >
          <span className="relative">
            <Bell aria-hidden />
            {badge ? <span aria-hidden className="absolute -top-1 -right-1 size-2 rounded-full bg-danger ring-2 ring-surface" /> : null}
          </span>
          <span className="side-fade truncate">Notificações</span>
          {badge ? (
            <span aria-hidden className="side-fade ml-auto rounded-full bg-danger px-1.5 text-2xs leading-4 font-semibold text-white tabular-nums">
              {badge}
            </span>
          ) : null}
        </button>
      ) : (
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={() => onOpenChange(true)} className="relative">
          <Bell aria-hidden />
          {badge ? <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-danger ring-2 ring-background" /> : null}
        </Button>
      )}

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          hideClose
          className="top-0 right-0 left-auto flex h-dvh w-full max-w-[400px] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <DialogTitle className="text-base">Notificações</DialogTitle>
              <DialogDescription className="text-xs">{unread > 0 ? `${unread} não lida${unread > 1 ? "s" : ""}` : "Tudo em dia"}</DialogDescription>
            </div>
            <div className="flex items-center gap-1">
              {unread > 0 ? (
                <Button variant="ghost" size="sm" onClick={() => void markRead()}>
                  Marcar todas como lidas
                </Button>
              ) : null}
              <Button variant="ghost" size="icon-sm" aria-label="Fechar" onClick={() => onOpenChange(false)}>
                <X aria-hidden />
              </Button>
            </div>
          </div>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            {error ? (
              <p className="p-6 text-sm text-muted-foreground">Não foi possível carregar as notificações.</p>
            ) : items === null ? (
              <p className="p-6 text-sm text-muted-foreground" aria-busy={loading}>Carregando…</p>
            ) : items.length === 0 ? (
              <div className="grid justify-items-center gap-2 p-10 text-center text-sm text-muted-foreground">
                <BellOff aria-hidden className="size-6" />
                Nenhuma notificação por enquanto.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((n) => {
                  const look = ICONS[n.kind] ?? { icon: <Bell />, tone: "bg-surface-2 text-muted-foreground" }
                  const content = (
                    <div className={cn("flex gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2", !n.read && "bg-primary-soft/30")}>
                      <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-full [&_svg]:size-4", look.tone)}>{look.icon}</span>
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex items-start justify-between gap-2">
                          <span className={cn("text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</span>
                          <span className="shrink-0 text-2xs text-muted-foreground">{ago(n.createdAt)}</span>
                        </span>
                        {n.body ? <span className="text-xs break-words text-muted-foreground">{n.body}</span> : null}
                      </span>
                      {!n.read ? <span aria-label="Não lida" className="mt-2 size-2 shrink-0 rounded-full bg-primary" /> : null}
                    </div>
                  )
                  return (
                    <li key={n.id}>
                      {n.link ? (
                        <Link
                          href={`/o/${slug}/${n.link}`}
                          onClick={() => {
                            if (!n.read) void markRead([n.id])
                            setOpen(false)
                          }}
                          className="block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        >
                          {content}
                        </Link>
                      ) : (
                        <button type="button" className="block w-full" onClick={() => !n.read && void markRead([n.id])}>
                          {content}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
