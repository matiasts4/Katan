"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { BarChart3, ExternalLink, Eye, RotateCcw, ShieldCheck, Trophy } from "lucide-react";
import { AvatarPortrait } from "@/components/avatar/AvatarPortrait";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { boardHashToHex, computeBoardHash } from "@/game/hash";
import { GameState } from "@/game/types";
import { CharacterProfile, PRESET_CHARACTERS } from "@/lib/avatars";
import { computeDiceHistogram, computePlayerStandings } from "@/lib/matchStats";
import { finishRoomMatch } from "@/lib/multiplayer";
import { resolvePayoutRecipient } from "@/lib/payout";
import {
  finishMatchOnChain,
  isProgramConfigured,
  lamportsToSol,
  translateKatanSolanaError,
} from "@/lib/solana";

interface VictoryModalProps {
  state: GameState;
  playerAvatars?: Record<string, CharacterProfile>;
  matchPda?: string;
  roomCode?: string;
  stakeLamports?: number;
  onAdmireIsland?: () => void;
  onPlayAgain?: () => void;
  onRestart: () => void;
}

export function VictoryModal({
  state,
  playerAvatars,
  matchPda,
  roomCode,
  stakeLamports,
  onAdmireIsland,
  onPlayAgain,
  onRestart,
}: VictoryModalProps) {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [boardHashHex, setBoardHashHex] = useState<string>("");
  const [boardHashBytes, setBoardHashBytes] = useState<Uint8Array | null>(null);
  const [settling, setSettling] = useState(false);
  const [explorerUrl, setExplorerUrl] = useState<string | null>(null);
  const [leaderboardSaved, setLeaderboardSaved] = useState(false);
  const [rankingSkipped, setRankingSkipped] = useState(false);
  const [savingLeaderboard, setSavingLeaderboard] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [settleSignature, setSettleSignature] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const winner = state.players.find((p) => p.id === state.winnerId);
  const standings = useMemo(() => computePlayerStandings(state), [state]);
  const diceStats = useMemo(
    () => computeDiceHistogram(state.moveLog),
    [state.moveLog]
  );

  useEffect(() => {
    computeBoardHash(state).then((bytes) => {
      setBoardHashBytes(bytes);
      setBoardHashHex(boardHashToHex(bytes));
    });
  }, [state]);

  if (!winner) return null;

  const payout = resolvePayoutRecipient(
    state,
    wallet.publicKey?.toBase58() ?? null
  );

  const canSettleOnChain =
    Boolean(matchPda) &&
    isProgramConfigured() &&
    Boolean(wallet.publicKey) &&
    boardHashBytes !== null;

  async function persistMatchLeaderboard(txSignature?: string | null) {
    if (!winner) return null;
    // The server re-reads the result from the on-chain escrow; this wallet is
    // only the claim kept in the event log, so closing a room never depends on
    // having a valid payout recipient.
    const winnerPubkey =
      payout.kind !== "blocked"
        ? payout.wallet
        : wallet.publicKey?.toBase58() || state.players[0]?.walletAddress || "";
    if (!winnerPubkey) return null;
    const hostWallet =
      state.players[0]?.walletAddress ||
      wallet.publicKey?.toBase58() ||
      winnerPubkey;
    const participantWallets = Array.from(
      new Set([
        ...state.players
          .map((p) => p.walletAddress?.trim() || "")
          .filter((w) => w.length > 0),
        winnerPubkey,
      ])
    );

    setSavingLeaderboard(true);
    try {
      const saved = await finishRoomMatch({
        roomCode,
        mode: state.mode,
        maxPlayers: state.players.length,
        hostWallet,
        winnerWallet: winnerPubkey,
        participantWallets,
        potLamports: stakeLamports ?? 0,
        matchPda: matchPda ?? null,
        txSignature: txSignature ?? null,
        finalBoardHash: boardHashHex || null,
        stateJson: state,
      });
      if (saved) {
        setLeaderboardSaved(true);
        setSaveFailed(false);
        setRankingSkipped(Boolean(saved.leaderboardSkipped));
      } else {
        setSaveFailed(true);
      }
      return saved;
    } finally {
      setSavingLeaderboard(false);
    }
  }

  async function handleFinishOnChain() {
    if (!matchPda || !boardHashBytes || !wallet.publicKey) return;
    if (payout.kind === "blocked") {
      setErrorMsg(payout.reason);
      return;
    }
    setErrorMsg(null);
    setSettling(true);
    try {
      const res = await finishMatchOnChain({
        connection,
        wallet,
        matchPda,
        winnerPubkey: payout.wallet,
        finalBoardHash: boardHashBytes,
      });
      setExplorerUrl(res.explorerUrl);
      setSettleSignature(res.signature);
      await persistMatchLeaderboard(res.signature);
    } catch (err) {
      setErrorMsg(translateKatanSolanaError(err));
    } finally {
      setSettling(false);
    }
  }

  const maxChartVal = Math.max(
    4,
    ...diceStats.bins.map((b) => Math.max(b.count, b.expected))
  );
  const chartW = 420;
  const chartH = 148;
  const padL = 24;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const colW = innerW / diceStats.bins.length;

  const expectedPoints = diceStats.bins
    .map((b, i) => {
      const x = padL + i * colW + colW / 2;
      const y = padT + innerH - (b.expected / maxChartVal) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <Dialog open onOpenChange={(open) => !open && (onAdmireIsland ? onAdmireIsland() : onRestart())}>
      <DialogContent className="max-w-xl overflow-hidden border-2 border-[#DDA842] bg-[#FAF2E1]">
        {/* Decorative celebratory confetti accents */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-around overflow-hidden opacity-75">
          {["#C82828", "#DDA842", "#1E56B0", "#236B42", "#F59E0B"].map(
            (color, idx) => (
              <span
                key={idx}
                style={{
                  backgroundColor: color,
                  animationDelay: `${idx * 0.25}s`,
                }}
                className="animate-confetti-fall inline-block h-2.5 w-1.5 rounded-sm"
              />
            )
          )}
        </div>

        <DialogHeader className="items-center text-center">
          <div className="relative mb-1">
            <AvatarPortrait
              appearance={
                (playerAvatars?.[winner.id] ?? PRESET_CHARACTERS[0]).appearance
              }
              size="lg"
              ringColor={winner.color}
              active
              title={winner.name}
            />
            <div className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#FFF8E6] bg-gradient-to-b from-[#FFF3CA] to-[#DFA034] text-[#5B3103] shadow-md">
              <Trophy className="h-3.5 w-3.5" />
            </div>
          </div>
          <DialogTitle className="font-display text-2xl font-extrabold text-[#23150D]">
            La isla es tuya · {winner.name}
          </DialogTitle>
          <DialogDescription className="text-xs font-medium text-[#5D432E]">
            Alcanzó {winner.totalVictoryPoints} de {state.victoryTarget} Puntos
            de Victoria en el turno {state.turnNumber}.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="standings" className="w-full">
          <TabsList>
            <TabsTrigger value="standings">Posiciones</TabsTrigger>
            <TabsTrigger value="dice">Dados</TabsTrigger>
            <TabsTrigger value="solana">Solana Escrow</TabsTrigger>
          </TabsList>

          {/* Standings + Itemized VP Sources */}
          <TabsContent value="standings" className="space-y-2.5">
            {standings.map((row, idx) => {
              const avatar =
                playerAvatars?.[row.playerId] ??
                PRESET_CHARACTERS[idx % PRESET_CHARACTERS.length];
              const pct = Math.min(
                100,
                Math.round((row.totalVp / state.victoryTarget) * 100)
              );
              const items: string[] = [];
              if (row.settlementsVp > 0)
                items.push(`+${row.settlementsVp} Poblados`);
              if (row.citiesVp > 0) items.push(`+${row.citiesVp} Ciudades`);
              if (row.longestRoadVp > 0) items.push(`+2 Ruta`);
              if (row.largestArmyVp > 0) items.push(`+2 Ejército`);
              if (row.vpCardsCount > 0)
                items.push(`+${row.vpCardsCount} Cartas PV`);

              return (
                <div
                  key={row.playerId}
                  className="rounded-xl border border-[#DFC9A4] bg-[#F3E4C8] p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-bold text-[#23150D]">
                      <span className="text-[#7A5D44]">#{idx + 1}</span>
                      <AvatarPortrait
                        appearance={avatar.appearance}
                        size="xs"
                        ringColor={row.color}
                        title={row.name}
                      />
                      {row.name}
                    </span>
                    <Badge variant="gold">
                      {row.totalVp} / {state.victoryTarget} PV
                    </Badge>
                  </div>
                  <Progress value={pct} indicatorColor={row.color} />
                  <div className="mt-1.5 text-[11px] font-medium text-[#6B503B]">
                    {items.join(" · ") || "Sin puntos acumulados"}
                  </div>
                </div>
              );
            })}
          </TabsContent>

          {/* Dice Odds Chart vs Rolled Counts */}
          <TabsContent value="dice" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-[#5D432E]">
                {diceStats.totalRolls} tiradas en esta partida · El 7 salió{" "}
                <span className="font-bold text-[#B91C1C]">
                  {diceStats.sevensCount} veces
                </span>
                {diceStats.totalRolls > 0
                  ? ` (${Math.round(
                      (diceStats.sevensCount / diceStats.totalRolls) * 100
                    )}%)`
                  : ""}
                .
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowTable((v) => !v)}
                className="h-7 px-2.5 text-[11px]"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                {showTable ? "Ver gráfico" : "Ver tabla"}
              </Button>
            </div>

            {showTable ? (
              <div className="grid grid-cols-6 gap-1.5 rounded-xl border border-[#DFC9A4] bg-[#F3E4C8] p-3 text-center text-[11px]">
                {diceStats.bins.map((b) => (
                  <div
                    key={b.total}
                    className="rounded-lg bg-[#FAF2E1] p-1.5 shadow-xs"
                  >
                    <div
                      className={
                        b.total === 7
                          ? "font-extrabold text-[#C42525]"
                          : "font-extrabold text-[#23150D]"
                      }
                    >
                      {b.total}
                    </div>
                    <div className="font-bold text-[#5D432E]">{b.count}x</div>
                    <div className="text-[10px] text-[#8B6F56]">
                      esp. {b.expected}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-[#DFC9A4] bg-[#FFF8EB] p-3">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full"
                  role="img"
                  aria-label="Distribución de tiradas de dados"
                >
                  {[0, 0.5, 1].map((frac, idx) => {
                    const y = padT + innerH * (1 - frac);
                    return (
                      <line
                        key={idx}
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="#E8D7B8"
                        strokeWidth="1"
                      />
                    );
                  })}
                  {diceStats.bins.map((b, i) => {
                    const x = padL + i * colW + 4;
                    const barW = Math.max(8, colW - 8);
                    const h = (b.count / maxChartVal) * innerH;
                    const y = padT + innerH - h;
                    return (
                      <g key={b.total}>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={Math.max(2, h)}
                          rx="3"
                          fill={b.total === 7 ? "#C82828" : "#C98B2B"}
                        />
                        {b.count > 0 && (
                          <text
                            x={x + barW / 2}
                            y={y - 3}
                            textAnchor="middle"
                            fontSize="9"
                            fontWeight="700"
                            fill="#23150D"
                          >
                            {b.count}
                          </text>
                        )}
                        <text
                          x={x + barW / 2}
                          y={chartH - 7}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill={b.total === 7 ? "#C42525" : "#5D432E"}
                        >
                          {b.total}
                        </text>
                      </g>
                    );
                  })}
                  {diceStats.totalRolls > 0 && (
                    <polyline
                      fill="none"
                      stroke="#23150D"
                      strokeWidth="1.6"
                      strokeDasharray="4 3"
                      points={expectedPoints}
                    />
                  )}
                </svg>
                <div className="mt-1 flex items-center justify-center gap-4 text-[10px] font-semibold text-[#6B503B]">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-xs bg-[#C98B2B]" />
                    Tiradas reales
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-xs bg-[#C82828]" />
                    Sietes
                  </span>
                  <span>- - Curva esperada (sobre 36)</span>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Solana Escrow & SHA-256 Proof */}
          <TabsContent value="solana" className="space-y-3">
            <div className="space-y-3 rounded-xl border border-[#DEC9A6] bg-[#F3E4C8] p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#5D432E]">
                  Pozo en Escrow:
                </span>
                <Badge variant="gold">
                  {stakeLamports
                    ? `${lamportsToSol(stakeLamports)} SOL`
                    : "Modo Demo"}
                </Badge>
              </div>
              <Separator />
              <div>
                <span className="font-semibold text-[#5D432E]">
                  Huella final SHA-256 (<code>final_board_hash</code>):
                </span>
                <div className="mt-1.5 break-all rounded-lg border border-[#D4BC96] bg-[#FAF2E1] p-2.5 font-mono text-[11px] font-semibold text-[#1C5C36]">
                  {boardHashHex || "Calculando..."}
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-[#E3A09E] bg-[#FBE6E5] p-3 text-xs font-medium text-[#921D1A]">
                {errorMsg}
              </div>
            )}

            {explorerUrl ? (
              <Button asChild variant="secondary" size="lg" className="w-full">
                <a href={explorerUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-4 w-4 text-[#1C5C36]" />
                  Ver Liquidación del Pozo en Solana Explorer
                </a>
              </Button>
            ) : (
              canSettleOnChain && (
                <>
                  <Button
                    type="button"
                    variant="gold"
                    size="lg"
                    className="w-full"
                    disabled={settling || payout.kind === "blocked"}
                    onClick={handleFinishOnChain}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {settling
                      ? "Liquidando Pozo en Solana..."
                      : payout.kind === "refund"
                        ? "Recuperar apuesta (ganó el bot) en Solana Devnet"
                        : "Liquidar Pozo al Ganador en Solana Devnet"}
                  </Button>
                  {payout.kind === "blocked" && (
                    <p className="text-center text-[11px] font-medium text-[#921D1A]">
                      {payout.reason}
                    </p>
                  )}
                </>
              )
            )}

            {saveFailed && !leaderboardSaved && (
              <div className="rounded-lg border border-[#E3A09E] bg-[#FBE6E5] p-3 text-xs font-medium text-[#921D1A]">
                {explorerUrl
                  ? "La liquidación en Solana quedó hecha, pero no se pudo registrar el resultado. Reintenta en unos segundos."
                  : "No se pudo registrar la partida. Reintenta en unos segundos."}
              </div>
            )}

            {leaderboardSaved ? (
              <div className="rounded-lg border border-[#A5D3B3] bg-[#E5F4EA] px-3 py-2 text-center text-xs font-bold text-[#1C5C36]">
                {rankingSkipped
                  ? "Partida cerrada. Solo las partidas multijugador liquidadas en Solana suman al Ranking."
                  : "Resultado verificado on-chain y guardado en el Ranking Devnet ✅"}
              </div>
            ) : explorerUrl && saveFailed ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={savingLeaderboard}
                onClick={() => void persistMatchLeaderboard(settleSignature)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {savingLeaderboard ? "Registrando..." : "Reintentar registro"}
              </Button>
            ) : (
              !canSettleOnChain &&
              wallet.publicKey && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={savingLeaderboard}
                  onClick={() => void persistMatchLeaderboard(null)}
                >
                  <Trophy className="h-3.5 w-3.5 text-[#C97A16]" />
                  {savingLeaderboard
                    ? "Guardando en Ranking..."
                    : "Registrar partida en Supabase"}
                </Button>
              )
            )}
          </TabsContent>
        </Tabs>

        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {onAdmireIsland && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onAdmireIsland}
            >
              <Eye className="h-3.5 w-3.5" />
              Admirar la isla
            </Button>
          )}
          {onPlayAgain && (
            <Button
              type="button"
              variant="wood"
              size="sm"
              onClick={onPlayAgain}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Jugar de nuevo
            </Button>
          )}
          <Button type="button" variant="gold" size="sm" onClick={onRestart}>
            Volver al Lobby
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
