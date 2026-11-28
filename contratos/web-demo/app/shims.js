// Shims de browser: @solana/web3.js espera Buffer/process del entorno Node.
import { Buffer } from "buffer";

if (!globalThis.Buffer) globalThis.Buffer = Buffer;
if (!globalThis.global) globalThis.global = globalThis;
if (!globalThis.process) globalThis.process = { env: {} };
