import type { Metadata, Viewport } from "next";
import { Anton, Figtree, JetBrains_Mono, Share_Tech_Mono } from "next/font/google";
import "./globals.css";
import "./screens.css";

const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--anton", display: "swap" });
const figtree = Figtree({ subsets: ["latin"], variable: "--body", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono", display: "swap" });
const led = Share_Tech_Mono({ weight: "400", subsets: ["latin"], variable: "--led-font", display: "swap" });

export const metadata: Metadata = {
  title: "Clocked",
  description: "Clock in your day. Skip it, and your friends' coaches have you clocked.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Clocked", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-180.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("clocked-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${anton.variable} ${figtree.variable} ${mono.variable} ${led.variable}`} suppressHydrationWarning>
      <head>
        {/* Applies a saved Light or Dark choice before the page paints, so it never flashes the other theme. A fixed string, no user input. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
