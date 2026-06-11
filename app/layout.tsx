import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Asgard — Corona, CA civic intelligence",
  description:
    "Track Corona, CA city government: meetings, agendas, and what they mean for you.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
