/**
 * Convierte el IDL generado por anchor 1.2 (contratos/target/idl/catan_game.json)
 * al formato que entiende el cliente anchor 0.29 de la UI (Katan/src/idl/).
 *
 * Diferencias que rompen 0.29:
 *   1. Tipos definidos:
 *        anchor 1.2:  "type": { "defined": { "name": "Recurso" } }
 *        anchor 0.29: "type": { "defined": "Recurso" }
 *   2. Tipos pubkey:
 *        anchor 1.2:  "pubkey"
 *        anchor 0.29: "publicKey"
 *   3. Instrucciones y cuentas en camelCase, sin discriminator/pda/address/relations,
 *      y flags `isMut` / `isSigner` en lugar de `writable` / `signer`.
 *   4. `accounts` y `events` con definición inline desde `types` y sin `discriminator`.
 *
 * USO (desde contratos/):  node scripts/idl-para-ui.mjs [ruta-idl-origen]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const toCamel = (s) =>
  typeof s === "string"
    ? s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())
    : s;

const normalizarFields = (fields) =>
  Array.isArray(fields)
    ? fields.map((field) => ({
        ...normalizar(field),
        name: toCamel(field.name),
      }))
    : fields;

const normalizar = (obj) => {
  if (obj === "pubkey") return "publicKey";
  if (Array.isArray(obj)) return obj.map(normalizar);
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "defined" && typeof v === "object" && v !== null && v.name) {
        out[k] = v.name;
      } else if (k === "fields" && Array.isArray(v)) {
        out[k] = normalizarFields(v);
      } else {
        out[k] = normalizar(v);
      }
    }
    return out;
  }
  return obj;
};

const aqui = path.dirname(fileURLToPath(import.meta.url));
const origenArg = process.argv[2];
const origen = origenArg
  ? path.resolve(process.cwd(), origenArg)
  : path.join(aqui, "..", "target", "idl", "catan_game.json");
const destino = path.resolve(aqui, "..", "..", "src", "idl", "catan_game.json");

const rawIdl = JSON.parse(fs.readFileSync(origen, "utf8"));
const convertido = normalizar(rawIdl);

const porNombre = new Map((convertido.types ?? []).map((t) => [t.name, t]));

const instructions = (convertido.instructions ?? []).map((ix) => ({
  name: toCamel(ix.name),
  ...(ix.docs ? { docs: ix.docs } : {}),
  accounts: (ix.accounts ?? []).map((acc) => ({
    name: toCamel(acc.name),
    isMut: Boolean(acc.writable ?? acc.isMut),
    isSigner: Boolean(acc.signer ?? acc.isSigner),
    ...(acc.docs ? { docs: acc.docs } : {}),
  })),
  args: (ix.args ?? []).map((arg) => ({
    name: toCamel(arg.name),
    type: normalizar(arg.type),
  })),
}));

const accounts = Array.isArray(convertido.accounts)
  ? convertido.accounts.map((a) => {
      const def = porNombre.get(a.name)?.type ?? a.type;
      return def ? { name: a.name, type: def } : { name: a.name };
    })
  : [];

const events = Array.isArray(convertido.events)
  ? convertido.events.map((e) => {
      const fields = porNombre.get(e.name)?.type?.fields ?? e.fields ?? [];
      return { name: e.name, fields };
    })
  : [];

const output = {
  version: rawIdl.version ?? rawIdl.metadata?.version ?? "0.1.0",
  name: rawIdl.name ?? rawIdl.metadata?.name ?? "catan_game",
  instructions,
  accounts,
  events,
  ...(Array.isArray(convertido.errors) ? { errors: convertido.errors } : {}),
  ...(Array.isArray(convertido.types) ? { types: convertido.types } : {}),
  metadata: {
    address:
      rawIdl.address ??
      rawIdl.metadata?.address ??
      "7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK",
  },
};

fs.writeFileSync(destino, JSON.stringify(output, null, 2));
console.log("IDL compatible con anchor 0.29 escrito en:", destino);
console.log("  instrucciones:", output.instructions.map((i) => i.name).join(", "));
console.log("  accounts inline:", output.accounts.map((a) => a.name).join(", "));
