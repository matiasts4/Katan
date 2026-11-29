"use client";

import dynamic from "next/dynamic";
import React, { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { DEFAULT_DEVNET_RPC } from "@/lib/solana";

// ---------------------------------------------------------------------------
// HOOK DE PRUEBAS (solo desarrollo, nunca en producción):
// abre la app con #mock-HOST o #mock-GUEST para instalar una wallet simulada
// y probar el multijugador con dos pestañas del navegador sin dos Phantoms.
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
  const match = (window as unknown as { location: Location; solana?: unknown })
    .location.hash.match(/^#mock-(HOST|GUEST)/);
  const win = window as unknown as {
    solana?: unknown;
    phantom?: { solana?: unknown; isPhantom?: boolean };
    isPhantomInstalled?: boolean;
  };
  if (match && !win.solana) {
    const HOST = [
      19, 69, 222, 194, 187, 110, 104, 180, 249, 113, 183, 134, 185, 205,
      105, 71, 198, 127, 201, 218, 164, 167, 57, 81, 82, 73, 13, 89, 120,
      135, 139, 5,
    ];
    const GUEST = [
      93, 16, 53, 88, 41, 169, 103, 86, 21, 127, 154, 197, 59, 82, 5, 56,
      78, 248, 202, 94, 116, 72, 69, 92, 226, 137, 19, 206, 249, 184, 192,
      98,
    ];
    const bytes = match[1] === "GUEST" ? GUEST : HOST;
    const mock = {
      isPhantom: true,
      isConnected: false,
      publicKey: null as { toBytes: () => Uint8Array } | null,
      async connect() {
        this.isConnected = true;
        this.publicKey = { toBytes: () => new Uint8Array(bytes) };
      },
      async disconnect() {
        this.isConnected = false;
        this.publicKey = null;
      },
      async signTransaction<T>(tx: T) {
        console.warn("[mock-wallet] signTransaction simulada (sin firma real)");
        return tx;
      },
      async signAllTransactions<T>(txs: T[]) {
        return txs;
      },
      on() {},
      off() {},
    };
    win.solana = mock as never;
    win.phantom = { solana: mock as never, isPhantom: true };
    win.isPhantomInstalled = true;
    try {
      if (!window.localStorage.getItem("walletName")) {
        window.localStorage.setItem("walletName", JSON.stringify("Phantom"));
      }
    } catch {
      // ignore storage restrictions
    }
  }
}
// ---------------------------------------------------------------------------

import "@solana/wallet-adapter-react-ui/styles.css";

const WalletMultiButtonDynamic = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => (
      <span className="inline-flex h-9 items-center rounded-lg border border-[#6D4B32] bg-[#322014] px-3.5 text-xs font-semibold text-[#FAF2E1]">
        Billetera...
      </span>
    ),
  }
);

export function WalletConnectButton() {
  return <WalletMultiButtonDynamic />;
}

export function SolanaWalletProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const endpoint = DEFAULT_DEVNET_RPC;
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
