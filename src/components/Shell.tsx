import Link from "next/link";
import type { ReactNode } from "react";

/** The centred card that every page outside a call uses. */
export function Shell({ children, single = false }: { children: ReactNode; single?: boolean }) {
  return (
    <div className="shell">
      <main className={`card ${single ? "card-single" : ""}`}>{children}</main>
      <footer className="footer">
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <a href="https://ceccun.com">A Ceccun Product</a>
      </footer>
    </div>
  );
}
