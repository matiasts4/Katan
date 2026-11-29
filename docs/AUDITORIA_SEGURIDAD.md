# Auditoría de ciberseguridad — Katan

- **Fecha:** 2026-11-28
- **Commit auditado:** `f8454b0` (rama `main`)
- **Alcance:** contratos Anchor (`contratos/programs/katan`, `contratos/programs/catan_game`), API routes de Next.js (`src/app/api/*`), Supabase (`supabase/schema.sql`, `src/lib/supabase.ts`), multijugador Realtime (`src/lib/multiplayer.ts`, `src/app/page.tsx`), cliente/wallets, scripts y dependencias.
- **Método:** revisión manual del código, escaneo de secretos en todo el historial git, `npm audit`, tests (`112/112` OK), typecheck y build (OK).
- **Contexto:** todo corre en **Solana Devnet** (sin dinero real). Las severidades están pensadas para un despliegue en mainnet o con dinero real; para la demo de la hackathon el impacto real es menor, pero varios puntos contradicen lo que dice el README ("trustless") y un juez técnico los puede detectar.

## Resumen

| ID | Severidad | Componente | Hallazgo |
|----|-----------|------------|----------|
| K-01 | 🔴 Crítica | Contrato `katan` | El host elige al ganador a voluntad y se puede quedar con todo el pozo |
| K-02 | 🟠 Alta | Contrato `katan` | Fondos bloqueados para siempre (partida que no se llena / host que abandona) |
| S-01 | 🔴 Crítica | Supabase | Las tablas no tienen RLS: con la anon key pública se puede leer, editar y borrar todo |
| A-01 | 🔴 Crítica | `/api/rooms` | La API no tiene autenticación: cualquiera puede falsificar ganadores y el ranking, o cancelar y sobrescribir salas |
| M-01 | 🟠 Alta | Multijugador | La identidad en Realtime se declara, no se firma: se pueden inyectar jugadas y estados falsos |
| M-02 | 🟠 Alta | Multijugador | El host tiene autoridad total sobre el estado: puede hacer trampa sin que nadie lo detecte |
| A-02 | 🟠 Alta | `/api/bot-voice` | Endpoint abierto: permite gastar los créditos de ElevenLabs y hacer que la voz diga texto arbitrario |
| M-03 | 🟡 Media | Multijugador / API | Se filtra información oculta (mano y cartas de desarrollo del rival) |
| V-01 | 🟡 Media | `VictoryModal` | Si el ganador no tiene wallet asignada, el pozo se paga a quien firma |
| A-03 | 🟡 Media | `/api/bot-voice` | DoS de CPU con un `gameState` manipulado (DFS del camino más largo) |
| C-01 | 🟡 Media | Contrato `catan_game` | Una sola partida y banca global por deployment, con autoridad centralizada |
| C-02 | 🟡 Media | Contrato `catan_game` | Los recursos son tokens libremente transferibles; las reglas no se aplican on-chain |
| H-01 | 🟡 Media | Next.js | No hay cabeceras de seguridad (CSP, X-Frame-Options, etc.) |
| D-01 | 🔵 Baja | Dependencias | 18 vulnerabilidades en `npm audit` (2 altas, transitivas y poco explotables aquí) |
| K-03 | 🔵 Baja | Contrato `katan` | Los `TradeOffer` no mueven nada, no se pueden cancelar y en solo se autoaceptan |
| K-04 | 🔵 Baja | Contrato `katan` | Las cuentas no se cierran, así que el rent queda retenido |
| X-01 | 🔵 Baja | Script | `importar-phantom.mjs` dice ocultar la clave privada, pero la muestra en pantalla |
| A-04 | 🔵 Baja | API | Los mensajes de error internos de Supabase se devuelven al cliente |
| ✅ | Info | Repo | No hay secretos ni keypairs en el historial git y `.gitignore` está bien configurado |

---

## 🔴 K-01 — El host decide el ganador y cobra el pozo (contrato `katan`)

**Archivo:** `contratos/programs/katan/src/lib.rs:173-220`

`finish_match` solo verifica que quien firma sea el `host` y que `winner` esté en `players`. **No hay ninguna verificación de que esa persona haya ganado de verdad.** El `final_board_hash` se guarda tal cual, sin validarlo contra nada.

**Ataque:** el host crea una partida de 4 jugadores con un stake de 1 SOL y los otros 3 se unen (pozo de 4 SOL). Después el host llama a `finish_match(winner = host, hash = cualquier cosa)` y se lleva los 4 SOL. Los demás no tienen cómo disputarlo.

Esto contradice el README ("match stakes settle trustlessly"). Hoy el escrow es **custodiado por el host**, no trustless.

**Mitigación (de menor a mayor esfuerzo):**
1. **Consenso:** que `finish_match` requiera la firma de todos los jugadores, o de una mayoría (`remaining_accounts` como `Signer`), confirmando el mismo `winner` y el mismo `final_board_hash`. También sirve un flujo de dos pasos: `propose_result` → `confirm_result` por cada jugador, con un timeout.
2. **Árbitro neutral:** un servidor (oráculo) que vuelve a ejecutar la partida a partir del log de movimientos (el motor es puro y determinista) y firma el resultado. Así el contrato no confía en el host, sino en una clave de árbitro fija.
3. **Ventana de disputa:** el resultado queda "pendiente" N minutos y cualquier jugador puede impugnarlo.
4. Como mínimo, para la hackathon: **cambiar el texto del README** para que no diga "trustless" y explicar el modelo de confianza.

## 🟠 K-02 — Fondos bloqueados para siempre (contrato `katan`)

**Archivo:** `contratos/programs/katan/src/lib.rs:55-97, 222-256`

- `cancel_match` exige `status == 0 && player_count == 1`.
- La partida solo pasa a `Active` cuando `player_count == max_players`.
- Solo el host puede llamar a `finish_match`.

**Escenarios de bloqueo:**
- Una partida con `max_players = 4` donde se unen 2 jugadores y nadie más: queda en `Open` con 2 jugadores. **Nadie puede cancelarla ni terminarla**, y el stake del invitado queda atrapado para siempre.
- Una partida `Active` en la que el host pierde su wallet o abandona: el pozo queda atrapado para siempre.

**Mitigación:** agregar un `leave_match` (reembolso al jugador mientras la partida esté `Open`) y un `deadline: i64` en `MatchEscrow`. Pasado el deadline, cualquier jugador puede llamar a `refund_all` para devolver los stakes a prorrata. También conviene permitir `cancel_match` con varios jugadores, reembolsando a cada uno.

## 🔴 S-01 — Supabase sin Row Level Security

**Archivos:** `supabase/schema.sql`, `src/lib/supabase.ts:276-280`

El schema crea `rooms`, `match_events` y `leaderboard` **sin `alter table ... enable row level security`**. La `NEXT_PUBLIC_SUPABASE_ANON_KEY` va dentro del bundle del navegador, así que cualquiera puede llamar directo a la API REST de Supabase (PostgREST):

```bash
# Borrar el ranking completo con la anon key pública
curl -X DELETE "$SUPABASE_URL/rest/v1/leaderboard?wallet_address=neq.x" \
  -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
```

Además, `getAdminClient()` **cae a la anon key** si no está configurada `SUPABASE_SERVICE_ROLE_KEY`. Eso significa que el diseño actual *necesita* que la anon key tenga permiso de escritura.

**Mitigación:**
```sql
alter table public.rooms        enable row level security;
alter table public.match_events enable row level security;
alter table public.leaderboard  enable row level security;

-- Lectura pública mínima (ranking y lobby); toda escritura solo vía service_role en /api/rooms
create policy "leaderboard read" on public.leaderboard for select to anon using (true);
create policy "rooms read"       on public.rooms       for select to anon using (true);
-- (sin políticas de insert/update/delete para anon)
```
- Quitar el fallback a la anon key en `getAdminClient()`: si falta la service role key, conviene fallar o usar el store en memoria.
- Ojo: si `rooms` es legible por anon, `state_json` también lo es (ver M-03). Lo mejor es mover el estado a una tabla o columna sin acceso para anon, o exponer una vista sin `state_json`.

## 🔴 A-01 — `/api/rooms` no tiene autenticación ni autorización

**Archivo:** `src/app/api/rooms/route.ts`

Ninguna operación verifica *quién* llama. Todos los campos de wallet (`hostWallet`, `playerWallet`, `actorWallet`, `winnerWallet`) son texto libre que manda el cliente.

**Ataques concretos:**
- **Falsificar el ranking:**
  `PATCH {code, operation:"finish", winnerWallet:"<mi wallet>", potLamports: 1e15}`.
  Esto suma una victoria y "SOL ganado" sin límite. Sirve con cualquier sala, que se pueden listar con `GET /api/rooms`, o creando salas propias en bucle.
- **Sabotaje:** `operation:"cancel"` sobre cualquier sala ajena, o `operation:"sync"` con un `state_json` falso o `status:"finished"`.
- **Secuestro de asiento:** `operation:"join"` con `playerWallet` arbitrario. El host asigna al invitado según el último `PLAYER_JOINED` (`page.tsx:596-646`).
- **Llenado de la base:** `state_json` no tiene límite de tamaño y no hay rate limit.

**Mitigación:**
1. **Autenticación por firma de wallet (SIWS):** el cliente firma un mensaje `{code, operation, nonce, timestamp}` con `signMessage` de Phantom y el servidor lo verifica con `tweetnacl`/`@solana/web3.js` antes de aceptar cualquier wallet.
2. **Autorización por operación:** solo el `host_wallet` puede usar `cancel`, `finish` y `sync`; `join` solo puede hacerlo la wallet que firmó.
3. **`finish` verificable:** no aceptar `winnerWallet` ni `potLamports` del body. El servidor debe leer la cuenta `MatchEscrow` on-chain (`status == 2`, `winner`, el pozo pagado en esa tx) y registrar en el ranking solo lo que está on-chain.
4. Limitar el tamaño del body (por ejemplo, rechazar `state_json` > 256 KB) y agregar rate limiting (Vercel Firewall, Upstash o un middleware).

## 🟠 M-01 — Realtime: identidad declarada, no firmada

**Archivos:** `src/lib/multiplayer.ts:106-138`, `src/app/page.tsx:615-624, 693-705`

- El host acepta `game_action` si `envelope.actorWallet === actor.walletAddress`. Pero `actorWallet` lo escribe el propio emisor, y la wallet del invitado es pública (está en `state_json`). Cualquiera con la anon key y el código de sala (6 caracteres, listables) puede **jugar en nombre del invitado**.
- El invitado acepta **cualquier `state_sync`** del canal (`onState`) sin verificar que venga del host. Un tercero puede reemplazar el tablero del invitado por uno falso.

**Mitigación:**
- Firmar cada mensaje con la wallet (`signMessage` sobre `hash(action || seq || roomCode)`) y verificarlo en el receptor, o usar el token de sesión firmado de A-01.
- Usar **canales privados de Supabase Realtime** (`config: { private: true }`) con políticas RLS en `realtime.messages`, de modo que solo los participantes de la sala puedan leer y escribir.
- Agregar un número de secuencia y un nonce para evitar replays.

## 🟠 M-02 — El host tiene autoridad total sobre el estado

**Archivo:** `src/app/page.tsx` (modelo host-autoritativo)

El host aplica las reglas en su navegador y retransmite el estado. Desde la consola puede darse recursos, cambiar los dados o declararse ganador, y después firmar `finish_match` (K-01). El invitado no verifica nada.

**Mitigación:** las tiradas deberían ser verificables (commit-reveal entre jugadores, o VRF como Switchboard u ORAO en Solana). Además, cada cliente podría **volver a ejecutar las acciones** con el motor puro (`applyAction`) en lugar de aceptar estados completos, y comparar el `boardHash` en cada turno.

## 🟠 A-02 — `/api/bot-voice`: abuso de costos y TTS arbitrario

**Archivo:** `src/app/api/bot-voice/route.ts`; `src/game/bot.ts:66, 1504`

- Es un endpoint público, sin autenticación ni rate limit, y cada llamada consume créditos de ElevenLabs. Un script en bucle **agota la cuenta** en minutos.
- El transcript interpola `player.name` desde un `gameState` que controla el cliente (por ejemplo, `${winner.name} aseguró la victoria…`). Un atacante puede poner un `name` de miles de caracteres o con texto ofensivo, y **tu voz de marca lo leerá en voz alta** (más costo y riesgo reputacional).
- `voiceId` también viene del cliente, así que se puede usar cualquier voz de la cuenta, incluidas voces clonadas privadas.

**Mitigación:** rate limit por IP o wallet; truncar y sanitizar los nombres (por ejemplo, `[\p{L}\p{N} ]{1,24}`); limitar el transcript (por ejemplo, 300 caracteres); ignorar `voiceId` del cliente o validarlo contra una allowlist; cachear el audio por transcript.

## 🟡 M-03 — Fuga de información oculta

`GET /api/rooms` y `GET /api/rooms?code=X` devuelven `state_json` completo (`select("*")`), y el `state_sync` envía el estado completo al invitado. Eso incluye **las cartas en mano y las cartas de desarrollo ocultas de todos los jugadores**, incluidos los puntos de victoria secretos. Basta con abrir DevTools para hacer trampa.

**Mitigación:** filtrar el estado por destinatario (los rivales solo ven conteos) y no exponer `state_json` en el listado de salas.

## 🟡 V-01 — Pago al firmante cuando el ganador no tiene wallet

**Archivo:** `src/components/modals/VictoryModal.tsx:88`

```ts
const winnerPubkey = winner.walletAddress || wallet.publicKey?.toBase58();
```
Si el ganador no tiene `walletAddress` (un bot, o un invitado cuya wallet aún no se asignó), el pozo se paga **a la wallet que firma** (el host). En 1vBot eso significa que, aunque gane el bot, el host recupera su stake y el ranking lo cuenta como victoria.

**Mitigación:** si el ganador es un bot o no tiene wallet, no permitir `finish_match` y ofrecer `cancel` o reembolso. No usar nunca el firmante como fallback.

## 🟡 A-03 — DoS de CPU en `/api/bot-voice`

`evaluateBotAction` recorre el `gameState` que manda el cliente, sin límite de tamaño. `computePlayerLongestRoad` (`src/game/expansion.ts:795-861`) es una DFS con backtracking sobre aristas, de costo exponencial en grafos densos. Un `board` fabricado puede dejar la función serverless ocupada hasta su timeout, y en Vercel eso se paga en GB-s. *(Es plausible; no lo reproduje.)*

**Mitigación:** validar el `gameState` con un schema (zod) y límites estrictos (radio ≤ 2, ≤ 54 vértices, ≤ 72 aristas, ≤ 4 jugadores), o reconstruir el tablero en el servidor a partir del `mode`.

## 🟡 C-01 — `catan_game`: partida y banca global únicas

**Archivo:** `contratos/programs/catan_game/src/lib.rs:423-430`

La PDA `["partida"]` es única por deployment: **todas las partidas del mundo comparten 19 cartas por recurso** y una sola `authority`. Solo esa wallet puede `repartir` y `robar`, y ya está fijada desde el despliegue. Con dos partidas simultáneas, la banca se agota y ningún otro host puede repartir.

**Mitigación:** agregar `match_id` (o la PDA del `MatchEscrow`) a las seeds: `["partida", match_id]`, `["mint", partida, recurso]`, etc. Así cada sala tiene su banca y su autoridad.

## 🟡 C-02 — `catan_game`: las reglas no se aplican on-chain

- Las cartas son SPL tokens estándar: el jugador puede **transferirlas a otra wallet** (el propio README lo menciona), venderlas o acapararlas para vaciar la banca global (C-01).
- `repartir` no valida dados ni tablero: la autoridad reparte lo que quiera.
- `robar` requiere la firma de la víctima, que puede simplemente negarse.
- `catan_game` y `katan` no están vinculados: los tokens on-chain no influyen en quién gana el pozo.

**Mitigación:** emitir los mints con la **freeze authority** en la PDA y congelar las cuentas (descongelarlas solo dentro de las instrucciones), o usar Token-2022 con *non-transferable* o un *transfer hook* que solo permita mover tokens desde el programa. Además, vincular el resultado de `katan` a la lectura de los saldos on-chain.

## 🟡 H-01 — Sin cabeceras de seguridad HTTP

`next.config.mjs` no define `headers()`. Faltan `Content-Security-Policy`, `X-Frame-Options`/`frame-ancestors` (clickjacking sobre las firmas de Phantom), `Referrer-Policy`, `X-Content-Type-Options` y `Permissions-Policy`.

**Mitigación:**
```js
async headers() {
  return [{ source: "/(.*)", headers: [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  ]}];
}
```

## 🔵 D-01 — Dependencias (`npm audit --omit=dev`)

18 vulnerabilidades: 2 altas (`toml` por `@coral-xyz/anchor`, la "alta" de anchor es heredada) y 16 moderadas (`uuid`, `jayson`, `stream-json`, la cadena de `@solana/wallet-adapter-*`). **Ninguna tiene fix compatible.** `toml` solo se usa para parsear `Anchor.toml` en Node (no hay input del usuario) y `uuid` solo es vulnerable cuando se le pasa `buf`. El riesgo práctico es bajo. Conviene revisar de nuevo al subir de versión de Anchor.

## 🔵 K-03 / K-04 — Detalles del contrato `katan`

- `TradeOffer` no transfiere recursos ni SOL: es solo un registro. No existe `cancel_trade` (el estado `2 = Cancelled` nunca se usa). En partidas de 1 jugador, el proposer puede aceptar su propia oferta.
- `MatchEscrow` y `TradeOffer` nunca se cierran (`close = ...`), así que el rent (~0.003 SOL por partida) queda retenido para siempre.
- `stake_lamports` no tiene máximo; conviene ponerle un tope por UX.

## 🔵 X-01 — `importar-phantom.mjs` muestra la clave privada

**Archivo:** `contratos/scripts/importar-phantom.mjs:22-23`

```js
const eraRaw = process.stdin.isTTY && process.stdin.isRaw; // isRaw es false al inicio
if (eraRaw) process.stdin.setRawMode(true);               // → nunca se activa
```
Como `isRaw` arranca en `false`, nunca se activa el modo raw y **la clave privada se ve en la terminal** mientras se escribe (queda expuesta en grabaciones de pantalla o streams). Además, en Windows `process.env.HOME` puede no existir.

**Mitigación:** `if (process.stdin.isTTY) process.stdin.setRawMode(true)` y usar `os.homedir()`. Para el futuro, mejor generar una keypair dedicada de deploy (`solana-keygen new`) en vez de exportar la de Phantom.

## 🔵 A-04 — Errores internos expuestos

`handleRouteError` devuelve `error.message` tal cual (incluye mensajes de PostgREST). Conviene registrar el detalle en el servidor y responder un mensaje genérico.

## ✅ Lo que está bien

- No hay secretos, `.env` ni keypairs en **ningún commit** del historial. `.gitignore` cubre `.env*`, `*-keypair.json` y `*wallet*.json`.
- `ELEVENLABS_API_KEY` y `SUPABASE_SERVICE_ROLE_KEY` se usan solo en el servidor (sin el prefijo `NEXT_PUBLIC_`).
- La wallet mock (`#mock-HOST`/`#mock-GUEST`) solo se activa con `NODE_ENV === "development"`, y los arrays son claves **públicas**, no privadas.
- Contratos: aritmética con `checked_*`, PDAs con seeds y `bump` guardado, `Signer` donde corresponde, y validación de mints contra `partida.mints`. Al pagar, se respeta el mínimo de rent.
- No hay `dangerouslySetInnerHTML`, `eval` ni sinks XSS evidentes. El límite del ranking está acotado a 100.
- Tests, typecheck y build pasan.

## Prioridad sugerida

**Para la demo (horas):**
1. S-01: activar RLS y quitar el fallback a la anon key.
2. A-02: rate limit y sanitizar el nombre en `bot-voice`.
3. V-01: no usar el firmante como fallback del ganador.
4. A-01 parcial: que `finish` lea el ganador on-chain en vez del body.
5. Ajustar el README: explicar el modelo de confianza y no decir "trustless".
6. X-01: arreglar el modo raw del script.

**Para producción o mainnet:** K-01, K-02, M-01, M-02, C-01 y C-02 requieren rediseñar los contratos y el protocolo multijugador.
