import "server-only"

import { createLogger } from "@leadstudio/observability"

export const logger = createLogger({ service: "web", level: process.env.LOG_LEVEL })
