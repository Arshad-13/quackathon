import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "FactLock",
  description: "Tell it what your plan depends on, and it tells you when to rethink.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link href="/" className="site-name">FactLock</Link>
          <nav aria-label="Main">
            <Link href="/">Plan</Link>
            <Link href="/results">Results</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
