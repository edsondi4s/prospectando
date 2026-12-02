import { createHash } from "node:crypto"
import { z } from "zod"
import type { LlmStep, PipelineState } from "../steps"
import { analyzeLeadV1 } from "./analyze_lead/v1"
import { copywritingV1 } from "./copywriting/v1"
import { pageStructureV1 } from "./page_structure/v1"
import { positioningV1 } from "./positioning/v1"
import { segmentV1 } from "./segment/v1"
import { renderTemplate, type PromptDefinition } from "./shared"
import { sitePlanV1 } from "./site_plan/v1"
import { visualIdentityV1 } from "./visual_identity/v1"

export { BASE_RULES, dataBlock, renderTemplate, type PromptDefinition } from "./shared"

/** Versão ATIVA de cada etapa. Para trocar, crie `v<N+1>.ts` e aponte aqui. */
export const ACTIVE_PROMPTS: { [S in LlmStep]: PromptDefinition<S> } = {
  analyze_lead: analyzeLeadV1,
  segment: segmentV1,
  positioning: positioningV1,
  site_plan: sitePlanV1,
  page_structure: pageStructureV1,
  copywriting: copywritingV1,
  visual_identity: visualIdentityV1,
}

const hashCache = new WeakMap<object, string>()

/** sha256 de system + template + JSON Schema de saída (identifica o prompt exato usado). */
export function promptHash(def: PromptDefinition<LlmStep>): string {
  const cached = hashCache.get(def)
  if (cached) return cached
  const schema = z.toJSONSchema(def.schema, { unrepresentable: "any" })
  const hash = createHash("sha256")
    .update(JSON.stringify({ step: def.step, version: def.version, system: def.system, template: def.template, schema }))
    .digest("hex")
  hashCache.set(def, hash)
  return hash
}

export function promptId(def: PromptDefinition<LlmStep>): string {
  return `${def.step}/v${def.version}`
}

export function renderPrompt<S extends LlmStep>(def: PromptDefinition<S>, state: PipelineState): { system: string; user: string } {
  return { system: def.system, user: renderTemplate(def.template, def.vars(state)) }
}
