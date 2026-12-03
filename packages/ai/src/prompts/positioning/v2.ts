import { withGuidelines } from "../guidelines"
import { positioningV1 } from "./v1"

/** v2: igual à v1, mais as diretrizes da agência aplicáveis ao segmento do lead. */
export const positioningV2 = withGuidelines(positioningV1, 2)
