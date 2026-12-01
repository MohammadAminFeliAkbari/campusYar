import { HealthStatus } from "@/components/health-status";
import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-700">CampusYar</p>
        <h1 className="text-4xl font-semibold tracking-tight text-slate-950">Campus maintenance, organized.</h1>
        <p className="max-w-2xl text-lg leading-8 text-slate-600">
          A foundation for managing campus maintenance requests, technician assignments, and service reports.
        </p>
      </div>
      <HealthStatus />
      <Link className="w-fit text-sm font-semibold text-blue-700 hover:text-blue-900" href="/api-docs">
        Explore the API documentation →
      </Link>
    </main>
  );
}
