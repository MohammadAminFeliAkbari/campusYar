export type Role = "REPORTER" | "TECHNICIAN" | "SUPERVISOR";
export type RequestStatus = "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CANCELED";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type User = { id: string; email: string; name: string; role: Role; technicianId?: string | null };
export type MaintenanceRequest = {
  id: string; title: string; description: string; building: string; room: string | null; status: RequestStatus; priority: Priority; version: number;
  reporterId: string; assignedByUserId: string | null; technicianId: string | null; latitude: number | string | null; longitude: number | string | null;
  createdAt: string; updatedAt: string; resolvedAt: string | null; reporter?: { id: string; name: string }; technician?: { id: string; isAvailable?: boolean; user?: { id: string; name: string } } | null;
  requiredSkills?: Array<{ skillId: string; skill: { id: string; name: string } }>; repairReports?: RepairReport[];
};
export type RepairReport = { id: string; maintenanceRequestId: string; authorId: string; summary: string; partsUsed: string[]; laborMinutes: number | null; createdAt: string; updatedAt: string; author?: { name: string } };
export type Page<T> = { items: T[]; page: number; pageSize: number; total: number; cache?: "HIT" | "MISS" };
export type Technician = { id: string; isAvailable: boolean; user: { id: string; name: string; email: string }; skills: Array<{ skillId: string; skill: { id: string; name: string } }>; location: { latitude: number | string; longitude: number | string; accuracyM: number; activityState: string; recordedAt: string } | null; _count?: { assignments: number } };
export type Telemetry = { id: string; source: string; eventType: string; occurredAt: string; receivedAt: string; latitude: number | string; longitude: number | string; accuracyM: number; activityState: string; batteryLevel: number | null; temperatureC: number | null; locationAccepted: boolean; validationErrors: string[]; payload: Record<string, unknown> };
export type Overview = {
  totalRequests: number; requestsByStatus: Record<RequestStatus, number>; requestsByPriority: Record<Priority, number>; requestsByBuilding: Record<string, number>;
  totalOpenRequests: number; totalAssignedRequests: number; totalInProgressRequests: number; totalResolvedRequests: number; totalCanceledRequests: number;
  activeTechnicians: number; availableTechnicians: number; techniciansAtCapacity: number; averageResolutionTimeMs: number | null; cache: "HIT" | "MISS";
};
export type Skill = { id: string; name: string };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) { super(message); this.name = "ApiError"; }
}

const apiBase = process.env.NEXT_PUBLIC_SERVER_API_URL ?? "";
export async function apiRequest<T>(path: string, init: RequestInit = {}, options: { token?: string; requestId?: string; idempotencyKey?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.requestId) headers.set("X-Request-ID", options.requestId);
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
  const response = await fetch(`${apiBase}${path}`, { ...init, headers, credentials: "include" });
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = body && typeof body === "object" && "error" in body ? (body as { error?: { message?: string; code?: string; details?: unknown } }).error : undefined;
    const apiError = new ApiError(error?.message ?? `خطا در ارتباط با سرور (${response.status})`, response.status, error?.code, error?.details);
    if (response.status === 401 && typeof window !== "undefined" && !path.includes("/auth/login") && !path.includes("/auth/register")) window.dispatchEvent(new CustomEvent("campusyar:unauthorized"));
    throw apiError;
  }
  return body as T;
}

export const authApi = {
  me: () => apiRequest<{ user: User }>("/api/auth/me"),
  login: (input: { email: string; password: string }) => apiRequest<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify(input) }),
  register: (input: { email: string; name: string; password: string }) => apiRequest<{ token: string; user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify(input) }),
  logout: () => apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
};

export const requestApi = {
  list: (query: URLSearchParams) => apiRequest<Page<MaintenanceRequest>>(`/api/requests?${query}`),
  get: (id: string) => apiRequest<MaintenanceRequest>(`/api/requests/${encodeURIComponent(id)}`),
  create: (input: Record<string, unknown>) => apiRequest<MaintenanceRequest>("/api/requests", { method: "POST", body: JSON.stringify(input) }, { requestId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() }),
  update: (id: string, input: Record<string, unknown>) => apiRequest<MaintenanceRequest>(`/api/requests/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) }),
  updateStatus: (id: string, status: RequestStatus, baseVersion: number) => apiRequest<MaintenanceRequest>(`/api/requests/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status, baseVersion }) }, { requestId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() }),
  assign: (id: string) => apiRequest<{ request: MaintenanceRequest; assignment: { technicianId: string; distanceMeters: number; activeAssignmentCount: number; locationRecordedAt: string; gpsAccuracyM: number; locationFreshnessMs: number; explanation: string } }>(`/api/requests/${encodeURIComponent(id)}/assign`, { method: "POST" }),
  reports: (id: string) => apiRequest<RepairReport[]>(`/api/requests/${encodeURIComponent(id)}/reports`),
};

export const technicianApi = {
  list: () => apiRequest<Technician[]>("/api/technicians"),
  get: (id: string) => apiRequest<Technician>(`/api/technicians/${encodeURIComponent(id)}`),
  assignments: (id: string) => apiRequest<MaintenanceRequest[]>(`/api/technicians/${encodeURIComponent(id)}/assignments`),
  telemetry: (id: string) => apiRequest<Telemetry[]>(`/api/technicians/${encodeURIComponent(id)}/telemetry`),
  setAvailability: (id: string, isAvailable: boolean) => apiRequest(`/api/technicians/${encodeURIComponent(id)}/availability`, { method: "PATCH", body: JSON.stringify({ isAvailable }) }),
  setSkills: (id: string, skillIds: string[]) => apiRequest(`/api/technicians/${encodeURIComponent(id)}/skills`, { method: "PUT", body: JSON.stringify({ skillIds }) }),
};
export const skillsApi = { list: () => apiRequest<Skill[]>("/api/skills") };

export const statisticsApi = { overview: () => apiRequest<Overview>("/api/statistics/overview") };
export const telemetryApi = {
  mine: () => apiRequest<Telemetry[]>("/api/telemetry/me"),
  reports: (id: string) => apiRequest<RepairReport[]>(`/api/requests/${encodeURIComponent(id)}/reports`),
};
export const reportApi = {
  create: (requestId: string, input: { summary: string; partsUsed: string[]; laborMinutes?: number }, operation = crypto.randomUUID()) => apiRequest<RepairReport>(`/api/requests/${encodeURIComponent(requestId)}/reports`, { method: "POST", body: JSON.stringify(input) }, { idempotencyKey: operation, requestId: crypto.randomUUID() }),
};
