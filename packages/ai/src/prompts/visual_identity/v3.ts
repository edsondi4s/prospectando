import { withGuidelines } from "../guidelines"
import { visualIdentityV2 } from "./v2"

/** v3: igual à v2, mais as diretrizes da agência aplicáveis ao segmento do lead. */
export const visualIdentityV3 = withGuidelines(visualIdentityV2, 3)
