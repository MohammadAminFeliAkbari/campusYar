import type { ReactNode } from "react";
import { Suspense } from "react";
import TechnicianShell from "../../src/components/technician-shell";
export default function WorkspaceLayout({ children }: { children: ReactNode }) { return <Suspense fallback={<main className="tech-loading" role="status">در حال بارگذاری…</main>}><TechnicianShell>{children}</TechnicianShell></Suspense>; }
