import { readFileSync } from "node:fs"
import { build } from "esbuild"

// Empacota o código dos pacotes do workspace (TypeScript) e mantém as
// dependências de terceiros como externas (instaladas no deploy).
const pkg = JSON.parse(readFileSync("package.json", "utf8"))
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith("@leadstudio/"))

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  external,
  logLevel: "info",
})
