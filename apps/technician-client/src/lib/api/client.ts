export type UserRole = "REPORTER" | "TECHNICIAN" | "SUPERVISOR";
export type RequestStatus = "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CANCELED";
export type RequestPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TechnicianUser = { id: string; email: string; name: string; role: UserRole; technicianId: string | null };
export type TechnicianRequest = { id: string; title: string; description: string; building: string; room: string | null; status: RequestStatus; localStatus?: RequestStatus; localSyncState?: "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT"; priority: RequestPriority; version: number; technicianId: string | null; latitude: number | string | null; longitude: number | string | null; createdAt: string; updatedAt: string; resolvedAt: string | null; requiredSkills?: Array<{ skillId: string; skill: { id: string; name: string } }>; reporter?: { id: string; name: string }; technician?: { user?: { name: string } } };
export type TechnicianTelemetry = { id: string; source: string; eventType: string; occurredAt: string; receivedAt: string; latitude: number | string; longitude: number | string; accuracyM: number; activityState: string; batteryLevel: number | null; temperatureC: number | null; locationAccepted: boolean; validationErrors: string[]; payload: Record<string, unknown> };
export type RepairReport = { id: string; maintenanceRequestId: string; authorId: string; summary: string; partsUsed: string[]; laborMinutes: number | null; createdAt: string; updatedAt: string };

export class TechnicianApiError extends Error { constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) { super(message); } }
let accessToken: string | undefined;
export function setAccessToken(token?: string) { accessToken = token; }
export function getAccessToken() { return accessToken; }
const apiBase = process.env.NEXT_PUBLIC_SERVER_API_URL ?? "http://localhost:3000/api";

export async function apiRequest<T>(path: string, init: RequestInit = {}, ids: { idempotencyKey?: string; requestId?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers); if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`); if (ids.idempotencyKey) headers.set("Idempotency-Key", ids.idempotencyKey); if (ids.requestId) headers.set("X-Request-ID", ids.requestId);
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12_000);
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  let response: Response; let body: unknown;
  try {
    response = await fetch(`${apiBase}${path}`, { ...init, headers, signal, credentials: "include" });
    body = await response.json().catch(() => ({}));
  }
  finally { clearTimeout(timer); }
  if (!response.ok) {
    const error = body && typeof body === "object" && "error" in body ? (body as { error?: { code?: string; message?: string; details?: unknown } }).error : undefined;
    const failure = new TechnicianApiError(error?.message ?? `پاسخ سرور ${response.status}`, response.status, error?.code, error?.details);
    if (response.status === 401 && typeof window !== "undefined" && !path.includes("/auth/login")) window.dispatchEvent(new CustomEvent("technician:unauthorized"));
    throw failure;
  }
  return body as T;
}

export const authApi = {
  me: () => apiRequest<{ user: TechnicianUser }>("/auth/me"),
  login: async (data: { email: string; password: string }) => { const result = await apiRequest<{ token: string; user: Omit<TechnicianUser, "technicianId"> }>("/auth/login", { method: "POST", body: JSON.stringify(data) }); setAccessToken(result.token); return result; },
  logout: async () => { const result = await apiRequest<{ ok: boolean }>("/auth/logout", { method: "POST" }); setAccessToken(undefined); return result; },
};
export const requestApi = {
  list: async (status?: RequestStatus) => {
    const pageSize = 100; const items: TechnicianRequest[] = []; let page = 1; let result: { items: TechnicianRequest[]; page: number; pageSize: number; total: number };
    do {
      result = await apiRequest<{ items: TechnicianRequest[]; page: number; pageSize: number; total: number }>(`/requests?page=${page}&pageSize=${pageSize}&sortBy=updatedAt&sortOrder=desc${status ? `&status=${status}` : ""}`);
      items.push(...result.items); page++;
    } while (items.length < result.total && result.items.length === pageSize);
    return { ...result, items, page: 1, total: result.total };
  },
  get: (id: string) => apiRequest<TechnicianRequest>(`/requests/${encodeURIComponent(id)}`),
  updateStatus: (id: string, status: RequestStatus, baseVersion: number, operation = crypto.randomUUID(), requestId = crypto.randomUUID()) => apiRequest<TechnicianRequest>(`/requests/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status, baseVersion }) }, { idempotencyKey: operation, requestId }),
  reports: (id: string) => apiRequest<RepairReport[]>(`/requests/${encodeURIComponent(id)}/reports`),
};
export const technicianApi = {
  setAvailability: (id: string, isAvailable: boolean) => apiRequest(`/technicians/${encodeURIComponent(id)}/availability`, { method: "PATCH", body: JSON.stringify({ isAvailable }) }),
  get: (id: string) => apiRequest<{ id: string; isAvailable: boolean; location: { latitude: number | string; longitude: number | string; accuracyM: number; activityState: string; recordedAt: string } | null }>(`/technicians/${encodeURIComponent(id)}`),
};
export const telemetryApi = { mine: () => apiRequest<TechnicianTelemetry[]>("/telemetry/me") };
export const reportApi = { create: (id: string, data: { summary: string; partsUsed: string[]; laborMinutes?: number }, operationId: string) => apiRequest<RepairReport>(`/requests/${encodeURIComponent(id)}/reports`, { method: "POST", body: JSON.stringify(data) }, { idempotencyKey: operationId, requestId: crypto.randomUUID() }) };
