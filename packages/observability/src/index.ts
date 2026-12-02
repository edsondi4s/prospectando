import { pino, type Logger, type LoggerOptions } from "pino"

/**
 * Caminhos removidos dos logs. Nunca registrar segredos, tokens ou PII sensível.
 */
export const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "access_token",
  "refresh_token",
  "*.access_token",
  "*.refresh_token",
  "authorization",
  "*.authorization",
  "headers.cookie",
  "headers.authorization",
  "cookie",
  "secret",
  "*.secret",
  "apiKey",
  "*.apiKey",
  "code",
  "*.code",
] as const

export function createLogger(options: { service: string; level?: string | undefined } & LoggerOptions): Logger {
  const { service, level, ...rest } = options
  return pino({
    level: level ?? process.env.LOG_LEVEL ?? "info",
    base: { service },
    redact: { paths: [...REDACT_PATHS], censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
    ...rest,
  })
}

/** Serializa erros desconhecidos sem vazar objetos arbitrários. */
export function serializeError(error: unknown): { name: string; message: string; stack?: string | undefined } {
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack }
  return { name: "UnknownError", message: typeof error === "string" ? error : "Erro desconhecido" }
}

export type { Logger }
