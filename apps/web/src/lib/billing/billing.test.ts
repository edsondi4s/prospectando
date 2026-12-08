import type Stripe from "stripe"
import { describe, expect, it } from "vitest"
import { csvRow, monthKey, summarizeFinance } from "./finance"
import { formatPrice, monthlyCents, parseMoneyToCents, subscriptionLive } from "./format"
import { proposalHtml, renderProposal, whatsappNumber, whatsappUrl } from "./proposal"
import { accountFlags, invoicePayload, mapStatus, subscriptionPayload } from "./stripe-map"

const nbsp = (s: string) => s.replace(/\s/g, " ")

describe("format", () => {
  it("formata preço com intervalo", () => {
    expect(nbsp(formatPrice(9990, "month"))).toBe("R$ 99,90/mês")
    expect(nbsp(formatPrice(120000, "year"))).toBe("R$ 1.200,00/ano")
  })

  it.each([
    ["99,90", 9990],
    ["99.90", 9990],
    ["R$ 1.234,56", 123456],
    ["1.234", 123400],
    ["150", 15000],
    ["0,5", 50],
    ["", null],
    ["-10", null],
    ["abc", null],
  ] as const)("parseMoneyToCents(%s) = %s", (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected)
  })

  it("plano anual vira mensal", () => {
    expect(monthlyCents(120000, "year")).toBe(10000)
    expect(monthlyCents(9990, "month")).toBe(9990)
  })

  it("segue a regra do banco para o site no ar", () => {
    const now = Date.parse("2026-12-08T12:00:00Z")
    const future = "2026-12-10T00:00:00Z"
    const past = "2026-12-01T00:00:00Z"
    expect(subscriptionLive({ status: "active", activated_at: null, grace_until: null }, now)).toBe(true)
    expect(subscriptionLive({ status: "past_due", activated_at: past, grace_until: future }, now)).toBe(true)
    expect(subscriptionLive({ status: "past_due", activated_at: past, grace_until: past }, now)).toBe(false)
    expect(subscriptionLive({ status: "incomplete", activated_at: null, grace_until: future }, now)).toBe(false)
    expect(subscriptionLive({ status: "canceled", activated_at: past, grace_until: future }, now)).toBe(false)
  })
})

describe("proposta", () => {
  it("troca variáveis, mantém desconhecidas e remove vazias", () => {
    const text = renderProposal("Olá {{cliente}}!\n\n{{ plano }} por {{valor}}   \n\n\n\nVeja: {{link}} {{outra}}", {
      cliente: "Ana",
      plano: "Essencial",
      valor: "",
      link: "https://x.test/p/abc",
    })
    expect(text).toBe("Olá Ana!\n\nEssencial por\n\nVeja: https://x.test/p/abc {{outra}}")
  })

  it("gera HTML escapado com links https", () => {
    const html = proposalHtml("<b>oi</b>\nhttps://a.test/x?y=1\n\njavascript:alert(1)")
    expect(html).toContain("&lt;b&gt;oi&lt;/b&gt;<br>")
    expect(html).toContain('<a href="https://a.test/x?y=1"')
    expect(html).not.toContain('href="javascript')
  })

  it.each([
    ["+55 11 99999-0000", "5511999990000"],
    ["(11) 99999-0000", "5511999990000"],
    ["11 3333-4444", "551133334444"],
    ["0044 20 7946 0958", "442079460958"],
    ["123", null],
    [null, null],
  ] as const)("whatsappNumber(%s) = %s", (input, expected) => {
    expect(whatsappNumber(input)).toBe(expected)
  })

  it("monta o link do WhatsApp com o texto codificado", () => {
    expect(whatsappUrl("5511999990000", "Olá & tchau")).toBe("https://wa.me/5511999990000?text=Ol%C3%A1%20%26%20tchau")
  })
})

describe("financeiro", () => {
  const now = new Date("2026-12-08T12:00:00Z")
  const tz = "America/Sao_Paulo"

  it("usa o fuso para o mês", () => {
    expect(monthKey("2026-12-01T02:00:00Z", tz)).toBe("2026-11")
    expect(monthKey("2026-12-01T04:00:00Z", tz)).toBe("2026-12")
  })

  it("calcula MRR, recebido, em aberto e série mensal", () => {
    const f = summarizeFinance(
      [
        { status: "active", amount_cents: 10000, billing_interval: "month", activated_at: "2026-12-02T12:00:00Z", canceled_at: null },
        { status: "active", amount_cents: 120000, billing_interval: "year", activated_at: "2026-05-02T12:00:00Z", canceled_at: null },
        { status: "past_due", amount_cents: 5000, billing_interval: "month", activated_at: "2026-03-02T12:00:00Z", canceled_at: null },
        { status: "canceled", amount_cents: 5000, billing_interval: "month", activated_at: "2026-01-02T12:00:00Z", canceled_at: "2026-12-03T12:00:00Z" },
      ],
      [
        { status: "paid", amount_due_cents: 10000, amount_paid_cents: 10000, attempt_count: 1, paid_at: "2026-12-02T12:00:00Z", created_at: "2026-12-02T12:00:00Z" },
        { status: "paid", amount_due_cents: 5000, amount_paid_cents: 5000, attempt_count: 1, paid_at: "2026-11-02T12:00:00Z", created_at: "2026-11-02T12:00:00Z" },
        { status: "paid", amount_due_cents: 7000, amount_paid_cents: 7000, attempt_count: 1, paid_at: "2024-01-02T12:00:00Z", created_at: "2024-01-02T12:00:00Z" },
        { status: "open", amount_due_cents: 5000, amount_paid_cents: 0, attempt_count: 2, paid_at: null, created_at: "2026-12-04T12:00:00Z" },
        { status: "open", amount_due_cents: 3000, amount_paid_cents: 0, attempt_count: 0, paid_at: null, created_at: "2026-12-05T12:00:00Z" },
      ],
      { now, timeZone: tz },
    )
    expect(f.mrrCents).toBe(20000)
    expect(f.activeCount).toBe(2)
    expect(f.averageTicketCents).toBe(10000)
    expect(f.receivedThisMonthCents).toBe(10000)
    expect(f.receivedLastMonthCents).toBe(5000)
    expect(f.openCents).toBe(8000)
    expect(f.overdueCents).toBe(5000)
    expect(f.overdueCount).toBe(1)
    expect(f.newThisMonth).toBe(1)
    expect(f.canceledThisMonth).toBe(1)
    expect(f.monthly).toHaveLength(12)
    expect(f.monthly[0]?.month).toBe("2026-01")
    expect(f.monthly.at(-1)).toMatchObject({ month: "2026-12", cents: 10000 })
  })

  it("CSV neutraliza fórmulas e escapa separadores", () => {
    expect(csvRow(["=HYPERLINK(1)", 'a;"b"', null, 10])).toBe(`'=HYPERLINK(1);"a;""b""";;10`)
  })
})

describe("stripe-map", () => {
  it("mapeia status desconhecido para incompleto", () => {
    expect(mapStatus("active")).toBe("active")
    expect(mapStatus("algo_novo")).toBe("incomplete")
  })

  it("soma só os itens recorrentes e usa o maior fim de período", () => {
    const sub = {
      id: "sub_1",
      customer: { id: "cus_1" },
      status: "active",
      metadata: { prototypeId: "p1", planId: "pl1" },
      cancel_at_period_end: false,
      canceled_at: null,
      items: {
        data: [
          { price: { unit_amount: 9990, recurring: { interval: "month" } }, quantity: 1, current_period_end: 100 },
          { price: { unit_amount: 50000, recurring: null }, quantity: 1, current_period_end: 200 },
        ],
      },
    } as unknown as Stripe.Subscription
    expect(subscriptionPayload(sub, { email: "a@b.test" })).toMatchObject({
      subscriptionId: "sub_1",
      customerId: "cus_1",
      amountCents: 9990,
      interval: "month",
      periodEnd: 200,
      prototypeId: "p1",
      email: "a@b.test",
    })
  })

  it("ignora faturas sem assinatura", () => {
    const base = { id: "in_1", status: "paid", parent: null, status_transitions: { paid_at: 1 } } as unknown as Stripe.Invoice
    expect(invoicePayload(base)).toBeNull()
    const withSub = { ...base, parent: { subscription_details: { subscription: "sub_1" } }, amount_due: 10, amount_paid: 10 } as unknown as Stripe.Invoice
    expect(invoicePayload(withSub)).toMatchObject({ invoiceId: "in_1", subscriptionId: "sub_1", paidAt: 1 })
  })

  it("lê a situação da conta conectada (Accounts v2)", () => {
    const acct = (card: string, payouts: string, due?: string) =>
      ({
        configuration: { merchant: { capabilities: { card_payments: { status: card }, stripe_balance: { payouts: { status: payouts } } } } },
        requirements: due ? { summary: { minimum_deadline: { status: due } } } : {},
      }) as unknown as Stripe.V2.Core.Account
    expect(accountFlags(acct("active", "active"))).toEqual({ charges: true, payouts: true, details: true })
    expect(accountFlags(acct("pending", "pending", "currently_due"))).toEqual({ charges: false, payouts: false, details: false })
    expect(accountFlags(acct("pending", "pending", "eventually_due"))).toEqual({ charges: false, payouts: false, details: true })
    expect(accountFlags({} as Stripe.V2.Core.Account)).toEqual({ charges: false, payouts: false, details: true })
  })
})
