import type { Metadata, Viewport } from "next";
import { Rubik, Titan_One } from "next/font/google";
import "./globals.css";

const display = Titan_One({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-titan",
  display: "swap",
});

const body = Rubik({
  subsets: ["latin"],
  variable: "--font-rubik",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Bingo: jogue com amigos e família",
    template: "%s · Bingo",
  },
  description:
    "Crie uma sala de bingo, mande o link e jogue com a família: uma pessoa comanda o sorteio, o telão mostra as bolas e cada um marca a cartela no celular.",
};

export const viewport: Viewport = {
  themeColor: "#1b3aa8",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
