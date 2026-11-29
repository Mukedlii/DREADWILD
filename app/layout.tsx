import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "DREADWILD — Ashes of the Forsaken", description: "A dark fantasy action RPG. Hunt, loot, ascend." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
