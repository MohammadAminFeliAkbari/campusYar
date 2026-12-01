import { describe, expect, it } from "vitest";
import { openApiDocument } from "./openapi";

describe("OpenAPI document", () => {
  it("documents the implemented REST endpoints", () => {
    expect(openApiDocument.paths).toEqual({
      "/api/openapi": { get: expect.any(Object) },
      "/api/openapi.json": { get: expect.any(Object) },
      "/api/health": { get: expect.any(Object) },
      "/api/auth/register": { post: expect.any(Object) },
      "/api/auth/login": { post: expect.any(Object) },
      "/api/auth/me": { get: expect.any(Object) },
      "/api/requests": { get: expect.any(Object), post: expect.any(Object) },
      "/api/requests/{id}": { get: expect.any(Object), patch: expect.any(Object) },
      "/api/requests/{id}/assign": { post: expect.any(Object) },
      "/api/requests/{id}/status": { patch: expect.any(Object) },
      "/api/requests/{id}/reports": { post: expect.any(Object), get: expect.any(Object) },
      "/api/technicians": { get: expect.any(Object) },
      "/api/technicians/{id}": { get: expect.any(Object) },
      "/api/technicians/{id}/availability": { patch: expect.any(Object) },
      "/api/technicians/{id}/skills": { post: expect.any(Object), put: expect.any(Object) },
      "/api/technicians/{id}/assignments": { get: expect.any(Object) },
      "/api/technicians/{id}/telemetry": { get: expect.any(Object) },
      "/api/statistics/overview": { get: expect.any(Object) },
      "/api/telemetry": { post: expect.any(Object) },
      "/api/telemetry/batch": { post: expect.any(Object) },
      "/api/telemetry/me": { get: expect.any(Object) },
      "/api/auth/logout": { post: expect.any(Object) },
      "/api/skills": { get: expect.any(Object), post: expect.any(Object) },
      "/api/users/{id}/role": { patch: expect.any(Object) },
    });
  });

  it("has interactive JSON examples and JWT authentication documentation", () => {
    expect(openApiDocument.openapi).toBe("3.1.0");
    expect(openApiDocument.components.securitySchemes.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
    });
    expect(openApiDocument.paths["/api/auth/login"].post.requestBody.content["application/json"].example)
      .toHaveProperty("email");
    expect(openApiDocument.paths["/api/requests"].post.requestBody.content["application/json"].example)
      .toHaveProperty("title");
    expect(openApiDocument.paths["/api/telemetry"].post.requestBody.content["application/json"].example)
      .toHaveProperty("occurredAt");
    expect(openApiDocument.paths["/api/users/{id}/role"].patch.requestBody.content["application/json"].example.role).toBe("TECHNICIAN");
    expect(openApiDocument.paths["/api/technicians/{id}/skills"].post.summary).toContain("Add skills");
  });

  it("requires bearer JWT authentication on protected endpoints", () => {
    const protectedOperations = [
      openApiDocument.paths["/api/requests"].get,
      openApiDocument.paths["/api/requests"].post,
      openApiDocument.paths["/api/auth/me"].get,
      openApiDocument.paths["/api/requests/{id}"].get,
      openApiDocument.paths["/api/requests/{id}/assign"].post,
      openApiDocument.paths["/api/requests/{id}/status"].patch,
      openApiDocument.paths["/api/requests/{id}/reports"].post,
      openApiDocument.paths["/api/telemetry"].post,
      openApiDocument.paths["/api/users/{id}/role"].patch,
      openApiDocument.paths["/api/technicians/{id}/skills"].post,
      openApiDocument.paths["/api/skills"].post,
    ];

    for (const operation of protectedOperations) {
      expect(operation.security).toEqual([{ bearerAuth: [] }]);
    }
  });
});
