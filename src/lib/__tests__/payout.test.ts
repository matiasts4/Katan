import { describe, expect, it } from "vitest";
import { resolvePayoutRecipient } from "@/lib/payout";

type TestPlayer = { id: string; isBot: boolean; walletAddress?: string };

function state(players: TestPlayer[], winnerId: string | null) {
  return { players, winnerId } as unknown as Parameters<
    typeof resolvePayoutRecipient
  >[0];
}

describe("resolvePayoutRecipient (S4)", () => {
  it("pays a human winner's own wallet, never the signer", () => {
    const decision = resolvePayoutRecipient(
      state(
        [
          { id: "h1", isBot: false, walletAddress: "HostWallet" },
          { id: "h2", isBot: false, walletAddress: "GuestWallet" },
        ],
        "h2",
      ),
      "HostWallet",
    );
    expect(decision).toEqual({ kind: "winner", wallet: "GuestWallet" });
  });

  it("blocks payout when the human winner has no wallet instead of paying the signer", () => {
    const decision = resolvePayoutRecipient(
      state(
        [
          { id: "h1", isBot: false, walletAddress: "HostWallet" },
          { id: "h2", isBot: false },
        ],
        "h2",
      ),
      "HostWallet",
    );
    expect(decision.kind).toBe("blocked");
  });

  it("refunds the only human when the bot wins a solo match", () => {
    const decision = resolvePayoutRecipient(
      state(
        [
          { id: "h1", isBot: false, walletAddress: "HostWallet" },
          { id: "bot1", isBot: true },
        ],
        "bot1",
      ),
      "HostWallet",
    );
    expect(decision).toEqual({ kind: "refund", wallet: "HostWallet" });
  });

  it("blocks a solo refund signed by a wallet that is not the human player's", () => {
    const decision = resolvePayoutRecipient(
      state(
        [
          { id: "h1", isBot: false, walletAddress: "HostWallet" },
          { id: "bot1", isBot: true },
        ],
        "bot1",
      ),
      "OtherWallet",
    );
    expect(decision.kind).toBe("blocked");
  });

  it("blocks payout when a bot wins a match with several humans", () => {
    const decision = resolvePayoutRecipient(
      state(
        [
          { id: "h1", isBot: false, walletAddress: "HostWallet" },
          { id: "h2", isBot: false, walletAddress: "GuestWallet" },
          { id: "bot1", isBot: true },
        ],
        "bot1",
      ),
      "HostWallet",
    );
    expect(decision.kind).toBe("blocked");
  });

  it("blocks when there is no winner or no signer for a refund", () => {
    expect(
      resolvePayoutRecipient(state([{ id: "h1", isBot: false }], null), "W")
        .kind,
    ).toBe("blocked");
    expect(
      resolvePayoutRecipient(
        state(
          [
            { id: "h1", isBot: false },
            { id: "bot1", isBot: true },
          ],
          "bot1",
        ),
        null,
      ).kind,
    ).toBe("blocked");
  });
});
