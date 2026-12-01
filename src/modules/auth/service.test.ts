import { beforeEach, describe, expect, it, vi } from "vitest";
import { jwtVerify } from "jose";
import { createReporter, findUserByEmail } from "@/modules/users/repository";
import { login, register } from "./service";

vi.mock("@/modules/users/repository", () => ({
  createReporter: vi.fn(),
  findUserByEmail: vi.fn(),
}));

const reporterRow = {
  id: "user-1",
  email: "reporter@campus.edu",
  name: "Reporter",
  role: "REPORTER",
  passwordHash: "$2b$12$not-used-by-registration-response",
};

describe("authentication service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findUserByEmail).mockResolvedValue(null);
    vi.mocked(createReporter).mockImplementation((data) => Promise.resolve({ ...reporterRow, ...data } as never) as never);
  });

  it("hashes passwords and issues a JWT tied to the new reporter", async () => {
    const result = await register({
      email: "reporter@campus.edu",
      name: "Reporter",
      password: "very-secure-password",
    });
    const created = vi.mocked(createReporter).mock.calls[0][0];
    expect(created.passwordHash).not.toBe("very-secure-password");
    expect(created.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(result.user.role).toBe("REPORTER");

    const { payload } = await jwtVerify(result.token, new TextEncoder().encode(process.env.JWT_SECRET));
    expect(payload.sub).toBe("user-1");
    expect(payload.role).toBeUndefined();
  });

  it("does not reveal whether a login email exists", async () => {
    vi.mocked(findUserByEmail).mockResolvedValue(null);
    await expect(login({ email: "missing@campus.edu", password: "wrong-password" }))
      .rejects.toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
  });
});
