import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sidekick",
  description: "A hands-free Singapore travel guide that reads signs and hawker menus aloud.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
