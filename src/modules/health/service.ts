export function getHealthStatus() {
  return {
    status: "ok" as const,
    service: "campusyar-api",
    timestamp: new Date().toISOString(),
  };
}
