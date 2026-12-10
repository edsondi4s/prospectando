"use client"

import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { NativeSelect } from "@leadstudio/ui/select"
import { toast } from "@leadstudio/ui/toaster"
import { Check, Copy, ExternalLink, Link2, MessageCircle, X } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { createShareLinkAction, revokeShareLinkAction } from "@/server/share-actions"

export interface ShareLinkView {
  id: string
  createdAt: string
  expiresAt: string | null
  /** Calculado no servidor. */
  expired: boolean
  revokedAt: string | null
  viewCount: number
  lastViewedAt: string | null
  /** Link completo (decifrado no servidor), só para quem pode compartilhar e só enquanto ativo. */
  url: string | null
}

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" })
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

function status(link: ShareLinkView): { label: string; tone: "success" | "neutral" | "warning" } {
  if (link.revokedAt) return { label: "Revogado", tone: "neutral" }
  if (link.expired) return { label: "Expirado", tone: "warning" }
  return { label: "Ativo", tone: "success" }
}

export function ShareCard({
  orgId,
  prototypeId,
  links,
  canShare,
  recoverable,
  whatsappPhone,
  siteName,
}: {
  orgId: string
  prototypeId: string
  links: ShareLinkView[]
  canShare: boolean
  /** O servidor guarda o link cifrado (SHARE_LINK_KEY) e pode mostrá-lo de novo. */
  recoverable: boolean
  /** Telefone do lead, para mandar o link pelo WhatsApp. */
  whatsappPhone?: string | null
  siteName?: string
}) {
  const [days, setDays] = React.useState<"7" | "30" | "none">("30")
  const [created, setCreated] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const router = useRouter()

  const create = () =>
    startTransition(async () => {
      const result = await createShareLinkAction({ orgId, prototypeId, days: days === "none" ? null : Number(days) })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setCreated(result.data.url)
      setCopied(false)
      router.refresh()
    })

  const copy = async (url: string | null) => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      if (url === created) setCopied(true)
      toast.success("Link copiado.")
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.")
    }
  }

  const revoke = (linkId: string) =>
    startTransition(async () => {
      const result = await revokeShareLinkAction({ orgId, prototypeId, linkId })
      if (result.ok) toast.success(result.message ?? "Link revogado.")
      else toast.error(result.error)
      router.refresh()
    })

  const main = links.find((l) => l.url && !l.revokedAt && !l.expired) ?? null
  const phone = whatsappPhone?.replace(/\D/g, "") ?? ""
  const waText = main?.url ? `Olá! Preparei uma prévia do site${siteName ? ` ${siteName}` : ""} para você ver: ${main.url}` : ""
  const waHref = main?.url ? `https://wa.me/${phone.length >= 10 ? (phone.length <= 11 ? `55${phone}` : phone) : ""}?text=${encodeURIComponent(waText)}` : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Compartilhar com o cliente</CardTitle>
        <CardDescription>Link público e somente leitura, sem login. Não aparece no Google.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 pt-5">
        {main?.url ? (
          <div className="grid min-w-0 gap-2">
            <Field id="share-main" label="Link do protótipo" description={main.viewCount === 0 ? "Ainda não foi aberto." : `Aberto ${main.viewCount} ${main.viewCount === 1 ? "vez" : "vezes"}.`}>
              {(p) => <Input {...p} readOnly value={main.url ?? ""} onFocus={(e) => e.currentTarget.select()} />}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void copy(main.url)}>
                <Copy aria-hidden /> Copiar link
              </Button>
              {waHref ? (
                <Button size="sm" variant="secondary" asChild>
                  <a href={waHref} target="_blank" rel="noopener noreferrer">
                    <MessageCircle aria-hidden /> WhatsApp
                  </a>
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" asChild>
                <a href={main.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden /> Abrir
                </a>
              </Button>
            </div>
          </div>
        ) : !canShare ? null : recoverable ? null : (
          <p className="text-sm text-muted-foreground">Para o link ficar sempre disponível aqui, configure a chave SHARE_LINK_KEY no servidor.</p>
        )}

        <details className="group grid min-w-0 gap-3 border-t border-border pt-3" open={!main?.url}>
          <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Outros links e validade</summary>
          <div className="mt-3 grid min-w-0 gap-4">
        {canShare ? (
          <div className="grid gap-3">
            <Field id="share-days" label="Validade">
              {(p) => (
                <NativeSelect {...p} value={days} onChange={(e) => setDays(e.target.value as "7" | "30" | "none")}>
                  <option value="7">7 dias</option>
                  <option value="30">30 dias</option>
                  <option value="none">Sem prazo</option>
                </NativeSelect>
              )}
            </Field>
            <Button onClick={create} loading={pending} variant="secondary">
              <Link2 aria-hidden /> Criar link
            </Button>
          </div>
        ) : null}

        {created ? (
          <div className="grid gap-2 rounded-lg border border-border bg-surface-2 p-3">
            <Field
              id="share-url"
              label="Link criado"
              description={recoverable ? "Você pode copiar este link de novo depois, na lista abaixo." : "Copie agora: o link completo só aparece uma vez."}
            >
              {(p) => <Input {...p} readOnly value={created} onFocus={(e) => e.currentTarget.select()} />}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void copy(created)}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copiado" : "Copiar link"}
              </Button>
              <Button size="sm" variant="secondary" asChild>
                <a href={created} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden /> Abrir
                </a>
              </Button>
            </div>
          </div>
        ) : null}

        {links.length > 0 ? (
          <ul className="grid min-w-0 gap-3 text-sm" aria-label="Links criados">
            {links.map((link) => {
              const s = status(link)
              return (
                <li key={link.id} className="grid min-w-0 gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={s.tone}>{s.label}</Badge>
                    {canShare && s.label === "Ativo" ? (
                      <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => revoke(link.id)}>
                        <X aria-hidden /> Revogar
                      </Button>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Criado em {date.format(new Date(link.createdAt))}. {link.expiresAt ? `Expira em ${date.format(new Date(link.expiresAt))}.` : "Sem prazo."}
                  </p>
                  {link.url ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" variant="secondary" asChild>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          <ExternalLink aria-hidden /> Ver site
                        </a>
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void copy(link.url)}>
                        <Copy aria-hidden /> Copiar link
                      </Button>
                    </div>
                  ) : canShare && s.label === "Ativo" ? (
                    <p className="text-xs text-muted-foreground">
                      {recoverable ? "Link criado antes de poder ser copiado de novo." : "O link completo só aparece na criação."} Se perdeu, crie um novo e revogue este.
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {link.viewCount === 0
                      ? "Ainda não foi aberto."
                      : `Aberto ${link.viewCount} ${link.viewCount === 1 ? "vez" : "vezes"}${link.lastViewedAt ? `, a última em ${dateTime.format(new Date(link.lastViewedAt))}` : ""}.`}
                  </p>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum link criado ainda.</p>
        )}
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
