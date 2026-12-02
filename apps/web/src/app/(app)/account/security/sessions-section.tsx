"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { toast } from "@leadstudio/ui/toaster"
import { Monitor } from "lucide-react"
import * as React from "react"
import { revokeSessionAction, signOutOtherSessionsAction } from "@/server/account-actions"

interface SessionRow {
  id: string
  created_at: string
  last_active_at: string
  user_agent: string | null
  ip: string | null
  aal: string | null
  is_current: boolean
}

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

/** Descrição legível e segura do user-agent (sem bibliotecas externas). */
export function describeAgent(ua: string | null): string {
  if (!ua) return "Dispositivo desconhecido"
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador"
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Sistema desconhecido"
  return `${browser} · ${os}`
}

function RevokeButton({ id }: { id: string }) {
  const [pending, startTransition] = React.useTransition()
  return (
    <Button
      variant="danger-ghost"
      size="sm"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokeSessionAction({ sessionId: id })
          if (result.ok) toast.success(result.message)
          else toast.error(result.error)
        })
      }
    >
      Encerrar
    </Button>
  )
}

export function SessionsSection({ sessions, loadError }: { sessions: SessionRow[]; loadError: boolean }) {
  const [pending, startTransition] = React.useTransition()
  const others = sessions.filter((s) => !s.is_current).length
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Sessões ativas</CardTitle>
          <CardDescription>
            Dispositivos conectados à sua conta. Ao encerrar, o acesso expira em até 15 minutos (validade do token atual).
          </CardDescription>
        </div>
        <Button
          variant="secondary"
          disabled={others === 0}
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await signOutOtherSessionsAction()
              if (result.ok) toast.success(result.message)
              else toast.error(result.error)
            })
          }
        >
          Encerrar outras
        </Button>
      </CardHeader>
      <CardContent>
        {loadError ? (
          <Alert tone="danger">Não foi possível carregar as sessões.</Alert>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Monitor aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <div className="grid min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {describeAgent(s.user_agent)}
                      {s.is_current ? <Badge tone="primary">Esta sessão</Badge> : null}
                      {s.aal === "aal2" ? <Badge tone="success">MFA</Badge> : null}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {s.ip ?? "IP desconhecido"} · ativo em {dateTime.format(new Date(s.last_active_at))}
                    </span>
                  </div>
                </div>
                {s.is_current ? null : <RevokeButton id={s.id} />}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
