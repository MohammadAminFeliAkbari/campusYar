import { describe, expect, it } from "vitest";
import { requestFormSchema } from "./request-form";

const validRequest = {
  title: "Broken laboratory light",
  description: "The light in the laboratory stopped working and needs inspection.",
  building: "Science Hall",
  room: "204",
  priority: "HIGH" as const,
  latitude: "35.7",
  longitude: "51.4",
  requiredSkillIds: ["electrical"],
};

describe("request form validation", () => {
  it("converts valid coordinate strings into numeric API values", () => {
    expect(requestFormSchema.parse(validRequest)).toMatchObject({ latitude: 35.7, longitude: 51.4 });
  });

  it("rejects out-of-range coordinates and incomplete descriptions", () => {
    expect(requestFormSchema.safeParse({ ...validRequest, latitude: "91" }).success).toBe(false);
    expect(requestFormSchema.safeParse({ ...validRequest, description: "short" }).success).toBe(false);
  });
});
