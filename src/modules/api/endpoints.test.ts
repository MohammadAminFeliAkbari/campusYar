import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { register, login } from "@/modules/auth/service";
import {
  createMaintenanceRequest,
  listMaintenanceRequests,
  updateMaintenanceRequestStatus,
} from "@/modules/requests/service";
import { submitRepairReport } from "@/modules/reports/service";
import { assignNearestEligibleTechnician } from "@/modules/assignment/service";
import { ingestTechnicianTelemetry } from "@/modules/telemetry/service";
import { changeUserRoleToTechnician } from "@/modules/users/service";
import { addSkills } from "@/modules/technicians/service";
import { POST as registerPost } from "@/../app/api/auth/register/route";
import { POST as loginPost } from "@/../app/api/auth/login/route";
import { GET as requestsGet, POST as requestsPost } from "@/../app/api/requests/route";
import { POST as assignPost } from "@/../app/api/requests/[id]/assign/route";
import { PATCH as statusPatch } from "@/../app/api/requests/[id]/status/route";
import { POST as reportPost } from "@/../app/api/requests/[id]/reports/route";
import { POST as telemetryPost } from "@/../app/api/telemetry/route";
import { PATCH as userRolePatch } from "@/../app/api/users/[id]/role/route";
import { POST as addSkillsPost } from "@/../app/api/technicians/[id]/skills/route";
import type { AuthenticatedUser } from "@/modules/auth/authorization";

vi.mock("@/modules/auth/authorization", () => ({ authenticateRequest: vi.fn() }));
vi.mock("@/modules/auth/service", () => ({ register: vi.fn(), login: vi.fn() }));
vi.mock("@/modules/requests/service", () => ({
  createMaintenanceRequest: vi.fn(),
  listMaintenanceRequests: vi.fn(),
  updateMaintenanceRequestStatus: vi.fn(),
  submitRepairReport: vi.fn(),
}));
vi.mock("@/modules/reports/service", () => ({ submitRepairReport: vi.fn() }));
vi.mock("@/modules/assignment/service", () => ({ assignNearestEligibleTechnician: vi.fn() }));
vi.mock("@/modules/telemetry/service", () => ({ ingestTechnicianTelemetry: vi.fn() }));
vi.mock("@/modules/users/service", () => ({ changeUserRoleToTechnician: vi.fn() }));
vi.mock("@/modules/technicians/service", () => ({ addSkills: vi.fn(), updateSkills: vi.fn(), skillsSchema: { parse: (value: unknown) => value } }));

const reporter = {
  id: "user-reporter",
  email: "reporter@campus.edu",
  name: "Reporter",
  role: "REPORTER",
  technicianId: null,
} as AuthenticatedUser;
const supervisor = { ...reporter, id: "user-supervisor", role: "SUPERVISOR" } as AuthenticatedUser;
const technician = {
  ...reporter,
  id: "user-technician",
  role: "TECHNICIAN",
  technicianId: "technician-1",
} as AuthenticatedUser;

function request(path: string, body?: unknown, method = "POST") {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { authorization: "Bearer test-token", ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe("CampusYar REST endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authenticateRequest).mockResolvedValue(reporter);
  });

  it("registers an account as a reporter and returns 201", async () => {
    vi.mocked(register).mockResolvedValue({ token: "jwt", user: { ...reporter } });
    const response = await registerPost(request("/api/auth/register", {
      email: "REPORTER@campus.edu", name: "Reporter", password: "very-secure-password",
    }));
    expect(response.status).toBe(201);
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ email: "reporter@campus.edu" }));
  });

  it("rejects a client-supplied registration role", async () => {
    const response = await registerPost(request("/api/auth/register", {
      email: "attacker@campus.edu", name: "Attacker", password: "very-secure-password", role: "SUPERVISOR",
    }));
    expect(response.status).toBe(400);
    expect(register).not.toHaveBeenCalled();
  });

  it("logs in with validated JSON credentials", async () => {
    vi.mocked(login).mockResolvedValue({ token: "jwt", user: { ...reporter } });
    const response = await loginPost(request("/api/auth/login", { email: "reporter@campus.edu", password: "password" }));
    expect(response.status).toBe(200);
    expect(login).toHaveBeenCalledOnce();
  });

  it("returns 401 when request authentication fails", async () => {
    vi.mocked(authenticateRequest).mockRejectedValue(new ApiError(401, "UNAUTHENTICATED", "A bearer token is required"));
    const response = await requestsGet(new Request("http://localhost/api/requests"));
    expect(response.status).toBe(401);
  });

  it("validates request creation and uses the authenticated identity", async () => {
    vi.mocked(createMaintenanceRequest).mockResolvedValue({ id: "request-1" } as never);
    const response = await requestsPost(request("/api/requests", {
      title: "Broken light", description: "The light in the north hall is out.", building: "Science", latitude: 35.7, longitude: 51.4,
    }));
    expect(response.status).toBe(201);
    expect(createMaintenanceRequest).toHaveBeenCalledWith(reporter, expect.objectContaining({ title: "Broken light" }), undefined);
    const invalid = await requestsPost(request("/api/requests", { title: "x" }));
    expect(invalid.status).toBe(400);
  });

  it("applies request filters and pagination", async () => {
    vi.mocked(listMaintenanceRequests).mockResolvedValue({ items: [], page: 2, pageSize: 10, total: 0 });
    const response = await requestsGet(new Request("http://localhost/api/requests?status=OPEN&page=2&pageSize=10"));
    expect(response.status).toBe(200);
    expect(listMaintenanceRequests).toHaveBeenCalledWith(reporter, expect.objectContaining({ status: "OPEN", page: 2, pageSize: 10 }));
  });

  it("routes supervisor assignments to the assignment service", async () => {
    vi.mocked(authenticateRequest).mockResolvedValue(supervisor);
    vi.mocked(assignNearestEligibleTechnician).mockResolvedValue({ id: "request-1" } as never);
    const response = await assignPost(request("/api/requests/request-1/assign"), { params: Promise.resolve({ id: "request-1" }) });
    expect(response.status).toBe(200);
    expect(assignNearestEligibleTechnician).toHaveBeenCalledWith(supervisor, "request-1");
  });

  it("requires a base version for status updates", async () => {
    const response = await statusPatch(request("/api/requests/request-1/status", { status: "IN_PROGRESS" }, "PATCH"), {
      params: Promise.resolve({ id: "request-1" }),
    });
    expect(response.status).toBe(400);
    expect(updateMaintenanceRequestStatus).not.toHaveBeenCalled();
  });

  it("accepts technician telemetry only through its validated JSON endpoint", async () => {
    vi.mocked(authenticateRequest).mockResolvedValue(technician);
    vi.mocked(ingestTechnicianTelemetry).mockResolvedValue({ locationAccepted: true } as never);
    const response = await telemetryPost(request("/api/telemetry", {
      latitude: 35.7, longitude: 51.4, accuracyM: 10, activityState: "AVAILABLE",
      batteryLevel: 80, temperatureC: 22, occurredAt: new Date().toISOString(),
    }));
    expect(response.status).toBe(201);
    expect(ingestTechnicianTelemetry).toHaveBeenCalledWith(technician, expect.objectContaining({ activityState: "AVAILABLE" }), undefined);
  });

  it("routes supervisor reporter promotion with the constrained technician role", async () => {
    vi.mocked(authenticateRequest).mockResolvedValue(supervisor);
    vi.mocked(changeUserRoleToTechnician).mockResolvedValue({ changed: true, user: { id: "user-reporter", role: "TECHNICIAN" }, technician: { id: "tech-1", isAvailable: true } } as never);
    const response = await userRolePatch(request("/api/users/user-reporter/role", { role: "TECHNICIAN" }, "PATCH"), { params: Promise.resolve({ id: "user-reporter" }) });
    expect(response.status).toBe(200);
    expect(changeUserRoleToTechnician).toHaveBeenCalledWith(supervisor, "user-reporter", { role: "TECHNICIAN" });
  });

  it("routes additive skill assignment for a supervisor", async () => {
    vi.mocked(authenticateRequest).mockResolvedValue(supervisor);
    vi.mocked(addSkills).mockResolvedValue({ id: "tech-1", skills: [{ skillId: "skill-electrical" }] } as never);
    const response = await addSkillsPost(request("/api/technicians/tech-1/skills", { skillIds: ["skill-electrical"] }, "POST"), { params: Promise.resolve({ id: "tech-1" }) });
    expect(response.status).toBe(200);
    expect(addSkills).toHaveBeenCalledWith(supervisor, "tech-1", { skillIds: ["skill-electrical"] });
  });

  it("routes repair reports to the request service", async () => {
    vi.mocked(authenticateRequest).mockResolvedValue(technician);
    vi.mocked(submitRepairReport).mockResolvedValue({ id: "report-1" } as never);
    const reportRequest = request("/api/requests/request-1/reports", { summary: "Replaced the fixture" });
    reportRequest.headers.set("Idempotency-Key", "retry-1");
    reportRequest.headers.set("X-Request-ID", "request-retry-1");
    const response = await reportPost(reportRequest, {
      params: Promise.resolve({ id: "request-1" }),
    });
    expect(response.status).toBe(201);
    expect(submitRepairReport).toHaveBeenCalledWith(technician, "request-1", { summary: "Replaced the fixture", partsUsed: [] }, "retry-1");
  });
});
