import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";

const mock = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    technician: { findUnique: vi.fn() },
    skill: { findMany: vi.fn() },
    technicianSkill: { createMany: vi.fn() },
  };
  return { tx, prisma: { $transaction: vi.fn(async (run: (transaction: typeof tx) => unknown) => run(tx)) } };
});

vi.mock("@/lib/server/prisma", () => ({ prisma: mock.prisma }));

import { addSkills } from "./service";

const supervisor = { id: "supervisor-1", role: "SUPERVISOR", technicianId: null } as AuthenticatedUser;
const reporter = { id: "reporter-1", role: "REPORTER", technicianId: null } as AuthenticatedUser;

describe("add technician skills", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.prisma.$transaction.mockImplementation(async (run) => run(mock.tx));
  });

  it("adds known skills without removing existing skills and ignores duplicates", async () => {
    mock.tx.technician.findUnique.mockResolvedValueOnce({ id: "tech-1" }).mockResolvedValueOnce({ id: "tech-1", skills: [{ skillId: "skill-a" }, { skillId: "skill-b" }] });
    mock.tx.skill.findMany.mockResolvedValue([{ id: "skill-a" }, { id: "skill-b" }]);
    mock.tx.technicianSkill.createMany.mockResolvedValue({ count: 1 });
    const result = await addSkills(supervisor, "tech-1", { skillIds: ["skill-a", "skill-b"] });
    expect(mock.tx.technicianSkill.createMany).toHaveBeenCalledWith({ data: [{ technicianId: "tech-1", skillId: "skill-a" }, { technicianId: "tech-1", skillId: "skill-b" }], skipDuplicates: true });
    expect(result).toMatchObject({ skills: [{ skillId: "skill-a" }, { skillId: "skill-b" }] });
  });

  it("rejects an unknown skill without writing any assignments", async () => {
    mock.tx.technician.findUnique.mockResolvedValue({ id: "tech-1" });
    mock.tx.skill.findMany.mockResolvedValue([]);
    await expect(addSkills(supervisor, "tech-1", { skillIds: ["unknown"] })).rejects.toMatchObject({ status: 422, code: "UNKNOWN_SKILL" });
    expect(mock.tx.technicianSkill.createMany).not.toHaveBeenCalled();
  });

  it("allows only supervisors to manage technician skills", async () => {
    await expect(addSkills(reporter, "tech-1", { skillIds: ["skill-a"] })).rejects.toMatchObject({ status: 403 });
    expect(mock.prisma.$transaction).not.toHaveBeenCalled();
  });
});
