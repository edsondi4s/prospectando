"use client"

import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { Copy, MessageCircle, Trash2, UserPlus } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { inviteSiteClientAction, revokeSiteClientAction } from "@/server/client-portal-actions"

export interface SiteClientRow {
  id: string
  email: string
  name: string
  accepted: boolean
}

/**
 * Libera o painel do cliente para este site. O cliente cria a conta (ou
 * entra) com o e-mail liberado e encontra o site em /cliente.
 */
export function SiteClientsCard({
  prototypeId,
  siteName,
  clients,
  portalUrl,
  canManage,
  defaultEmail,
  defaultName,
  whatsappPhone,
}: {
  prototypeId: string
  siteName: string
  clients: SiteClientRow[]
  portalUrl: string
  canManage: boolean
  defaultEmail?: string | null
  defaultName?: string | null
  whatsappPhone?: string | null
}) {
  const router = useRouter()
  const [email, setEmail] = useState(defaultEmail ?? "")
  const [name, setName] = useState(defaultName ?? "")
  const [pending, start] = useTransition()

  const message = `Olá! Seu painel do site ${siteName} está liberado. Crie sua conta com este e-mail (${email || "o e-mail informado"}) em ${portalUrl} para editar textos, fotos, contatos e o catálogo, e acompanhar as visitas.`

  const invite = () =>
    start(async () => {
      const res = await inviteSiteClientAction({ prototypeId, email, name })
      if (res.ok) {
        toast.success(res.message ?? "Acesso liberado.")
        router.refresh()
      } else toast.error(res.error)
    })

  const revoke = (id: string) =>
    start(async () => {
      const res = await revokeSiteClientAction({ clientId: id })
      if (res.ok) {
        toast.success(res.message ?? "Acesso removido.")
        router.refresh()
      } else toast.error(res.error)
    })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message)
      toast.success("Mensagem copiada.")
    } catch {
      toast.error("Não foi possível copiar.")
    }
  }

  const digits = (whatsappPhone ?? "").replace(/\D/g, "")
  const waHref = digits.length >= 10 ? `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}?text=${encodeURIComponent(message)}` : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Painel do cliente</CardTitle>
        <CardDescription>
          O cliente edita textos, fotos, contatos e o catálogo deste site e vê as visitas. Modelo, cores, estrutura, domínio e cobrança continuam só com a equipe.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-5">
        {clients.length > 0 ? (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {clients.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name || c.email}</p>
                  {c.name ? <p className="truncate text-xs text-muted-foreground">{c.email}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {c.accepted ? <Badge tone="success">Ativo</Badge> : <Badge tone="warning">Aguardando</Badge>}
                  {canManage ? (
                    <Button size="icon-sm" variant="ghost" aria-label={`Remover acesso de ${c.email}`} disabled={pending} onClick={() => revoke(c.id)}>
                      <Trash2 />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {canManage ? (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <Field id="client-email" label="E-mail do cliente">
              {(p) => <Input {...p} type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@email.com" />}
            </Field>
            <Field id="client-name" label="Nome (opcional)">
              {(p) => <Input {...p} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Button onClick={invite} loading={pending} disabled={!email.trim()}>
              <UserPlus /> Liberar acesso
            </Button>
          </div>
        ) : null}

        {clients.length > 0 ? (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-t border-border pt-4">
            <p className="text-xs text-muted-foreground">Envie ao cliente o endereço do painel: <span className="break-all font-medium text-foreground">{portalUrl}</span></p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => void copy()}><Copy /> Copiar mensagem</Button>
              {waHref ? (
                <Button size="sm" variant="secondary" asChild>
                  <a href={waHref} target="_blank" rel="noreferrer"><MessageCircle /> Enviar no WhatsApp</a>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
