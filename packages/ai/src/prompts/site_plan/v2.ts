import { withGuidelines } from "../guidelines"
import { sitePlanV1 } from "./v1"

/** v2: igual à v1, mais as diretrizes da agência aplicáveis ao segmento do lead. */
export const sitePlanV2 = withGuidelines(sitePlanV1, 2)
