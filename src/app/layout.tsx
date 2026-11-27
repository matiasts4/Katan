import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Katan — Estrategia Hexagonal en Solana",
  description:
    "Juego de estrategia hexagonal con escrow en Solana Devnet, trueques sellados on-chain y rival IA por voz.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className="min-h-screen bg-obsidian text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
