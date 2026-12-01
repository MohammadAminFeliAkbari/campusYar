"use client";

import { useEffect, useState } from "react";

type HealthStatusResponse = {
  status: "ok";
  service: string;
  timestamp: string;
};

export function HealthStatus() {
  const [health, setHealth] = useState<HealthStatusResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    fetch("/api/health", { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Health request failed");
        return (await response.json()) as HealthStatusResponse;
      })
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" aria-live="polite">
      <h2 className="text-lg font-semibold text-slate-900">API connection</h2>
      <p className="mt-2 text-sm text-slate-600">
        {health ? `Connected to ${health.service}` : failed ? "API is unavailable" : "Checking API…"}
      </p>
    </section>
  );
}
