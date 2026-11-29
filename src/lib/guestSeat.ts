/**
 * Whether the host should bind `actorWallet` to the guest seat (review N-11).
 *
 * `player_joined` messages and PLAYER_JOINED events can be sent by anyone who
 * knows the room code, so the seat is bound once and never overwritten, and,
 * when the match has an on-chain escrow, only to a wallet that joined it.
 */
export function canAssignGuestWallet(
  currentGuestWallet: string | undefined,
  actorWallet: string,
  escrowPlayers: string[] | null,
): boolean {
  const candidate = actorWallet.trim();
  if (!candidate) return false;
  if (currentGuestWallet && currentGuestWallet.trim().length > 0) return false;
  if (escrowPlayers && !escrowPlayers.includes(candidate)) return false;
  return true;
}
