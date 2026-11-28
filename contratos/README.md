# Contratos — Katan on-chain (Solana Devnet)

Workspace de Anchor con los **dos programas desplegados en Devnet**. El resto del
proyecto (UI Next.js 3D) está en la raíz `Katan/`.

## Los dos contratos

| Programa | Program ID (Devnet) | Qué hace |
| --- | --- | --- |
| **katan** | `8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF` | Escrow de partidas: apuesta SOL, trueques sellados, pago automático al ganador |
| **catan_game** | `7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK` | Recursos como **SPL tokens reales en la wallet Phantom** de cada jugador: banca con 19 cartas por recurso, reparto del dado, construcción, comercio 4:1 y robo |

Ambos ya están desplegados y con partida activa en Devnet — **no necesitan
volver a desplegar** para probar la UI. Solo para desarrollo del contrato.

> Nota: `Katan/programs/katan` (raíz) es el borrador original para
> beta.solpg.io del equipo. **La versión real desplegada es
> `contratos/programs/katan`** (parchada para Anchor 1.2.2) — editar esa.

## Estructura

```
contratos/
├── programs/katan/         # escrow de partidas (lib.rs)
├── programs/catan_game/    # recursos SPL (lib.rs)
├── tests/catan_game.ts     # tests E2E (6: flujo completo del juego)
├── scripts/
│   ├── iniciar-partida.ts  # acuña las 19 cartas por recurso en devnet
│   ├── repartir.ts         # host: reparte cartas a un jugador (dado)
│   └── importar-phantom.mjs# importa tu clave Phantom al CLI (oculta)
├── web-demo/               # web standalone de conexión Phantom (pre-integración)
└── docs/                   # borradores originales del equipo
```

## catan_game: 6 instrucciones

| Instrucción | Quién firma | Qué hace |
|---|---|---|
| `iniciarPartida` | host | Crea partida, 5 mints, bóvedas y acuña 19 c/u |
| `registrarJugador` | jugador (Phantom) | Crea tus 5 cuentas de recursos en tu wallet |
| `repartir(cantidad)` | autoridad | Banca → jugador (producción del dado) |
| `construir(edificio)` | jugador (Phantom) | Paga: camino 1m+1a · aldea 1m+1a+1l+1t · ciudad 2t+3p · carta 1l+1t+1p |
| `comerciarBanco(entrega, recibe)` | jugador (Phantom) | 4:1 con la banca |
| `robar(recurso)` | autoridad + víctima | Ladrón: 1 carta de víctima → ladrón |

Direcciones deterministas (la UI no guarda nada): PDAs `[partida]`,
`[mint, recurso]`, `[boveda, recurso]` + ATA estándar por jugador.
Eventos para el tablero en vivo: `PartidaIniciada`, `JugadorRegistrado`,
`RecursosRepartidos`, `Construido`, `ComercioConBanca`, `Robo`.

## Setup local (una vez por máquina)

```bash
# 1) Toolchain: Rust + Solana CLI + Anchor 1.2.2
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
curl -sSfL https://release.anza.xyz/stable/install | sh
cargo install avm --git https://github.com/coral-xyz/anchor avm
avm install 1.2.2 --from-source && avm use 1.2.2

# 2) Deps TS de este workspace
cd contratos && pnpm install
```

## Flujo diario

```bash
# compilar los contratos (verifica IDs en target/deploy)
anchor build

# tests E2E en localnet (validator + deploy + 6 tests)
solana-test-validator --reset --quiet &   # en otra terminal
solana airdrop 100 --url localhost
anchor test --skip-local-validator

# correr la UI (desde la raíz Katan/): ver README principal
```

## Devnet (ya desplegado)

- Programas: katan `8xVm…UKzF`, catan_game `7auM…zSnK`
- Partida de recursos activa: `EeFhdLSyn7pVQQ9Cz8uWWjjJ86viJmvLhy6G7C4GMW6T`
- Wallet HOST (autoridad que firma el reparto del dado):
  `2JEYJpbAe1yjekiJAC7yRv1FikMhQxYkDf58Gv1WNZWU` (seed solo para el host:
  pregúntale a Sebastián — es devnet, sin valor real)
- Mints de recursos (agregar en Phantom con "Add manually" para ver las cartas):
  - madera  `HDTsHwbMuCZ2ctYv4ihdQWxd6BkXS1VCEfsfqbSud81g`
  - arcilla `EFAY1eRWMHVPFhc4MdKAX398rv6DA9MctvKnBUzZnAdW`
  - lana    `ErYuNfwmjqNU5MBd3dVm53s2zKzWfctBe15HKc6asUDS`
  - trigo   `AHqdyhr7cK6nBuCH6kuSdxX7BxRzhVvgcwCJaxZSiBUv`
  - piedra  `7ZEWNv4F9wbTzA1RD1YPhyv2jvHsZzkU4BFERDSFLB8t`

```bash
# host: repartir cartas de prueba a un jugador desde la terminal
pnpm exec ts-node -P ./tsconfig.json scripts/repartir.ts <WALLET_JUGADOR> madera:3 trigo:2
```

## Cómo juega la UI con los contratos

- **Lobby → "Crear Partida en Solana"**: llama a `katan.createMatch` (escrow de SOL).
- **Al iniciar partida**: la UI registra al jugador con `catan_game.registrarJugador`
  (crea las 5 cuentas de recursos en su wallet Phantom — se ven como tokens).
- **Tirar dados**: quien creó la partida con la wallet HOST firma `repartir` y la
  banca transfiere tokens reales a las wallets de los jugadores.
- **Construir**: el jugador firma `construir` y sus tokens vuelven a la banca.
- Panel **"⛓ Cartas en tu wallet"** en la parte baja del tablero muestra los
  tokens reales (con botón ↻). Integración: `Katan/src/lib/catan.ts`.
- Robo, descartes del 7 y trueques entre jugadores quedan off-chain por ahora
  (el trueque entre jugadores sí queda sellado on-chain vía `katan.createTrade`).

## Decisiones de diseño (por qué quedó así)

- **Cartas como ATAs del jugador** (no bóvedas por jugador): las cartas se ven en
  Phantom, los jugadores ya "poseen" sus recursos, y pagar = firma del dueño.
- **Total fijo de 19**: al construir, las cartas vuelven a la bóveda y la banca las
  puede re-repartir. Nunca se acuña más (no hay inflación de cartas).
- **Una partida por deployment** (PDA `partida` única): simplifica toda la UI. Para
  varias partidas simultáneas: cambiar seeds a `[partida, autoridad]` y re-desplegar.
- **Todo determinista**: mints y bóvedas son PDAs por nombre de recurso.

## Gotchas técnicos (leer antes de tocar Rust)

1. Anchor 1.2.2: `CpiContext::new` recibe `Pubkey` (`.key()`), no `to_account_info()`;
   `INIT_SPACE` ya no se genera (hardcodear space); seeds con literales byte de distinto
   largo llevan `.as_ref()`; `[profile.release] overflow-checks = true` obligatorio;
   feature `idl-build` requerido; contexts con ~15 cuentas necesitan `Box<Account>`
   (frame BPF de 4096 bytes).
2. `avm install` con binario precompilado falla en redes que bloquean api.github.com →
   usar `--from-source`.
3. pnpm: overrides de paquetes van en `pnpm-workspace.yaml` (`uuid: 11.0.5` — uuid@14
   es ESM-only y rompe web3.js en CJS).
4. Vitest de la UI necesita Node ≥22 (en Mac: `/opt/homebrew/opt/node/bin/node`).
5. Recuperar las rentas post-hackathon: `solana program close <PROGRAM_ID>`
   (~2.5 SOL catan_game + ~1.3 SOL katan).
