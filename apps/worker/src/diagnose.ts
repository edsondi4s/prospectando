/**
 * Diagnóstico do worker de geração: `pnpm worker:diagnose`.
 *
 * Verifica, sem alterar dados: variáveis de ambiente, Redis (fila), Supabase
 * (chave secreta e RPCs do worker) e o provedor de IA escolhido (Anthropic ou
 * OpenRouter: chave e modelo) e a chave opcional do Pexels (fotos e vídeos).
 * Nunca imprime valores de chaves.
 *
 * Com `pnpm worker:diagnose --gerar-teste`, executa o pipeline completo com um lead de exemplo,
 * SEM gravar no banco, e salva o SiteDocument em `generation-test.json`.
 * Com a Anthropic consome créditos (aprox. US$ 1–3 com Opus); com um modelo
 * gratuito do OpenRouter não tem custo, mas conta no limite diário de requisições.
 */
import { writeFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import Anthropic from "@anthropic-ai/sdk"
import { LLMError, runGeneration, type AiCallRecord } from "@leadstudio/ai"
import { MediaError, createStockSources, resolveMedia } from "@leadstudio/ai/media"
import { GeminiProvider } from "@leadstudio/ai/gemini"
import { OPENROUTER_BASE_URL } from "@leadstudio/ai/openrouter"
import { Redis } from "ioredis"
import { createAiProvider, selectedProvider } from "./ai-provider"
import { readWorkerEnv, type WorkerEnv } from "./env"
import { stockSources } from "./media"
import { createWorkerRpc } from "./rpc"

/** CLI: saída direta no terminal (o logger estruturado é para o processo do worker). */
const print = (text: string) => process.stdout.write(`${text}\n`)

type Status = "ok" | "warn" | "fail"
const ICON: Record<Status, string> = { ok: "✓", warn: "!", fail: "✗" }
let failures = 0

function report(status: Status, title: string, detail?: string) {
  if (status === "fail") failures += 1
  print(`${ICON[status]} ${title}${detail ? `\n    ${detail.replace(/\n/g, "\n    ")}` : ""}`)
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function checkRedis(env: WorkerEnv) {
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true, connectTimeout: 5_000, maxRetriesPerRequest: 1, retryStrategy: () => null })
  redis.on("error", () => undefined)
  try {
    await redis.connect()
    await redis.ping()
    const info = await redis.info("server")
    const version = /redis_version:([\d.]+)/.exec(info)?.[1] ?? "?"
    const [major = 0, minor = 0] = version.split(".").map(Number)
    if (major > 6 || (major === 6 && minor >= 2)) report("ok", `Redis conectado (versão ${version})`)
    else report("warn", `Redis conectado, mas versão ${version}`, "O BullMQ recomenda Redis 6.2 ou mais novo.")
  } catch (error) {
    report(
      "fail",
      "Redis inacessível",
      `${message(error)}\nNo Windows: instale o Memurai (compatível com Redis) ou rode "docker run -d -p 6379:6379 redis:7".\nUse o mesmo REDIS_URL no worker e no app web (ex.: redis://127.0.0.1:6379).`,
    )
  } finally {
    redis.disconnect()
  }
}

async function checkSupabase(env: WorkerEnv) {
  try {
    await createWorkerRpc(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY).orphans(env.STALE_AFTER_SECONDS, 1)
    report("ok", "Supabase: chave secreta aceita e RPCs do worker disponíveis")
  } catch (error) {
    const text = message(error)
    const hint = /permission|denied|JWT|Invalid API key|unauthorized/i.test(text)
      ? "Use a chave SECRETA (sb_secret_…) em Project Settings → API Keys → Secret keys, não a publishable."
      : /does not exist|Could not find the function/i.test(text)
        ? "As migrations da Etapa 4 não foram aplicadas neste projeto."
        : "Confira SUPABASE_URL e a conexão com a internet."
    report("fail", "Supabase recusou a chamada do worker", `${text}\n${hint}`)
  }
}

async function checkAnthropic(env: WorkerEnv): Promise<boolean> {
  if (!env.ANTHROPIC_API_KEY) {
    report("fail", "ANTHROPIC_API_KEY ausente", "Sem ela o worker sobe, mas não consome a fila (o app informa que o gerador está indisponível).\nCrie a chave em console.anthropic.com → API Keys e coloque em apps/worker/.env.local.")
    return false
  }
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 15_000 })
    const model = await client.models.retrieve(env.ANTHROPIC_MODEL)
    report("ok", `Anthropic: chave válida, modelo ${model.id} disponível`)
    return true
  } catch (error) {
    const status = error instanceof Anthropic.APIError ? error.status : undefined
    const hint =
      status === 401
        ? "Chave inválida ou revogada."
        : status === 404
          ? `O modelo "${env.ANTHROPIC_MODEL}" não está disponível para esta conta; ajuste ANTHROPIC_MODEL.`
          : status === 403
            ? "A chave não tem permissão (verifique a organização/workspace no console)."
            : "Verifique a conexão com api.anthropic.com."
    report("fail", "Anthropic recusou a chave ou o modelo", `${message(error)}\n${hint}`)
    return false
  }
}

async function checkOpenRouter(env: WorkerEnv): Promise<boolean> {
  if (!env.OPENROUTER_API_KEY) {
    report("fail", "OPENROUTER_API_KEY ausente", "Crie a chave em openrouter.ai → Keys e coloque em apps/worker/.env.local.")
    return false
  }
  const headers = { Authorization: `Bearer ${env.OPENROUTER_API_KEY}` }
  try {
    const keyRes = await fetch(`${OPENROUTER_BASE_URL}/key`, { headers, signal: AbortSignal.timeout(15_000) })
    if (keyRes.status === 401 || keyRes.status === 403) {
      report("fail", "OpenRouter recusou a chave", "Chave inválida ou revogada. Gere outra em openrouter.ai → Keys.")
      return false
    }
    if (!keyRes.ok) {
      report("fail", `OpenRouter respondeu ${String(keyRes.status)} ao validar a chave`, "Tente de novo em alguns minutos.")
      return false
    }
    const key = (await keyRes.json()) as { data?: { is_free_tier?: boolean } }
    report(
      "ok",
      "OpenRouter: chave válida",
      key.data?.is_free_tier
        ? "Conta sem créditos: modelos gratuitos têm limite diário de requisições (cada site usa cerca de 7 a 15)."
        : undefined,
    )
  } catch (error) {
    report("fail", "OpenRouter inacessível", `${message(error)}\nVerifique a conexão com openrouter.ai.`)
    return false
  }

  if (env.OPENROUTER_MODEL === "openrouter/free") {
    report("ok", "Modelo: openrouter/free (escolhe um modelo gratuito a cada etapa, sem custo)")
    return true
  }
  try {
    const res = await fetch(`${OPENROUTER_BASE_URL}/models`, { headers, signal: AbortSignal.timeout(15_000) })
    const list = (await res.json()) as { data?: { id: string; pricing?: { prompt?: string; completion?: string } }[] }
    const model = list.data?.find((m) => m.id === env.OPENROUTER_MODEL)
    if (!model) {
      report("fail", `Modelo "${env.OPENROUTER_MODEL}" não encontrado no OpenRouter`, "Use openrouter/free ou copie o id exato em openrouter.ai/models (filtro: free).")
      return false
    }
    const free = Number(model.pricing?.prompt ?? "1") === 0 && Number(model.pricing?.completion ?? "1") === 0
    report(free ? "ok" : "warn", `Modelo ${model.id} disponível${free ? " (gratuito)" : ""}`, free ? undefined : "Este modelo é pago: cada geração consome créditos do OpenRouter.")
    return true
  } catch (error) {
    report("warn", "Não foi possível conferir o modelo no OpenRouter", message(error))
    return true
  }
}

async function checkGemini(env: WorkerEnv): Promise<boolean> {
  if (!env.GEMINI_API_KEY) {
    report("fail", "GEMINI_API_KEY ausente", "Crie a chave grátis em aistudio.google.com → Get API key e coloque em apps/worker/.env.local.")
    return false
  }
  try {
    await new GeminiProvider({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }).check(AbortSignal.timeout(15_000))
    report(
      "ok",
      `Gemini: chave válida, modelo ${env.GEMINI_MODEL} disponível`,
      env.GEMINI_TIER === "free"
        ? "Nível gratuito: limites por minuto e por dia variam por modelo (veja em aistudio.google.com → Usage). Cada site usa cerca de 7 a 15 chamadas."
        : undefined,
    )
    return true
  } catch (error) {
    const code = error instanceof LLMError ? error.code : "unknown"
    const hint =
      code === "auth"
        ? "Chave inválida ou sem acesso à Gemini API. Gere outra em aistudio.google.com → Get API key."
        : code === "invalid_request"
          ? "Modelo não encontrado. Use gemini-flash-latest ou o id de um modelo listado no AI Studio."
          : "Verifique a conexão com generativelanguage.googleapis.com."
    report("fail", "Gemini recusou a chave ou o modelo", `${message(error)}\n${hint}`)
    return false
  }
}

async function checkAi(env: WorkerEnv): Promise<boolean> {
  const name = selectedProvider(env)
  if (name === "gemini") return checkGemini(env)
  if (name === "openrouter") return checkOpenRouter(env)
  if (name === "anthropic") return checkAnthropic(env)
  report(
    "fail",
    "Nenhum provedor de IA configurado",
    "Sem chave o worker sobe, mas não consome a fila (o app informa que o gerador está indisponível).\nGrátis: crie uma chave do Gemini em aistudio.google.com → Get API key e preencha GEMINI_API_KEY em apps/worker/.env.local (ou OPENROUTER_API_KEY, de openrouter.ai → Keys).\nOu use a Anthropic: ANTHROPIC_API_KEY (console.anthropic.com → API Keys).",
  )
  return false
}

async function checkMedia(env: WorkerEnv) {
  const sources = stockSources(env)
  if (sources.length === 0) {
    report(
      "warn",
      "Nenhum banco de fotos configurado: os sites saem com placeholders no lugar das fotos",
      "Gratuito, escolha um ou mais (em apps/worker/.env.local):\n- PIXABAY_API_KEY (pixabay.com/api/docs, fotos e vídeos);\n- UNSPLASH_ACCESS_KEY (unsplash.com/developers, só fotos);\n- PEXELS_API_KEY (pexels.com/api, fotos e vídeos).",
    )
    return
  }
  for (const source of sources) {
    try {
      await source.check(AbortSignal.timeout(15_000))
      report("ok", `${source.label}: chave válida (${source.hasVideos ? "fotos e vídeos" : "só fotos"})`)
    } catch (error) {
      const auth = error instanceof MediaError && error.code === "auth"
      report("warn", auth ? `${source.label} recusou a chave` : `${source.label} inacessível`, `${message(error)}
O próximo banco configurado assume; sem nenhum, os sites saem com placeholders.`)
    }
  }
}

async function testGeneration(env: WorkerEnv) {
  print("\nGeração de teste (sem gravar no banco)…")
  const provider = createAiProvider(env)
  if (!provider) {
    report("fail", "Geração de teste não executada: provedor de IA sem chave")
    return
  }
  print(`  Provedor: ${provider.id} · modelo: ${provider.model}`)
  const calls: AiCallRecord[] = []
  const steps: Record<string, { output?: unknown }> = {}
  const started = Date.now()
  const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`
  try {
    const result = await runGeneration(
      {
        jobId: randomUUID(),
        organizationName: "Agência de teste",
        lead: {
          name: "Padaria Pão Dourado",
          category: "Padaria",
          niche: "Padaria",
          website_url: null,
          phone_display: "(19) 3232-4545",
          email: null,
          address: "Rua Barão de Jaguara, 900 - Centro",
          city: "Campinas",
          state: "SP",
          rating: null,
          ratings_count: null,
        },
        input: { instructions: "Destacar pães artesanais e encomendas para festas." },
        steps,
      },
      {
        provider,
        checkpoint: async (step, output) => {
          steps[step] = { output }
          return "running"
        },
        recordCall: async (call) => {
          calls.push(call)
          const cost = (call.cost_micros / 1e6).toFixed(4)
          const errors = call.validation_errors ? ` — reparo: ${call.validation_errors.slice(0, 2).join("; ")}` : ""
          print(`  [${elapsed()}] ${call.step} (tentativa ${call.attempt}): ${call.output_tokens} tokens, US$ ${cost}${errors}`)
        },
        budgetOk: async () => true,
        onStep: (step, phase) => {
          if (phase === "start") print(`  [${elapsed()}] ${step}: aguardando o modelo…`)
        },
        persist: async () => randomUUID(),
        // Teste sem gravar nada: o Pixabay (que copia para o Storage) fica de fora.
        media: (request, signal) =>
          resolveMedia(createStockSources(env), request, { orgId: "", signal, onWarning: (m, err) => print(`  ! ${m} ${message(err)}`) }),
      },
    )
    const file = "generation-test.json"
    writeFileSync(file, JSON.stringify(result.document, null, 2))
    const pages = result.document.pages.map((p) => p.path).join(", ")
    report("ok", `Geração concluída em ${elapsed()}: páginas ${pages}`, `Documento salvo em apps/worker/${file}.`)
  } catch (error) {
    report("fail", `Geração falhou após ${elapsed()}`, message(error))
  } finally {
    const total = calls.reduce((sum, c) => sum + c.cost_micros, 0)
    print(`  Chamadas: ${calls.length} · custo estimado: US$ ${(total / 1e6).toFixed(4)}`)
  }
}

async function main() {
  print("Diagnóstico do worker de geração\n")
  let env: WorkerEnv
  try {
    env = readWorkerEnv()
    report("ok", "Variáveis de ambiente válidas")
  } catch (error) {
    report("fail", "Variáveis de ambiente", `${message(error)}\nCopie apps/worker/.env.example para apps/worker/.env.local e preencha.`)
    process.exitCode = 1
    return
  }
  await checkRedis(env)
  await checkSupabase(env)
  const aiOk = await checkAi(env)
  await checkMedia(env)
  if (process.argv.includes("--gerar-teste")) {
    if (aiOk) await testGeneration(env)
    else report("fail", "Geração de teste não executada: corrija o provedor de IA primeiro")
  }
  print(failures === 0 ? "\nTudo certo. Rode o worker com: pnpm --filter @leadstudio/worker dev" : `\n${failures} problema(s) encontrado(s).`)
  process.exitCode = failures === 0 ? 0 : 1
}

await main()
