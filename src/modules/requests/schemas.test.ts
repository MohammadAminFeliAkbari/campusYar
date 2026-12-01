import { describe, expect, it } from "vitest";
import { createMaintenanceRequestSchema } from "./schemas";

describe("createMaintenanceRequestSchema", () => {
  it("defaults new requests to medium priority", () => {
    const parsed = createMaintenanceRequestSchema.parse({
      title: "Broken light",
      description: "The light in the north hall is out.",
      building: "Science",
      latitude: 35.7,
      longitude: 51.4,
    });

    expect(parsed.priority).toBe("MEDIUM");
  });
});
