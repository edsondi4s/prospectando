import { withGuidelines } from "../guidelines"
import { copywritingV2 } from "./v2"

/** v3: igual à v2, mais as diretrizes da agência aplicáveis ao segmento do lead. */
export const copywritingV3 = withGuidelines(copywritingV2, 3)
