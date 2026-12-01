import type { ReactNode } from "react";
import { Suspense } from "react";
import PortalShell from "@/components/portal-shell";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<main className="auth-screen"><div className="loading-card" role="status">در حال بارگذاری…</div></main>}><PortalShell>{children}</PortalShell></Suspense>;
}
