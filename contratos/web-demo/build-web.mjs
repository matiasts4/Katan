// Empaqueta app/main.ts (con el IDL) en app/bundle.js para navegador.
// Rutas absolutas según la ubicación de este archivo: funciona desde cualquier CWD.
import { build } from "esbuild";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [path.join(aqui, "app", "main.ts")],
  bundle: true,
  outfile: path.join(aqui, "app", "bundle.js"),
  format: "iife",
  platform: "browser",
  target: "es2020",
  define: { "process.env.NODE_ENV": '"production"' },
  inject: [path.join(aqui, "app", "shims.js")],
  logLevel: "info",
});
console.log("✅ web-demo/app/bundle.js listo — sirve la carpeta en http://localhost:5173");
