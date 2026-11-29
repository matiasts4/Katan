# Revisión independiente de los arreglos de la auditoría — Katan

- **Rama:** `fix/security-audit-quick-wins` @ `031e214` (base `main` @ `f8454b0`). No está en ningún remoto.
- **Commits revisados:** `a2f1c13`, `d3120c0`, `3d442f5`, `92db9b6`, `031e214`.
- **Método:** lectura del diff y de sus llamadores, skill `code-review` en nivel `high`, y pruebas aisladas fuera del repo (almacén en memoria y RPC simulado, sin llamadas a Supabase, Devnet ni ElevenLabs).
- **Código:** no se editó ni se hizo commit. Este informe es el único archivo escrito en el repo.

## Veredicto

**La rama todavía no está lista para PR.** S1 cumple. La promesa central de S3 ("sin doble conteo") **no se cumple**: un solo escrow se puede sumar al ranking sin límite. La voz del bot todavía lee texto arbitrario. Además, la guía para jueces del README describe un comportamiento que la rama eliminó.

Los 138 tests pasan porque no cubren estos caminos.

### Estado verificado

| Comando | Resultado |
|---|---|
| `npm test` | 19 archivos, **138/138** OK |
| `npm run typecheck` | OK |
| `npm run build` | OK (Next 16.4.6, webpack); árbol git limpio después |
| Cabeceras | Presentes en `.next/routes-manifest.json` con `source: "/(.*)"` (no levanté `next start`) |

---

## 1. Hallazgo por hallazgo

| ID | Estado | ¿Severidad original correcta? | Evidencia |
|---|---|---|---|
| **K-01** host decide ganador | Fuera de alcance. Documentado en el README | Sí, crítica con dinero real | `contratos/programs/katan/src/lib.rs:173-220`: solo exige firma del host y `winner ∈ players` |
| **K-02** fondos bloqueados | Fuera de alcance. Documentado | Sí, alta | `lib.rs:92-94`, `lib.rs:222-230` (`cancel_match` exige `status == 0 && player_count == 1`) |
| **S-01** sin RLS | **Resuelto en el repo.** Falta aplicarlo y probarlo en Supabase | Sí, crítica | `supabase/schema.sql:71-85` (RLS y solo `select`); `src/lib/supabase.ts:275-283` (sin fallback a anon). La lectura de `state_json` sigue abierta (ver M-03) |
| **A-01** API sin autenticación | **Parcial, y el arreglo de `finish` se evade** (N-01, N-02, N-05) | Algo alta: yo la pondría **Alta**. Afecta la integridad del ranking y de las salas, sin robo directo de fondos | `src/app/api/rooms/route.ts:446-556` verifica on-chain; `sync`, `join` y `cancel` siguen sin autenticación (`route.ts:304-444`, `558-607`) |
| **M-01** Realtime sin firma | Fuera de alcance | Sí, alta, pero **incompleta** (N-11) | `src/lib/multiplayer.ts:106-138`; `src/app/page.tsx:596-631`, `692-705` |
| **M-02** host autoritativo | Fuera de alcance | Sí, alta | `page.tsx:291-314`, `613-624` |
| **A-02** abuso de `bot-voice` | **Parcial.** `voiceId` resuelto; rate limit evadible y texto arbitrario sigue posible (N-03, N-04) | Sí, alta | `src/app/api/bot-voice/route.ts:81-89`, `157-164`, `242-248`; `src/lib/botVoiceGuards.ts:74-79` |
| **M-03** fuga de información | **Parcial, casi solo cosmético** (N-10) | Sí, media | Solo el listado omite `state_json` (`route.ts:133-138`). `?code=` (`route.ts:144-157`), PostgREST (`schema.sql:75-77`) y `state_sync` (`multiplayer.ts:425-428`) lo siguen entregando |
| **V-01** pago al firmante | **Resuelto** en la ruta on-chain; deja un botón muerto en demo (N-08) | Sí, media (en multijugador el beneficiado era el host; podría ser alta) | `src/lib/payout.ts:15-54`; `src/components/modals/VictoryModal.tsx:136-150`. Ojo: la mitigación sugerida por la auditoría ("ofrecer `cancel`") **no es posible** en solo, porque la partida nace `Active` (`lib.rs:44`) y `cancel_match` exige `status == 0`. El reembolso implementado es lo correcto |
| **A-03** DoS de CPU | **No resuelto** (N-09). La auditoría lo marcó "no reproducido"; **ahora está reproducido** | Sí, media (o más) | `botVoiceGuards.ts:99-109` solo limita jugadores y hexágonos; el DFS recorre `edges` (`src/game/expansion.ts:795-868`) |
| **C-01** banca global | Fuera de alcance | Sí, media | `contratos/programs/catan_game/src/lib.rs:427` (`seeds = [b"partida"]`), `:602` |
| **C-02** reglas fuera de cadena | Fuera de alcance | Sí, media | `catan_game/src/lib.rs:229`, `:720` (la víctima firma). No hay freeze authority en el archivo |
| **H-01** cabeceras | **Resuelto** según S5. La CSP no restringe scripts (decisión explícita) | Sí; media o baja | `next.config.mjs:2-18` |
| **D-01** dependencias | Sin cambios. **No volví a correr `npm audit`** | Sin reevaluar | — |
| **K-03** `TradeOffer` | Fuera de alcance | Sí, baja | `lib.rs:99-171`; no existe `cancel_trade` |
| **K-04** cuentas sin cerrar | Fuera de alcance | Sí, baja | `lib.rs:259-361`: ningún `close =` |
| **X-01** clave visible | **Resuelto según lectura**; no probado en terminal | Sí; baja o media. La descripción está incompleta: en modo cooked el dato llega como línea completa, así que el primer Enter tampoco resolvía | `contratos/scripts/importar-phantom.mjs:23-44`, `:74` |
| **A-04** errores expuestos | **Resuelto** | Sí, baja | `route.ts:124-131` |
| ✅ sin secretos en el historial | **No reverificado** | — | No leí ningún archivo `.env*` |

---

## 2. Cumplimiento de las specs

| Spec | Resultado | Detalle |
|---|---|---|
| **S1** | **Cumple** | RLS en las 3 tablas, políticas idempotentes, solo `select`; admin exige service role. Las políticas también cubren `authenticated` (T1 lo declara). |
| **S2** | **Cumple la letra, no cierra el riesgo** | 20/60 s, `429` + `Retry-After`, nombres a 24 caracteres, tope de 280, `voiceId` ignorado y límites 4/19 hacen lo escrito. La spec confía en `x-forwarded-for`, solo protege nombres y solo cuenta hexágonos (N-03, N-04, N-09). |
| **S3** | **No cumple** | Cumplen: ignorar ganador, pozo y participantes del cliente; `no_onchain_match`; owner, datos, `status` y host; `solo_match`; valores desde la cuenta. **Falla** "A `match_pda` already used by another finished room is rejected with 409 (no double counting)". `winnerWallet` sigue siendo obligatorio y queda como `actor_wallet` del evento (falsificable). |
| **S4** | **Cumple en el resolvedor, no en toda la UI** | `payout.ts` cumple y es más estricto (bloquea si firma otra wallet). "Disabled with the reason when blocked" no se cumple en el botón sin escrow (N-08). |
| **S5** | **Mayormente cumple** | Cabeceras, 500 genérico, 413, listado sin `state_json` y script: OK. El README ya no dice "trustless settlement", pero sobreafirma el ranking y contradice su propia guía (N-07). |

### Puntos que pediste mirar con lupa

| Pregunta | Respuesta |
|---|---|
| ¿Escrows propios PvP inflan el ranking? | **Sí, por diseño** (N-12). |
| ¿Dos `finish` simultáneos? | **Sí, se duplica** (N-02). |
| ¿Salas con `hostWallet` ajeno? | No permiten inventar resultados: `host` debe coincidir con la cuenta, y el chequeo usa datos on-chain. Pero cualquiera puede crear una sala con el host y PDA de otro y registrarlo antes; el host legítimo recibe 409. Se registra una vez el resultado real. La comparación de host no es un control de autorización, porque quien crea la sala elige el valor. |
| ¿Variantes de texto del mismo PDA? | No encontré: se hace `trim` y una pubkey base58 válida de 32 bytes tiene una sola escritura. |
| ¿Si el RPC falla? | Falla cerrado (no rankea ni cierra la sala), pero responde 409 y el cliente lo traga (N-06). |
| ¿`x-forwarded-for` falsificable / varias instancias? | Sí en ambos (N-04). Lo de varias instancias está documentado en el código. |
| ¿La sanitización cubre todo lo que llega al TTS? | **No** (N-03). |
| ¿RLS rompe Realtime Postgres Changes? | Por lectura, no: `anon` conserva `select`, el cliente no escribe con la anon key y Broadcast no depende de las tablas. **No probado contra Supabase real.** |
| ¿`anon` sigue leyendo `state_json`? | **Sí** (N-10). |
| ¿El decoder coincide con el contrato? | **Sí.** Decodifiqué un buffer de 285 bytes armado a mano según el layout de Rust, sin usar el coder de Anchor para codificar. No probado contra una cuenta real de Devnet. |

---

## 3. Problemas encontrados, por severidad

"Reproducido" significa que lo ejecuté contra el código de la rama con las pruebas aisladas.

### 🟠 N-01 — Replay ilimitado del ranking mediante `sync` (bloqueante) · reproducido

- **Dónde:** `route.ts:505-511` (dedupe) y `route.ts:416-424` (`sync` escribe `status` y `match_pda` sin guardas).
- **Causa:** la deduplicación se deriva de dos campos mutables por cualquiera.
- **Escenario A:** `finish` → `sync {status:"active"}` → `finish`. En 10 vueltas: **10 victorias y 20.000.000 lamports** con un solo escrow de 1.000.000 por jugador.
- **Escenario B:** `finish` → `sync {matchPda:null}` → sala nueva con el mismo PDA → `finish`. **5 de 5** contadas.
- **Alcance:** sirve con cualquier escrow terminado, y las cuentas on-chain son públicas. Son dos o tres requests HTTP sin autenticación, sin firma y sin costo.

### 🟠 N-02 — Carrera entre `finish` concurrentes (bloqueante) · reproducido

- **Dónde:** `route.ts:455` (estado leído antes), `491` (RPC en medio), `505-524` (comprobar y luego escribir).
- **Escenario:** 10 `PATCH finish` simultáneos sobre **la misma sala**, o sobre **10 salas con el mismo PDA**: 10 respuestas `200` y 10 victorias.
- **Nota:** con el almacén en memoria y un RPC simulado con temporizadores independientes salió `200` + nueve `409`. Para reproducirlo sincronicé las respuestas con una barrera, que imita el solapamiento de E/S. Con Supabase real, cada paso es una llamada de red, lo que ensancha la ventana (no probado en vivo).
- **Relacionado, ya existía:** `recordMatchResult` lee, suma y hace upsert sin atomicidad (`supabase.ts:807-842`), así que dos partidas distintas de una misma wallet pueden perder un incremento.

**Arreglo para N-01, N-02 y N-05:**

1. Tabla `ranked_matches(match_pda text primary key, room_code text, recorded_at timestamptz)`, con RLS y sin políticas de escritura. Se inserta **solo después de verificar on-chain**; si hay conflicto de clave, `409`. En memoria, comprobar y agregar sin ningún `await` entre medio.
2. Idealmente, una función SQL (RPC) que inserte el PDA y sume el leaderboard en la misma transacción. También corrige los incrementos perdidos y N-06 (punto sobre el orden de escritura).
3. `match_pda` solo al crear la sala: quitarlo de `join` y `sync` (el cliente actual no lo envía en ninguno).
4. `sync` no debe fijar `finished` ni cambiar salas `finished` o `cancelled`. Al hacerlo, probar el re-demo con `KATAN1`: reutiliza el código aunque la sala ya esté cerrada (`MatchLobby.tsx:364-383`).

El punto 1 es el que cierra el replay. Los puntos 3 y 4 solos no bastan contra la carrera.

### 🟠 N-03 — Texto arbitrario sigue llegando a ElevenLabs (bloqueante) · reproducido

- **Dónde:** `bot-voice/route.ts:157-164` sanitiza solo `name`. `src/game/bot.ts:1501`, `1504`, `1530`, `1535` y `1604` interpolan `totalVictoryPoints`, `victoryPoints`, `turnNumber` y `victoryTarget`, que vienen del cliente sin validar tipo.
- **Escenario:** `eventType:"victory"` con `totalVictoryPoints: "<texto largo>"` genera `"Jugador aseguró la victoria con <texto del atacante>…"`, 280 caracteres. Lo mismo en `eventType:"turn"` con `turnNumber` o `victoryTarget`.
- **Impacto:** anula la parte reputacional de A-02. TypeScript no protege en runtime.
- **Arreglo:** forzar enteros acotados (`Number.isInteger`, rango razonable) en esos campos, o responder `400`. Mejor aún, validar `gameState` con un esquema. Añadir un test con cadenas en campos numéricos.
- **Residual menor:** aun con eso, cada nombre admite 24 caracteres de texto libre.

### 🟡 N-04 — Rate limit evadible y Map sin tope · reproducido (evasión)

- **Dónde:** `botVoiceGuards.ts:74-79` y `33-67`.
- **Escenario:** 100 requests rotando `x-forwarded-for`: **cero `429`**. Next usa `req.headers['x-forwarded-for'] ??= …` (`node_modules/next/dist/server/base-server.js`), así que en `next start` expuesto directamente conserva el valor del cliente.
- **Depende del despliegue:** si la plataforma sobrescribe la cabecera (Vercel dice hacerlo; **no lo verifiqué**), la rotación no funciona allí y queda solo el límite por instancia.
- **Además, por lectura:** `prune` solo borra ventanas vencidas. Con claves falsas dentro de 60 s, el Map supera 5.000 sin tope, cada request posterior lo recorre completo, y el largo de la clave no está acotado.
- **Arreglo:** usar la IP de una cabecera que ponga la plataforma de confianza; añadir un **tope global** por instancia (protege los créditos aunque la IP sea falsa); LRU con tamaño máximo y clave truncada; límite de gasto en ElevenLabs.

### 🟡 N-05 — Un tercero puede bloquear o suprimir un resultado legítimo · reproducido

- **Envenenar:** sala señuelo con el PDA de la víctima + `sync {status:"finished"}` (sin ninguna verificación). El `finish` legítimo responde `409 already recorded` y el ranking queda vacío.
- **Suprimir:** `sync {matchPda:null}` sobre la sala de la víctima. Su `finish` responde `200` con `no_onchain_match` y ya no se puede reintentar.
- **Arreglo:** el de N-01/N-02.

### 🟡 N-06 — El resultado puede perderse sin aviso · 409 reproducido; UI por lectura

- **Dónde:** `route.ts:491-497`; `multiplayer.ts:328`, `342-344`; `VictoryModal.tsx:152-158` y `482-505`.
- **Escenario:** `finish_match` paga el pozo; el servidor recibe 429 del RPC público, o su nodo aún ve `status == 1`. Responde 409, `finishRoomMatch` devuelve `null`, no hay mensaje y el botón de guardado no aparece porque `canSettleOnChain` sigue en `true`. Tampoco se puede repetir `finish_match`.
- **Relacionado:** la sala se marca `finished` **antes** de escribir el ranking (`route.ts:524` vs `546`). Si esa escritura falla, el reintento recibe `already 'finished'`.
- **Arreglo:** `503` para `rpc_error` (y revisar el mensaje de `program_not_configured`); reintento con espera para `rpc_error` y `not_finished`; botón "Reintentar registro" con error visible; escritura atómica.

### 🟡 N-07 — La documentación y los textos de demo quedaron falsos (regresión) · por lectura

- `README.md:109`: la opción A (**1vBot**) pide verificar el "updated Lobby Leaderboard". En la rama, solo vs bot **nunca** rankea. Un juez que siga la guía verá el ranking vacío.
- `MatchLobby.tsx:892`: "Completa una partida y liquida/guarda el resultado para estrenar el ranking".
- `docs/architecture-and-playbook.md:193` promete actualizar el leaderboard; `:196` y `:199` siguen diciendo **"Trustless"**, incluso en el guion de la demo.
- `README.md:84`: "The ranking is verified" es falso mientras existan N-01 y N-02, y aun corregidos no resiste Sybil (N-12).
- **Arreglo:** actualizar esos textos y mover la demo del ranking a la opción B **con escrow** (el modo demo local tampoco rankea).

### 🟡 N-08 — Botón muerto en partidas sin escrow (regresión) · por lectura

- **Dónde:** `VictoryModal.tsx:94` retorna en silencio si `payout.kind === "blocked"`. El botón (`:489-504`) sigue habilitado y el motivo solo se muestra dentro del bloque on-chain (`:455-479`).
- **Escenarios:** en demo multijugador gana un invitado sin wallet asignada, o gana un host que conectó la wallet después de crear la partida. Cada clic no hace nada y la sala no se cierra. En `main` se usaba la wallet firmante y la sala se cerraba.
- **Arreglo:** el cierre de una sala sin escrow no necesita destinatario de pago. Separar ambas cosas, o como mínimo deshabilitar el botón y mostrar `payout.reason`.
- **Menor:** cuando gana el bot en solo, el evento guarda la wallet del humano como `claimedWinnerWallet`.

### 🟡 N-09 — A-03 (DoS de CPU) sigue abierto · reproducido

- **Dónde:** `botVoiceGuards.ts:99-109`.
- **Escenario:** por la ruta real, con 7 hexágonos: 43 aristas → 84 ms; 44 → 248 ms; 45 → 775 ms (cerca de 3× por arista densa añadida). Llamando al DFS directamente, un grafo de 17 aristas tardó 2,5 s. Con pocas más, la función queda ocupada hasta el timeout. Combinado con N-04 se puede repetir sin límite.
- **Importante:** limitar solo a 72 aristas **no basta**, porque un grafo denso de pocas aristas ya explota.
- **Arreglo:** reconstruir la topología en el servidor desde `mode` y aceptar del cliente solo dueños y edificios por id; o validar que cada arista exista en el tablero canónico. Limitar también el tamaño del body.

### 🟡 N-10 — El estado oculto sigue público · por lectura

- **Dónde:** `schema.sql:75-81` da `select` sobre todas las columnas de `rooms` y sobre `match_events.payload_json`.
- **Escenario:** `GET /rest/v1/rooms?select=code,state_json` con la anon key del bundle. La propia auditoría lo advirtió en S-01. Quitarlo del listado HTTP no cambia esto, y `?code=` también lo entrega.
- **Arreglo:** mover el estado a una tabla sin acceso `anon`, o restringir `select` por columna. Antes, revisar `multiplayer.ts:481-484`, que usa `state_json` recibido por Postgres Changes (Broadcast y `?code=` quedan como caminos). El filtrado por destinatario es el arreglo completo y sigue fuera de alcance. Hay que declararlo como **no mitigado**.

### 🟡 N-11 — Omisión de la auditoría: el asiento del invitado se puede reasignar en cualquier momento · por lectura, ya existía

- **Dónde:** `multiplayer.ts:118-130` acepta `player_joined` de cualquiera en el canal; `page.tsx:596-611` y `625-630` **sobrescriben** la wallet del invitado aunque ya tenga una.
- **Escenario:** con la anon key y el código, un tercero emite `player_joined` a mitad de partida. Las jugadas del invitado real se rechazan. Si "gana" ese asiento, la UI intenta pagar a una wallet que no está en el escrow, el programa rechaza y la UI no ofrece otra; el pozo queda pendiente hasta que el host arme la transacción a mano.
- **Arreglo (solo web):** en el host, asignar una sola vez y, si hay escrow, aceptar únicamente wallets presentes en `players[]` on-chain. Agregarlo a M-01.

### 🔵 N-12 — Ranking sin resistencia a Sybil · por lectura del contrato

- Dos wallets propias, `max_players = 2`, `stake_lamports = 1` (`lib.rs:23` solo exige `> 0`) y un `finish_match` propio dan una victoria "verificada" sin jugar. El stake vuelve al atacante, así que `total_sol_won_lamports` también se infla reciclando el mismo capital. Cada vez cuesta fees más el rent de la cuenta, que no se recupera (cerca de 0,003 SOL de Devnet).
- También se registra tal cual el resultado que un host deshonesto imponga (K-01).
- **Arreglo:** no es corregible del todo en la capa web. Declararlo en el README: el ranking refleja liquidaciones on-chain, no partidas jugadas. Un stake mínimo en el servidor solo mitiga `wins` de forma marginal.

### 🔵 Menores

| ID | Problema | Arreglo |
|---|---|---|
| N-13 | `listRooms("finished")` trae **todas** las salas con `state_json` en cada `finish` (`route.ts:505`, `supabase.ts:569-578`). Plausible, no probado: con el tope por defecto de filas de PostgREST (1.000), un PDA antiguo saldría de la ventana y el replay volvería aun sin usar `sync`. | La tabla de N-01 lo elimina; si no, filtrar por `match_pda`. |
| N-14 | Si hay URL de Supabase pero falta la service role key, el servidor pasa a memoria **sin ningún aviso**. En varias instancias serverless, las salas se "pierden" entre requests y Postgres Changes no dispara. | `console.warn` una vez, o fallar en producción. |
| N-15 | El límite de 256 KB solo cubre `stateJson`. Un `payload` de 2 MB en `sync` recibió `200` (reproducido) y va a `match_events`; tampoco hay tope para `action`, `eventType` o `actorWallet`. | Limitar el body completo y las cadenas. |
| N-16 | Cada acción del bot fuera del setup pide voz (`page.tsx:563-578`, cada ~640 ms). En juego rápido, 20/min podría alcanzarse; se degrada a Web Speech (cambia la voz en plena demo). No lo medí. | Probar una partida real; pedir voz solo en eventos destacados. |
| N-17 | `importar-phantom.mjs:28` hace `stdin.resume()` y nunca `pause()`: el script podría no terminar tras el éxito (ya existía; por lectura). Con entrada por pipe, la línea llega en un solo bloque y no resuelve. | `process.stdin.pause()` al resolver. |

### Nota antes de publicar

La rama incluye `docs/AUDITORIA_SEGURIDAD.md`, con ataques concretos (incluido un `curl` para borrar el ranking), y este informe agrega más si se commitea. Si el repo es público y hay una app desplegada, aplicar primero `supabase/schema.sql` en el proyecto real y decidir si estos documentos deben publicarse antes de cerrar los bloqueantes.

---

## 4. Regresiones y calidad de los tests

### Flujos de la demo

| Flujo | Resultado |
|---|---|
| **1vBot on-chain** | La liquidación se mantiene y, si gana el bot, el reembolso es correcto según el contrato. **El ranking ya no se actualiza** (intencional por S3, pero rompe la guía del README, N-07). |
| **Demo local** | Cierra la sala y no rankea. **Botón muerto** en los casos bloqueados (N-08). |
| **Multijugador, 2 pestañas** | Por lectura no se rompe: ningún cliente usa `state_json` del listado; Broadcast y `?code=` no cambiaron. Sin service key sirve en un solo proceso (`next dev`), no en varias instancias (N-14). No lo probé en navegador. |
| **Multijugador on-chain** | Es la única forma de rankear; expuesta a N-06. |
| **`voiceId`** | `page.tsx` no lo envía; sin efecto en la app. |
| **Límite de 256 KB** | Sin riesgo en partidas normales. En autojuego de bots, el estado final fue de ~45 KB (quick, 170 jugadas) y ~90 KB (classic, ~300-320). Extrapolando, el tope llegaría pasadas las 1.000 jugadas. Cambiar la semilla no cambió los resultados, así que son solo 3 configuraciones distintas, y los bots comercian poco. |

### Tests: qué no protegen

1. **`loadMatchEscrow` no tiene ningún test real.** `api-and-realtime.test.ts:11-15` lo reemplaza entero, y `matchVerification.test.ts` solo prueba el decoder y `checkFinishedEscrow`. El control de owner (requisito de S3), `rpc_error`, `not_found`, `invalid_address` y `program_not_configured` podrían romperse sin que falle nada. Conviene simular `Connection.getAccountInfo` en vez del módulo.
2. **El test grande de ranking pasa por razones equivocadas** (`api-and-realtime.test.ts:682-888`): ganador, participantes y `potLamports` del body coinciden exactamente con los escrows simulados en las 4 partidas, así que pasaría igual si el servidor volviera a confiar en el cliente. El test dedicado (`ignores the client winner and pot…`) sí cubre ganador y pozo. Hacer que los valores del cliente difieran.
3. **La deduplicación solo se prueba en secuencia y sin `sync`**: faltan los casos de N-01, N-02 y N-05.
4. **`429`:** usa una IP fija; no cubre la rotación.
5. **Sanitización:** solo prueba `name`.
6. **A-04:** fuerza un rechazo de `loadMatchEscrow` que la función real no produce (captura sus errores). Sirve para `handleRouteError`, no para el RPC.
7. **`VictoryModal`:** sin tests; por eso no se ven N-06 ni N-08.
8. **SQL:** nunca se ejecutó. El test de `supabaseAdmin` solo comprueba si el cliente es nulo o no.

El mock en sí es estricto en un punto (PDA desconocido → `not_found`). El cambio del test de `voiceId` y el de `GAME04` responden a las specs.

---

## 5. Antes del PR

**Bloqueantes**

1. N-01 y N-02 (con N-05): ledger inmutable y atómico de PDAs; `match_pda` y estados cerrados protegidos; tests de replay, envenenamiento y carrera.
2. N-03: validar los campos numéricos que llegan al TTS.
3. N-07 y N-08: guía del README, textos de ranking/"trustless" y botón muerto.

**Muy recomendables en la misma rama:** N-06, N-04 (al menos un tope global) y N-09 (o declararlo abierto en vez de "parcial").

**Se pueden dejar como follow-up si quedan declarados:** N-10, N-11, N-12 y los menores.

**Validación externa pendiente:** SQL y Realtime en un Supabase real; `loadMatchEscrow` contra una partida terminada en Devnet; comportamiento de `x-forwarded-for` en el hosting; recorrido manual de las opciones A y B; entrada oculta en una terminal interactiva (con una clave **descartable**); `npm audit` y secretos en el historial. Confirmar también que el entorno de la demo tenga `SUPABASE_SERVICE_ROLE_KEY` y un `NEXT_PUBLIC_PROGRAM_ID` correcto. No revisé archivos de entorno.

---

## Anexo: pruebas de reproducción

Están fuera del repo, en el scratchpad temporal de la sesión (un reinicio o limpieza puede borrarlas):

- `C:\Users\FORM0\AppData\Local\Temp\claude\5cfafdb901a50e8e\aa5708cd-782a-4a6e-b582-2af4a3032afd\scratchpad\audit.probe.test.ts` — replay, envenenamiento, RPC, payload, TTS, rate limit y DFS.
- `C:\Users\FORM0\AppData\Local\Temp\claude\5cfafdb901a50e8e\aa5708cd-782a-4a6e-b582-2af4a3032afd\scratchpad\audit2.probe.test.ts` — carrera, tamaño del estado, DoS por la ruta y decoder.
- `C:\Users\FORM0\AppData\Local\Temp\claude\5cfafdb901a50e8e\aa5708cd-782a-4a6e-b582-2af4a3032afd\scratchpad\vitest.probe.config.mjs`

En `audit.probe.test.ts`, los casos P3a/P3b son la versión sin barrera (no reproduce la carrera); la válida está en `audit2.probe.test.ts`.

---

## Resumen

La rama **no está lista para PR**, aunque `npm test` (138/138), `typecheck` y `build` pasan.
Bien resueltos: S-01 en el repo (sin probar en Supabase), A-04, H-01, V-01 en la ruta on-chain y X-01 (por lectura).
El ranking "verificado" no lo es todavía: con `sync` o `finish` concurrentes, un solo escrow suma victorias sin límite (reproducido).
`bot-voice` sigue leyendo texto arbitrario por campos numéricos; el rate limit se evade con `x-forwarded-for` si el hosting no lo sobrescribe, y el DoS A-03 sigue abierto.
M-03 queda prácticamente sin mitigar, porque `anon` y `?code=` siguen entregando `state_json`.
En la demo, el README promete ranking en 1vBot y un botón puede quedar sin respuesta.
Mínimo para el PR: ledger atómico de PDAs con `sync` protegido, validación de números para el TTS y corrección de la documentación y del botón.
