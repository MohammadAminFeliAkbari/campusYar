import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { promoteReporterToTechnician } from "./repository";
import { changeUserRoleToTechnician } from "./service";

vi.mock("./repository", () => ({ promoteReporterToTechnician: vi.fn() }));

const supervisor = { id: "supervisor-1", role: "SUPERVISOR", technicianId: null } as AuthenticatedUser;
const reporter = { id: "reporter-1", role: "REPORTER", technicianId: null } as AuthenticatedUser;

describe("supervisor reporter promotion", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the created technician profile after promotion", async () => {
    vi.mocked(promoteReporterToTechnician).mockResolvedValue({
      kind: "PROMOTED",
      user: { id: "reporter-1", email: "reporter@campus.edu", name: "Reporter", role: "TECHNICIAN" },
      technician: { id: "technician-1", isAvailable: true },
    });
    await expect(changeUserRoleToTechnician(supervisor, "reporter-1", { role: "TECHNICIAN" })).resolves.toMatchObject({
      changed: true,
      user: { id: "reporter-1", role: "TECHNICIAN" },
      technician: { id: "technician-1", isAvailable: true },
    });
  });

  it("rejects non-supervisors before making a repository call", async () => {
    await expect(changeUserRoleToTechnician(reporter, "reporter-1", { role: "TECHNICIAN" })).rejects.toMatchObject({ status: 403 });
    expect(promoteReporterToTechnician).not.toHaveBeenCalled();
  });

  it("distinguishes missing users and unsupported role transitions", async () => {
    vi.mocked(promoteReporterToTechnician).mockResolvedValueOnce({ kind: "NOT_FOUND" });
    await expect(changeUserRoleToTechnician(supervisor, "missing", { role: "TECHNICIAN" })).rejects.toMatchObject({ status: 404 });
    vi.mocked(promoteReporterToTechnician).mockResolvedValueOnce({ kind: "INVALID_ROLE", role: "SUPERVISOR" });
    await expect(changeUserRoleToTechnician(supervisor, "supervisor-1", { role: "TECHNICIAN" })).rejects.toMatchObject({ status: 409 });
  });

  it("is idempotent when the target is already a technician", async () => {
    vi.mocked(promoteReporterToTechnician).mockResolvedValue({ kind: "UNCHANGED", user: { id: "reporter-1", email: "r@campus.edu", name: "R", role: "TECHNICIAN", technician: { id: "tech-1", isAvailable: true } }, technician: { id: "tech-1", isAvailable: true } });
    await expect(changeUserRoleToTechnician(supervisor, "reporter-1", { role: "TECHNICIAN" })).resolves.toMatchObject({ changed: false });
  });
});
