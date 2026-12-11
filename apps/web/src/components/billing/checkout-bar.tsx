import type { BillingInterval } from "@leadstudio/db"
import { formatCents, formatPrice } from "@/lib/billing/format"

const STATUS_TEXT: Record<string, { title: string; text: string; tone: "ok" | "warn" }> = {
  ok: { title: "Tudo certo!", text: "Estamos confirmando com o Stripe. Em instantes o site fica ativo.", tone: "ok" },
  ativa: { title: "Este site já está assinado", text: "A assinatura está ativa. Fale com quem enviou a prévia para qualquer ajuste.", tone: "ok" },
  cancelada: { title: "Pagamento não concluído", text: "Nada foi cobrado. Você pode tentar de novo quando quiser.", tone: "warn" },
  limite: { title: "Muitas tentativas", text: "Aguarde alguns minutos e tente novamente.", tone: "warn" },
  indisponivel: { title: "Assinatura indisponível no momento", text: "Fale com quem enviou a prévia.", tone: "warn" },
  erro: { title: "Não foi possível abrir o pagamento", text: "Tente novamente em instantes.", tone: "warn" },
}

/**
 * Barra fixa no rodapé da prévia: plano, valor e o botão que leva ao
 * pagamento (Stripe). É um formulário POST (sem JavaScript).
 */
export function CheckoutBar({
  token,
  plan,
  status,
}: {
  token: string
  plan: { name: string; amountCents: number; setupFeeCents: number; interval: BillingInterval; trialDays?: number } | null
  status: string | undefined
}) {
  const notice = status ? STATUS_TEXT[status] : undefined
  if (!plan && !notice) return null
  const trial = plan?.trialDays ?? 0
  return (
    <>
      {/* Espaço para a barra não cobrir o rodapé do site. */}
      <div aria-hidden className="h-24" />
      <div className="fixed inset-x-0 bottom-0 z-[60] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-3xl gap-3 rounded-2xl border border-black/10 bg-white/95 p-3 text-neutral-900 shadow-[0_12px_40px_-12px_rgb(0_0_0/0.35)] backdrop-blur sm:flex sm:items-center sm:justify-between sm:p-3.5 sm:pl-5">
          {notice ? (
            <div role="status" className="min-w-0">
              <p className={notice.tone === "ok" ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>{notice.title}</p>
              <p className="text-sm text-neutral-600">{notice.text}</p>
            </div>
          ) : plan ? (
            <div className="min-w-0">
              <p className="truncate text-sm text-neutral-600">
                {trial > 0 ? <span className="font-semibold text-emerald-700">{trial} dias grátis · </span> : null}
                {plan.name}
              </p>
              <p className="text-lg leading-tight font-semibold tabular-nums">
                {trial > 0 ? <span className="mr-1 text-sm font-normal text-neutral-600">depois</span> : null}
                {formatPrice(plan.amountCents, plan.interval)}
                {plan.setupFeeCents > 0 ? <span className="ml-1 text-sm font-normal text-neutral-600">+ {formatCents(plan.setupFeeCents)} de implantação</span> : null}
              </p>
            </div>
          ) : null}
          {plan && status !== "ok" && status !== "ativa" ? (
            <form method="post" action={`/p/${token}/checkout`} className="shrink-0">
              <button
                type="submit"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-6 text-[15px] font-semibold text-white transition hover:bg-neutral-700 focus-visible:ring-4 focus-visible:ring-neutral-900/30 focus-visible:outline-none sm:w-auto"
              >
                {trial > 0 ? `Começar ${trial} dias grátis` : "Quero este site"}
                <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="size-4">
                  <path fillRule="evenodd" d="M3 10a.75.75 0 0 1 .75-.75h10.64l-3.22-3.22a.75.75 0 1 1 1.06-1.06l4.5 4.5a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 1 1-1.06-1.06l3.22-3.22H3.75A.75.75 0 0 1 3 10Z" clipRule="evenodd" />
                </svg>
              </button>
              <p className="mt-1 text-center text-[11px] text-neutral-500">
                {trial > 0 ? "Cartão no Stripe · nada cobrado hoje · cancele quando quiser" : "Pagamento seguro pelo Stripe"}
              </p>
            </form>
          ) : null}
        </div>
      </div>
    </>
  )
}
