/**
 * Convierte el IDL generado por anchor 1.2 (contratos/target/idl/catan_game.json)
 * al formato que entiende el cliente anchor 0.29 de la UI (Katan/src/idl/).
 *
 * Diferencias que rompen 0.29:
 *   1. Tipos definidos:
 *        anchor 1.2:  "type": { "defined": { "name": "Recurso" } }
 *        anchor 0.29: "type": { "defined": "Recurso" }
 *   2. accounts y events referencian sus structs por nombre (viven en "types");
 *      0.29 espera la definición inline en cada account/event.
 *
 * USO (desde contratos/):  node scripts/idl-para-ui.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const origen = path.join(aqui, "..", "target", "idl", "catan_game.json");
const destino = path.resolve(aqui, "..", "..", "src", "idl", "catan_game.json");

const idl = JSON.parse(fs.readFileSync(origen, "utf8"));

const normalizar = (obj) => {
  if (obj === "pubkey") return "publicKey"; // 1.2 "pubkey" → 0.29 "publicKey" (también dentro de arrays)
  if (Array.isArray(obj)) return obj.map(normalizar);
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "defined" && typeof v === "object" && v !== null && v.name) {
        out[k] = v.name;
      } else {
        out[k] = normalizar(v);
      }
    }
    return out;
  }
  return obj;
};

const convertido = normalizar(idl);

// Inlinear accounts y events desde types (por nombre)
const porNombre = new Map((convertido.types ?? []).map((t) => [t.name, t]));

if (Array.isArray(convertido.accounts)) {
  convertido.accounts = convertido.accounts.map((a) => {
    const def = porNombre.get(a.name);
    return def ? { name: a.name, type: def.type } : a;
  });
}
if (Array.isArray(convertido.events)) {
  convertido.events = convertido.events.map((e) => {
    const def = porNombre.get(e.name);
    return def ? { name: e.name, fields: def.type?.fields ?? [] } : e;
  });
}

fs.writeFileSync(destino, JSON.stringify(convertido, null, 2));
console.log("✅ IDL compatible con anchor 0.29 escrito en:");
console.log("   ", destino);
console.log("    instrucciones:", convertido.instructions.map((i) => i.name).join(", "));
console.log("    accounts inline:", convertido.accounts.map((a) => a.name).join(", "));
