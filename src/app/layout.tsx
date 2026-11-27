import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { SolanaWalletProvider } from "@/components/providers/SolanaWalletProvider";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

export const metadata: Metadata = {
  title: "Katan — Estrategia Hexagonal 3D en Solana",
  description:
    "Juego de mesa hexagonal en 3D con escrow en Solana Devnet, trueques sellados on-chain y rival IA por voz.",
  icons: {
    icon: [{ url: "/brand/katan-mark.svg", type: "image/svg+xml" }],
    shortcut: "/brand/katan-logo-master.svg",
    apple: "/brand/katan-logo-master.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${fraunces.variable} ${plusJakarta.variable}`}
    >
      <body className="min-h-screen font-sans antialiased">
        <SolanaWalletProvider>{children}</SolanaWalletProvider>
      </body>
    </html>
  );
}
