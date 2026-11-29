#!/usr/bin/env node
/**
 * Importa la clave privada de tu wallet Phantom (devnet) al archivo que usa
 * el CLI de Solana (~/.config/solana/id.json), para poder desplegar el
 * contrato y firmar como AUTORIDAD del juego.
 *
 * USO:
 *   node scripts/importar-phantom.mjs
 *
 * La clave se escribe OCULTA (no se ve en pantalla) y NUNCA sale de tu
 * máquina. Se hace backup del id.json anterior si existía.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bs58 from "bs58";

function preguntaOculta(pregunta) {
  return new Promise((resolve) => {
    process.stdout.write(pregunta);
    process.stdout.write("\n> ");
    let input = "";
    // Raw mode disables terminal echo so the private key is never displayed.
    const eraRaw = Boolean(process.stdin.isTTY);
    if (eraRaw) process.stdin.setRawMode(true);
    process.stdin.resume();
    const alDato = (ch) => {
      ch = ch.toString("utf8");
      if (ch === "\n" || ch === "\r" || ch === "\u0004") {
        process.stdin.removeListener("data", alDato);
        if (eraRaw) process.stdin.setRawMode(false);
        process.stdin.pause(); // let the script exit after reading the key
        process.stdout.write("\n");
        resolve(input.trim());
      } else if (ch === "\u0003") {
        // Ctrl+C
        process.stdout.write("\nCancelado.\n");
        process.exit(1);
      } else if (ch === "\u007f" || ch === "\b") {
        input = input.slice(0, -1);
      } else {
        input += ch;
      }
    };
    process.stdin.on("data", alDato);
  });
}

console.log("=== Importar wallet de Phantom para deploy en devnet ===\n");
console.log("En Phantom:  Cuenta (arriba izquierda) → ⚙︎/detalles de la cuenta");
console.log("              → \"Show Private Key\" / \"Exportar clave privada\"");
console.log("              (Phantom te pedirá tu contraseña). Copia la clave base58.\n");

const clave = await preguntaOculta("Pega la clave privada (no se mostrará) y presiona Enter:");

if (!clave || clave.length < 80) {
  console.error("✗ Eso no parece una clave privada de Phantom (base58, ~88 caracteres).");
  process.exit(1);
}

let bytes;
try {
  bytes = Uint8Array.from(bs58.decode(clave));
} catch {
  console.error("✗ No pude decodificar la clave. Asegúrate de copiarla completa.");
  process.exit(1);
}
if (bytes.length !== 64) {
  console.error(`✗ Clave inválida: se esperaban 64 bytes, llegaron ${bytes.length}.`);
  process.exit(1);
}

const pubkey = bs58.encode(bytes.slice(32)); // los últimos 32 bytes son la pubkey

const destino = path.join(os.homedir(), ".config", "solana", "id.json");
fs.mkdirSync(path.dirname(destino), { recursive: true });
if (fs.existsSync(destino)) {
  fs.copyFileSync(destino, `${destino}.bak-${Date.now()}`);
  console.log("(Se hizo backup del id.json anterior)");
}
fs.writeFileSync(destino, JSON.stringify(Array.from(bytes)), { mode: 0o600 });

console.log("\n✅ Wallet importada correctamente");
console.log("   Pubkey :", pubkey);
console.log("   Archivo:", destino);
console.log("\nSiguiente: vuelve con Hermes para desplegar el contrato a devnet,");
console.log("o corre:  anchor deploy --provider.cluster devnet");
