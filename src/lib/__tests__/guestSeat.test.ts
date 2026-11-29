import { describe, expect, it } from "vitest";
import { canAssignGuestWallet } from "@/lib/guestSeat";

describe("canAssignGuestWallet (S8)", () => {
  it("assigns the first joining wallet when there is no escrow", () => {
    expect(canAssignGuestWallet(undefined, "GuestWallet", null)).toBe(true);
  });

  it("never overwrites a seat that already has a wallet", () => {
    expect(canAssignGuestWallet("GuestWallet", "Intruder", null)).toBe(false);
    expect(canAssignGuestWallet("GuestWallet", "GuestWallet", null)).toBe(false);
  });

  it("requires the wallet to be an on-chain player when the match has an escrow", () => {
    expect(canAssignGuestWallet(undefined, "GuestWallet", ["HostWallet", "GuestWallet"])).toBe(true);
    expect(canAssignGuestWallet(undefined, "Intruder", ["HostWallet", "GuestWallet"])).toBe(false);
  });

  it("rejects empty wallets", () => {
    expect(canAssignGuestWallet(undefined, "  ", null)).toBe(false);
  });
});
