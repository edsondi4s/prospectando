"use client"

import { Alert } from "@leadstudio/ui/alert"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { Field } from "@leadstudio/ui/field"
import { Input } from "@leadstudio/ui/input"
import { toast } from "@leadstudio/ui/toaster"
import { Copy, Mail, MessageCircle, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { DnsSteps, dnsInstructionsText, DOMAIN_STATUS, type DomainView } from "@/components/sites/domain-dns"
import { clientAddDomainAction, clientCheckDomainAction, clientRemoveDomainAction } from "@/server/client-portal-actions"

/** Domínio próprio no painel do cliente: adicionar, ver o DNS, enviar instruções, verificar. */
export function ClientDomainPanel({
  prototypeId,
  domains,
  cnameTarget,
  aRecords,
  published,
}: {
  prototypeId: string
  domains: DomainView[]
  cnameTarget: string | null
  aRecords: string[]
  published: boolean
}) {
  const router = useRouter()
  const [hostname, setHostname] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    startTransition(async () => {
      const r = await clientAddDomainAction({ prototypeId, hostname })
      if (r.ok) {
        toast.success(r.message ?? "Domínio adicionado.")
        setHostname("")
        router.refresh()
      } else setError(r.fieldErrors?.hostname ?? r.error)
    })
  }
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    startTransition(async () => {
      const r = await fn()
      if (r.ok) toast.success(r.message ?? "Feito.")
      else toast.error(r.error ?? "Não foi possível concluir.")
      router.refresh()
    })

  return (
    <div className="grid gap-4">
      {!published ? <Alert tone="info">O site ainda não foi publicado. Você já pode preparar o domínio; o site vai para o ar automaticamente quando o pagamento da assinatura for confirmado.</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Domínio próprio</CardTitle>
          <CardDescription>Use um endereço seu, como www.seunegocio.com.br. Você precisa ter o domínio registrado (Registro.br, GoDaddy, Hostinger…).</CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={add} className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-60">
              <Field id="client-domain" label="Domínio" error={error ?? undefined}>
                {(p) => <Input {...p} value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="www.seunegocio.com.br" autoComplete="off" inputMode="url" />}
              </Field>
            </div>
            <Button type="submit" loading={pending} disabled={!hostname.trim()}>
              <Plus aria-hidden /> Adicionar
            </Button>
          </form>
        </CardContent>
      </Card>

      {domains.map((d) => (
        <DomainCard
          key={d.id}
          domain={d}
          cnameTarget={cnameTarget}
          aRecords={aRecords}
          pending={pending}
          onCheck={() => run(() => clientCheckDomainAction({ prototypeId, domainId: d.id }))}
          onRemove={() => {
            if (window.confirm(`Remover ${d.hostname}? O site deixa de abrir por esse endereço.`)) run(() => clientRemoveDomainAction({ prototypeId, domainId: d.id }))
          }}
        />
      ))}
    </div>
  )
}

function DomainCard({
  domain,
  cnameTarget,
  aRecords,
  pending,
  onCheck,
  onRemove,
}: {
  domain: DomainView
  cnameTarget: string | null
  aRecords: string[]
  pending: boolean
  onCheck: () => void
  onRemove: () => void
}) {
  const status = DOMAIN_STATUS[domain.status]
  const text = dnsInstructionsText(domain, cnameTarget, aRecords)
  const subject = `Configuração do domínio ${domain.hostname}`
  const copy = () =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success("Instruções copiadas."),
      () => toast.error("Não foi possível copiar."),
    )
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-mono text-base break-all">{domain.hostname}</CardTitle>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        {domain.status === "active" ? (
          <CardDescription>Tudo certo: o site já abre por este endereço.</CardDescription>
        ) : domain.lastError ? (
          <CardDescription className="text-danger-text">{domain.lastError}</CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="grid min-w-0 gap-4 pt-4">
        {domain.status !== "active" ? (
          <>
            <DnsSteps domain={domain} cnameTarget={cnameTarget} aRecords={aRecords} />
            <div className="grid gap-2 rounded-lg border border-border bg-surface-2/50 p-3">
              <p className="text-sm font-medium">Outra pessoa cuida do seu domínio?</p>
              <p className="text-xs text-muted-foreground">Envie as instruções para o desenvolvedor ou para quem tem acesso ao painel do domínio.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={copy}>
                  <Copy aria-hidden /> Copiar instruções
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>
                    <Mail aria-hidden /> Enviar por e-mail
                  </a>
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
                    <MessageCircle aria-hidden /> Enviar no WhatsApp
                  </a>
                </Button>
              </div>
            </div>
          </>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {domain.status !== "active" ? (
            <Button size="sm" onClick={onCheck} loading={pending}>
              <RefreshCw aria-hidden /> Verificar agora
            </Button>
          ) : null}
          <Button size="sm" variant="danger-ghost" onClick={onRemove} disabled={pending}>
            <Trash2 aria-hidden /> Remover
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
