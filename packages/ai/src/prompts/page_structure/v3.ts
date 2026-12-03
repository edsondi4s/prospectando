import { withGuidelines } from "../guidelines"
import { pageStructureV2 } from "./v2"

/** v3: igual à v2, mais as diretrizes da agência aplicáveis ao segmento do lead. */
export const pageStructureV3 = withGuidelines(pageStructureV2, 3)
