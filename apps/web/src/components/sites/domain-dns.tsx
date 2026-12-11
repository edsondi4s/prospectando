"use client"

import { toast } from "@leadstudio/ui/toaster"
import { Copy } from "lucide-react"

export interface DomainView {
  id: string
  hostname: string
  status: "pending" | "verifying" | "active" | "failed"
  verificationToken: string
  lastError: string | null
  lastCheckedAt: string | null
}

export const DOMAIN_STATUS: Record<DomainView["status"], { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  pending: { label: "Aguardando DNS", tone: "neutral" },
  verifying: { label: "Verificando", tone: "warning" },
  active: { label: "Ativo", tone: "success" },
  failed: { label: "Não verificado", tone: "danger" },
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <button
        type="button"
        className="flex min-w-0 items-center gap-1.5 rounded border border-border bg-surface-2 px-2 py-1 text-left font-mono text-xs break-all hover:bg-surface-3"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(
            () => toast.success("Copiado."),
            () => toast.error("Não foi possível copiar."),
          )
        }}
        aria-label={`Copiar ${label}: ${value}`}
      >
        <span className="min-w-0 flex-1">{value}</span>
        <Copy aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
    </div>
  )
}

/** Instruções de DNS de um domínio: TXT de verificação + apontamento. */
export function DnsSteps({ domain, cnameTarget, aRecords }: { domain: DomainView; cnameTarget: string | null; aRecords: string[] }) {
  return (
    <ol className="grid list-decimal gap-2 pl-4 text-xs text-muted-foreground">
      <li>
        <div className="grid gap-1.5">
        <span>No painel do domínio (Registro.br, GoDaddy, Cloudflare…), crie um registro <strong className="text-foreground">TXT</strong>:</span>
        <CopyValue label="Nome" value={`_leadstudio.${domain.hostname}`} />
        <CopyValue label="Valor" value={`leadstudio-verify=${domain.verificationToken}`} />
        </div>
      </li>
      <li>
        <div className="grid gap-1.5">
        {cnameTarget ? (
          <>
            <span>
              Aponte <strong className="text-foreground">{domain.hostname}</strong> com um registro <strong className="text-foreground">CNAME</strong>:
            </span>
            <CopyValue label="Destino" value={cnameTarget} />
          </>
        ) : null}
        {aRecords.length > 0 ? (
          <>
            <span>{cnameTarget ? "Domínio sem www (não aceita CNAME)? Use registro(s) " : "Aponte o domínio com registro(s) "}<strong className="text-foreground">A</strong>:</span>
            {aRecords.map((ip) => (
              <CopyValue key={ip} label="Valor" value={ip} />
            ))}
          </>
        ) : null}
        {!cnameTarget && aRecords.length === 0 ? (
          <span>Aponte o domínio para o servidor dos sites. O endereço de destino ainda não foi configurado pela agência; peça a ela antes de continuar.</span>
        ) : null}
        </div>
      </li>
      <li>Clique em “Verificar”. A propagação do DNS pode levar de minutos a algumas horas.</li>
    </ol>
  )
}


/** Instruções em texto simples, para mandar a quem cuida do domínio. */
export function dnsInstructionsText(domain: Pick<DomainView, "hostname" | "verificationToken">, cnameTarget: string | null, aRecords: string[]): string {
  const lines = [
    `Configuração do domínio ${domain.hostname}`,
    "",
    "No painel do domínio (Registro.br, GoDaddy, Cloudflare...), crie estes registros:",
    "",
    "1) Registro TXT (verificação)",
    `   Nome: _leadstudio.${domain.hostname}`,
    `   Valor: leadstudio-verify=${domain.verificationToken}`,
    "",
  ]
  if (cnameTarget) lines.push("2) Registro CNAME (apontamento)", `   Nome: ${domain.hostname}`, `   Destino: ${cnameTarget}`, "")
  if (aRecords.length > 0) {
    lines.push(cnameTarget ? "   Se o domínio for sem www e não aceitar CNAME, use registro(s) A:" : "2) Registro(s) A (apontamento)")
    for (const ip of aRecords) lines.push(`   Nome: ${domain.hostname}  Valor: ${ip}`)
    lines.push("")
  }
  lines.push("A propagação do DNS pode levar de alguns minutos a algumas horas. Obrigado!")
  return lines.join("\n")
}
