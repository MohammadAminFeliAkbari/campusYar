export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "CampusYar API",
    version: "1.0.0",
    description: "JSON REST API for campus maintenance requests, technician assignment, technician telemetry, and repair reports. Authenticate protected operations with a JWT returned by registration or login.",
  },
  servers: [{ url: "/", description: "Current CampusYar host" }],
  tags: [
    { name: "OpenAPI" },
    { name: "Health" },
    { name: "Authentication" },
    { name: "Requests" },
    { name: "Assignment" },
    { name: "Telemetry" },
    { name: "Reports" },
    { name: "Technicians" },
    { name: "Users" },
    { name: "Statistics" },
  ],
  paths: {
    "/api/skills": {
      get: { tags: ["Requests"], summary: "List maintenance skills", description: "Returns the skill catalog available when creating requests and managing technician qualifications.", operationId: "listSkills", security: [{ bearerAuth: [] }], responses: { "200": { description: "Skill catalog", content: { "application/json": { schema: { type: "array", items: { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" } } } } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" } } },
      post: { tags: ["Requests"], summary: "Create a maintenance skill", description: "Supervisor only. Creates a skill that can be assigned to technicians and selected for maintenance requests. Skill names must be unique.", operationId: "createSkill", security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["name"], additionalProperties: false, properties: { name: { type: "string", minLength: 1, maxLength: 100 } } }, example: { name: "ELEVATOR_MAINTENANCE" } } } }, responses: { "201": { description: "Created skill", content: { "application/json": { schema: { type: "object", required: ["id", "name"], properties: { id: { type: "string" }, name: { type: "string" } } } } } }, "400": { $ref: "#/components/responses/ValidationError" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "409": { description: "A skill with this name already exists", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } } } },
    },
    "/api/openapi": {
      get: {
        tags: ["OpenAPI"],
        summary: "Get this OpenAPI document",
        operationId: "getOpenApiDocument",
        responses: {
          "200": {
            description: "OpenAPI 3.1 document used by Swagger UI",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } },
          },
        },
      },
    },
    "/api/openapi.json": {
      get: { tags: ["OpenAPI"], summary: "Get the OpenAPI 3.1 document", operationId: "getOpenApiJson", responses: { "200": { description: "OpenAPI document", content: { "application/json": { schema: { type: "object", additionalProperties: true } } } } } },
    },
    "/api/health": {
      get: {
        tags: ["Health"],
        summary: "Check API availability",
        operationId: "getHealth",
        responses: {
          "200": {
            description: "API is available",
            content: { "application/json": { schema: {
              type: "object", required: ["status", "service", "timestamp"],
              properties: { status: { type: "string", enum: ["ok"] }, service: { type: "string" }, timestamp: { type: "string", format: "date-time" } },
            } } },
          },
        },
      },
    },
    "/api/auth/register": {
      post: {
        tags: ["Authentication"],
        summary: "Register a reporter account",
        description: "Public registration always creates a reporter. Roles supplied by clients are rejected.",
        operationId: "register",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/RegisterInput" }, example: { email: "reporter@example.edu", name: "Campus Reporter", password: "a-long-example-password" } } } },
        responses: {
          "201": { description: "Account created", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" }, example: { token: "<jwt>", user: { id: "usr_123", email: "reporter@example.edu", name: "Campus Reporter", role: "REPORTER" } } } } },
          "400": { $ref: "#/components/responses/BadRequest" },
          "409": { $ref: "#/components/responses/Conflict" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Authentication"],
        summary: "Log in",
        operationId: "login",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/LoginInput" }, example: { email: "reporter@example.edu", password: "a-long-example-password" } } } },
        responses: {
          "200": { description: "Authenticated", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" }, example: { token: "<jwt>", user: { id: "usr_123", email: "reporter@example.edu", name: "Campus Reporter", role: "REPORTER" } } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "400": { $ref: "#/components/responses/BadRequest" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/auth/logout": {
      post: { tags: ["Authentication"], summary: "Clear the browser session cookie", operationId: "logout", responses: { "200": { description: "Session cookie cleared" } } },
    },
    "/api/auth/me": {
      get: {
        tags: ["Authentication"], summary: "Get the authenticated user's profile", operationId: "getCurrentUser", security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description: "Current user",
            content: { "application/json": { schema: { type: "object", properties: { user: { type: "object", properties: { id: { type: "string" }, email: { type: "string", format: "email" }, name: { type: "string" }, role: { $ref: "#/components/schemas/UserRole" }, technicianId: { type: ["string", "null"] } } } } } } },
          },
          "401": { $ref: "#/components/responses/Unauthorized" },
        },
      },
    },
    "/api/users/{id}/role": {
      patch: {
        tags: ["Users"], summary: "Promote a reporter to technician", description: "Supervisor only. Atomically changes a REPORTER account to TECHNICIAN and creates its technician profile. Repeating the request for an existing technician is safe; other role transitions are rejected.", operationId: "promoteReporterToTechnician", security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, description: "User ID", schema: { type: "string", minLength: 1 } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["role"], additionalProperties: false, properties: { role: { type: "string", const: "TECHNICIAN" } } }, example: { role: "TECHNICIAN" } } } },
        responses: {
          "200": { description: "Role and technician profile", content: { "application/json": { schema: { type: "object", required: ["changed", "user", "technician"], properties: { changed: { type: "boolean" }, user: { type: "object", properties: { id: { type: "string" }, email: { type: "string", format: "email" }, name: { type: "string" }, role: { const: "TECHNICIAN" } } }, technician: { type: "object", properties: { id: { type: "string" }, isAvailable: { type: "boolean" } } } } }, example: { changed: true, user: { id: "usr_123", email: "reporter@example.edu", name: "Campus Reporter", role: "TECHNICIAN" }, technician: { id: "tech_123", isAvailable: true } } } } },
          "400": { $ref: "#/components/responses/BadRequest" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" }, "409": { $ref: "#/components/responses/Conflict" },
        },
      },
    },
    "/api/requests": {
      get: {
        tags: ["Requests"],
        summary: "List requests visible to the authenticated user",
        description: "Reporters see their requests, technicians see requests assigned to them, and supervisors see all requests. Query page and pageSize are coerced to integers; pageSize defaults to 20 and is capped at 100.",
        operationId: "listRequests",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "status", in: "query", schema: { $ref: "#/components/schemas/RequestStatus" } },
          { name: "priority", in: "query", schema: { $ref: "#/components/schemas/RequestPriority" } },
          { name: "building", in: "query", schema: { type: "string", maxLength: 120 } },
          { name: "search", in: "query", description: "Search title, description, building, or room across all matching pages", schema: { type: "string", maxLength: 160 } },
          { name: "technicianId", in: "query", description: "Supervisor only", schema: { type: "string" } },
          { name: "reporterId", in: "query", description: "Supervisor only", schema: { type: "string" } },
          { name: "createdFrom", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "createdTo", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "sortBy", in: "query", schema: { type: "string", enum: ["createdAt", "updatedAt", "priority", "status"], default: "createdAt" } },
          { name: "sortOrder", in: "query", schema: { type: "string", enum: ["asc", "desc"], default: "desc" } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          "200": { description: "Paginated requests", content: { "application/json": { schema: { $ref: "#/components/schemas/RequestPage" }, example: { items: [], page: 1, pageSize: 20, total: 0 } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
      post: {
        tags: ["Requests"],
        summary: "Create a maintenance request",
        description: "Available to reporters and supervisors. The reporter ID is taken from the authenticated user; clients cannot select an owner.",
        operationId: "createRequest",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "Idempotency-Key", in: "header", required: false, description: "Recommended for retry-safe queued creation.", schema: { type: "string", maxLength: 200 } }, { name: "X-Request-ID", in: "header", required: false, schema: { type: "string", maxLength: 200 } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateRequestInput" }, example: { title: "Broken classroom light", description: "The ceiling light is flickering and needs inspection.", building: "Science Hall", room: "204", priority: "MEDIUM", latitude: 35.7, longitude: 51.4, requiredSkillIds: [] } } } },
        responses: {
          "201": { description: "Created request", content: { "application/json": { schema: { $ref: "#/components/schemas/MaintenanceRequest" }, example: { id: "req_123", title: "Broken classroom light", description: "The ceiling light is flickering and needs inspection.", building: "Science Hall", room: "204", status: "OPEN", priority: "MEDIUM", version: 1, reporterId: "usr_123", assignedByUserId: null, technicianId: null, latitude: "35.7", longitude: "51.4", createdAt: "2026-11-24T06:00:00.000Z", updatedAt: "2026-11-24T06:00:00.000Z", resolvedAt: null, reporter: { id: "usr_123", name: "Campus Reporter" }, technician: null, requiredSkills: [] } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "403": { $ref: "#/components/responses/Forbidden" },
          "400": { $ref: "#/components/responses/ValidationError" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/requests/{id}": {
      get: { tags: ["Requests"], summary: "Get request details", operationId: "getRequest", security: [{ bearerAuth: [] }], parameters: [{ $ref: "#/components/parameters/RequestId" }], responses: { "200": { description: "Request with relations and repair reports", content: { "application/json": { schema: { $ref: "#/components/schemas/MaintenanceRequest" } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } },
      patch: { tags: ["Requests"], summary: "Edit an open request using optimistic concurrency", operationId: "editRequest", security: [{ bearerAuth: [] }], parameters: [{ $ref: "#/components/parameters/RequestId" }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/UpdateRequestInput" }, example: { baseVersion: 1, priority: "HIGH" } } } }, responses: { "200": { description: "Updated request" }, "400": { $ref: "#/components/responses/ValidationError" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" }, "409": { $ref: "#/components/responses/Conflict" } } },
    },
    "/api/requests/{id}/assign": {
      post: {
        tags: ["Assignment"],
        summary: "Assign or reassign to the nearest eligible technician",
        description: "Supervisor only. Open requests can be assigned and assigned requests can be reassigned. Requires a request location and a technician with all required skills, fewer than three other active jobs, and a recent accurate location. URGENT requests use configurable stricter location thresholds.",
        operationId: "assignRequest",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/RequestId" }, { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 200 } }, { name: "X-Request-ID", in: "header", required: false, schema: { type: "string", maxLength: 200 } }],
        responses: {
          "200": {
            description: "Assigned request and selection rationale",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["request", "assignment"],
                  properties: {
                    request: { $ref: "#/components/schemas/MaintenanceRequest" },
                    assignment: { type: "object", properties: { technicianId: { type: "string" }, distanceMeters: { type: "number" }, explanation: { type: "string" } } },
                  },
                },
                example: {
                  request: { id: "req_123", status: "ASSIGNED", version: 2 },
                  assignment: { technicianId: "tech_123", distanceMeters: 235, explanation: "Selected as the nearest available technician with all required skills, sufficient capacity, and a recent accurate location." },
                },
              },
            },
          },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "403": { $ref: "#/components/responses/Forbidden" },
          "404": { $ref: "#/components/responses/NotFound" },
          "409": { $ref: "#/components/responses/Conflict" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/requests/{id}/status": {
      patch: {
        tags: ["Requests"],
        summary: "Update request status with optimistic concurrency",
        description: "Reporters may cancel their own open requests; assigned technicians may start or resolve their assigned requests; supervisors may perform permitted lifecycle transitions. Provide the request version previously read as baseVersion. A stale version returns 409 with latest, latestVersion, baseVersion, and conflict metadata.",
        operationId: "updateRequestStatus",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/RequestId" }, { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 200 } }, { name: "X-Request-ID", in: "header", required: false, schema: { type: "string", maxLength: 200 } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/UpdateStatusInput" }, example: { status: "IN_PROGRESS", baseVersion: 2 } } } },
        responses: {
          "200": { description: "Updated request", content: { "application/json": { schema: { $ref: "#/components/schemas/MaintenanceRequest" }, example: { id: "req_123", title: "Broken classroom light", description: "The ceiling light is flickering and needs inspection.", building: "Science Hall", room: "204", status: "IN_PROGRESS", priority: "MEDIUM", version: 3, reporterId: "usr_123", assignedByUserId: "usr_456", technicianId: "tech_123", latitude: "35.7", longitude: "51.4", createdAt: "2026-11-24T06:00:00.000Z", updatedAt: "2026-11-24T06:15:00.000Z", resolvedAt: null, reporter: { id: "usr_123", name: "Campus Reporter" }, technician: null, requiredSkills: [] } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "403": { $ref: "#/components/responses/Forbidden" },
          "404": { $ref: "#/components/responses/NotFound" },
          "409": { $ref: "#/components/responses/Conflict" },
          "400": { $ref: "#/components/responses/BadRequest" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/requests/{id}/reports": {
      post: {
        tags: ["Reports"],
        summary: "Submit a repair report",
        description: "Technician only. The authenticated technician must be assigned to the request; author identity is taken from the token.",
        operationId: "createRepairReport",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/RequestId" }, { $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/RequestIdHeader" }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateRepairReportInput" }, example: { summary: "Replaced the faulty light ballast and confirmed the fixture works.", partsUsed: ["LED ballast"], laborMinutes: 35 } } } },
        responses: {
          "201": { description: "Repair report created", content: { "application/json": { schema: { $ref: "#/components/schemas/RepairReport" }, example: { id: "rep_123", maintenanceRequestId: "req_123", authorId: "usr_789", summary: "Replaced the faulty light ballast and confirmed the fixture works.", partsUsed: ["LED ballast"], laborMinutes: 35, createdAt: "2026-11-24T06:30:00.000Z", updatedAt: "2026-11-24T06:30:00.000Z" } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "403": { $ref: "#/components/responses/Forbidden" },
          "404": { $ref: "#/components/responses/NotFound" },
          "409": { $ref: "#/components/responses/Conflict" },
          "400": { $ref: "#/components/responses/BadRequest" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
      get: { tags: ["Reports"], summary: "List reports for a visible request", operationId: "listRepairReports", security: [{ bearerAuth: [] }], parameters: [{ $ref: "#/components/parameters/RequestId" }], responses: { "200": { description: "Reports in reverse chronological order", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/RepairReport" } } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } },
    },
    "/api/technicians": { get: { tags: ["Technicians"], summary: "List technicians", operationId: "listTechnicians", security: [{ bearerAuth: [] }], responses: { "200": { description: "Technician profiles, skills, locations and active load", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/TechnicianProfile" } } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" } } } },
    "/api/technicians/{id}": { get: { tags: ["Technicians"], summary: "Get a technician profile", operationId: "getTechnician", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Technician profile", content: { "application/json": { schema: { $ref: "#/components/schemas/TechnicianProfile" } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } } },
    "/api/technicians/{id}/availability": { patch: { tags: ["Technicians"], summary: "Set technician availability", operationId: "setTechnicianAvailability", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["isAvailable"], properties: { isAvailable: { type: "boolean" } } } } } }, responses: { "200": { description: "Availability updated" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } } },
    "/api/technicians/{id}/skills": {
      post: { tags: ["Technicians"], summary: "Add skills to a technician", description: "Supervisor only. Adds the listed skills without removing existing skills. Repeated skill IDs are ignored safely; unknown skill IDs return 422.", operationId: "addTechnicianSkills", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["skillIds"], additionalProperties: false, properties: { skillIds: { type: "array", maxItems: 50, uniqueItems: true, items: { type: "string", minLength: 1 } } } }, example: { skillIds: ["skill_electrical", "skill_hvac"] } } } }, responses: { "200": { description: "Technician profile with updated skills", content: { "application/json": { schema: { $ref: "#/components/schemas/TechnicianProfile" } } } }, "400": { $ref: "#/components/responses/ValidationError" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" }, "422": { description: "One or more skill IDs are unknown", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } } } },
      put: { tags: ["Technicians"], summary: "Replace technician skills", description: "Supervisor only. Replaces the complete skill set with the supplied IDs.", operationId: "replaceTechnicianSkills", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["skillIds"], additionalProperties: false, properties: { skillIds: { type: "array", uniqueItems: true, items: { type: "string" } } } }, example: { skillIds: ["skill_electrical"] } } } }, responses: { "200": { description: "Updated technician skills", content: { "application/json": { schema: { $ref: "#/components/schemas/TechnicianProfile" } } } }, "400": { $ref: "#/components/responses/ValidationError" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" }, "422": { description: "One or more skill IDs are unknown", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } } } },
    },
    "/api/technicians/{id}/assignments": { get: { tags: ["Technicians"], summary: "List a technician's assignments", operationId: "listTechnicianAssignments", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Assigned maintenance requests" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } } },
    "/api/technicians/{id}/telemetry": { get: { tags: ["Technicians"], summary: "List a technician's telemetry", operationId: "listTechnicianTelemetry", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Telemetry history for supervisor or owner" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" }, "404": { $ref: "#/components/responses/NotFound" } } } },
    "/api/statistics/overview": { get: { tags: ["Statistics"], summary: "Get campus maintenance statistics", operationId: "getStatisticsOverview", security: [{ bearerAuth: [] }], responses: { "200": { description: "Cached campus metrics", content: { "application/json": { schema: { $ref: "#/components/schemas/StatisticsOverview" } } } }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" } } } },
    "/api/telemetry": {
      post: {
        tags: ["Telemetry"],
        summary: "Submit technician telemetry",
        description: "Technician only. Sensor anomalies and suspicious GPS jumps are stored in telemetry history; rejected locations do not replace the latest valid location. Activity states include STATIONARY, WALKING, UNCERTAIN, IDLE, and MISSING_DATA.",
        operationId: "ingestTelemetry",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 200 } }, { name: "X-Request-ID", in: "header", required: false, schema: { type: "string", maxLength: 200 } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TelemetryInput" }, example: { latitude: 35.7, longitude: 51.4, accuracyM: 12, activityState: "AVAILABLE", batteryLevel: 86, temperatureC: 24, occurredAt: "2026-11-24T06:00:00.000Z" } } } },
        responses: {
          "201": { description: "Telemetry recorded", content: { "application/json": { schema: { $ref: "#/components/schemas/TelemetryResult" }, example: { telemetry: { id: "tel_123", receivedAt: "2026-11-24T06:00:01.000Z" }, locationAccepted: true, validationErrors: [] } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "403": { $ref: "#/components/responses/Forbidden" },
          "400": { $ref: "#/components/responses/BadRequest" },
          "500": { $ref: "#/components/responses/InternalServerError" },
        },
      },
    },
    "/api/telemetry/me": {
      get: { tags: ["Telemetry"], summary: "Get the authenticated technician's telemetry history", operationId: "getMyTelemetry", security: [{ bearerAuth: [] }], responses: { "200": { description: "Recent telemetry records" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" } } },
    },
      "/api/telemetry/batch": {
      post: { tags: ["Telemetry"], summary: "Submit a telemetry batch", description: "Technician only. Stores up to 100 events and does not update live location from rejected or historical points.", operationId: "ingestTelemetryBatch", security: [{ bearerAuth: [] }], parameters: [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 180 } }, { name: "X-Request-ID", in: "header", required: false, schema: { type: "string", maxLength: 200 } }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TelemetryBatchInput" } } } }, responses: { "201": { description: "Batch recorded" }, "400": { $ref: "#/components/responses/BadRequest" }, "401": { $ref: "#/components/responses/Unauthorized" }, "403": { $ref: "#/components/responses/Forbidden" } } },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Use the token returned by login or registration." },
    },
    parameters: {
      RequestId: { name: "id", in: "path", required: true, schema: { type: "string", minLength: 1 } },
      IdempotencyKey: { name: "Idempotency-Key", in: "header", required: true, description: "Stable unique key for safe retries; retain the same value after an uncertain response.", schema: { type: "string", minLength: 1, maxLength: 200 } },
      RequestIdHeader: { name: "X-Request-ID", in: "header", required: true, description: "Stable request correlation ID; retain it when retrying the same queued operation.", schema: { type: "string", minLength: 1, maxLength: 200 } },
    },
    responses: {
      BadRequest: { description: "Malformed JSON or failed request validation", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      Unauthorized: { description: "Missing, invalid, or expired bearer token", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      Forbidden: { description: "The authenticated role or ownership does not permit this action", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      NotFound: { description: "Resource not found", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      Conflict: { description: "Conflict, including stale version or no eligible technician", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      ValidationError: { description: "Invalid request body or query parameters", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
      InternalServerError: { description: "Unexpected server error", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } } },
    },
    schemas: {
      ApiError: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {
                oneOf: [
                  { type: "array", items: { type: "object", additionalProperties: true } },
                  { type: "object", additionalProperties: true },
                ],
              },
            },
          },
        },
      },
      UserRole: { type: "string", enum: ["REPORTER", "TECHNICIAN", "SUPERVISOR"] },
      RequestStatus: { type: "string", enum: ["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CANCELED"] },
      RequestPriority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
      RegisterInput: {
        type: "object", additionalProperties: false, required: ["email", "name", "password"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          name: { type: "string", minLength: 2, maxLength: 120 },
          password: { type: "string", format: "password", minLength: 12, maxLength: 128, description: "Must also be no more than 72 UTF-8 bytes." },
        },
      },
      LoginInput: {
        type: "object", additionalProperties: false, required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          password: { type: "string", format: "password", minLength: 1, maxLength: 128 },
        },
      },
      AuthResponse: {
        type: "object", required: ["token", "user"],
        properties: {
          token: { type: "string", description: "One-hour JWT. Send in the Authorization Bearer header." },
          user: { type: "object", required: ["id", "email", "name", "role"], properties: {
            id: { type: "string" }, email: { type: "string", format: "email" }, name: { type: "string" }, role: { $ref: "#/components/schemas/UserRole" },
          } },
        },
      },
      CreateRequestInput: {
        type: "object", additionalProperties: false, required: ["title", "description", "building", "latitude", "longitude"],
        properties: {
          title: { type: "string", minLength: 3, maxLength: 160 },
          description: { type: "string", minLength: 10, maxLength: 5000 },
          building: { type: "string", minLength: 1, maxLength: 120 },
          room: { type: "string", maxLength: 80 },
          priority: { $ref: "#/components/schemas/RequestPriority", default: "MEDIUM" },
          latitude: { type: "number", minimum: -90, maximum: 90 },
          longitude: { type: "number", minimum: -180, maximum: 180 },
          requiredSkillIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1 } },
        },
      },
      MaintenanceRequest: {
        type: "object", required: ["id", "title", "description", "building", "room", "status", "priority", "version", "reporterId", "assignedByUserId", "technicianId", "latitude", "longitude", "createdAt", "updatedAt", "resolvedAt", "reporter", "technician", "requiredSkills"],
        properties: {
          id: { type: "string" }, title: { type: "string" }, description: { type: "string" }, building: { type: "string" }, room: { type: ["string", "null"] },
          status: { $ref: "#/components/schemas/RequestStatus" }, priority: { $ref: "#/components/schemas/RequestPriority" }, version: { type: "integer" },
          reporterId: { type: "string" }, assignedByUserId: { type: ["string", "null"] }, technicianId: { type: ["string", "null"] },
          latitude: { type: ["number", "string", "null"] }, longitude: { type: ["number", "string", "null"] },
          createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" }, resolvedAt: { type: ["string", "null"], format: "date-time" },
          reporter: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
          technician: {
            oneOf: [
              { type: "null" },
              { type: "object", properties: {
                id: { type: "string" }, userId: { type: "string" }, isAvailable: { type: "boolean" },
                user: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
              } },
            ],
          },
          requiredSkills: { type: "array", items: { type: "object", properties: {
            skillId: { type: "string" }, skill: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
          } } },
        },
      },
      RequestPage: {
        type: "object", required: ["items", "page", "pageSize", "total"],
        properties: { items: { type: "array", items: { $ref: "#/components/schemas/MaintenanceRequest" } }, page: { type: "integer" }, pageSize: { type: "integer" }, total: { type: "integer" }, cache: { type: "string", enum: ["HIT", "MISS"] } },
      },
      TechnicianProfile: {
        type: "object",
        properties: {
          id: { type: "string" }, isAvailable: { type: "boolean" },
          user: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, email: { type: "string", format: "email" } } },
          skills: { type: "array", items: { type: "object", properties: { skillId: { type: "string" }, skill: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } } } } },
          location: { type: ["object", "null"], properties: { latitude: { type: "number" }, longitude: { type: "number" }, accuracyM: { type: "number" }, recordedAt: { type: "string", format: "date-time" }, activityState: { type: "string" } } },
          _count: { type: "object", properties: { assignments: { type: "integer" } } },
        },
      },
      StatisticsOverview: {
        type: "object",
        properties: {
          totalRequests: { type: "integer" }, requestsByStatus: { type: "object", additionalProperties: { type: "integer" } },
          requestsByPriority: { type: "object", additionalProperties: { type: "integer" } }, requestsByBuilding: { type: "object", additionalProperties: { type: "integer" } },
          totalOpenRequests: { type: "integer" }, totalAssignedRequests: { type: "integer" }, totalInProgressRequests: { type: "integer" }, totalResolvedRequests: { type: "integer" }, totalCanceledRequests: { type: "integer" },
          activeTechnicians: { type: "integer" }, availableTechnicians: { type: "integer" }, fullCapacityTechnicians: { type: "integer" }, techniciansAtCapacity: { type: "integer" },
          averageResolutionTimeMs: { type: ["number", "null"] }, cache: { type: "string", enum: ["HIT", "MISS"] },
        },
      },
      UpdateStatusInput: {
        type: "object", required: ["status", "baseVersion"],
        properties: {
          status: { type: "string", enum: ["IN_PROGRESS", "RESOLVED", "CANCELED"] },
          baseVersion: { type: "integer", minimum: 1 },
        },
      },
      UpdateRequestInput: {
        type: "object", additionalProperties: false, required: ["baseVersion"],
        properties: {
          baseVersion: { type: "integer", minimum: 1 },
          title: { type: "string", minLength: 3, maxLength: 160 },
          description: { type: "string", minLength: 10, maxLength: 5000 },
          building: { type: "string", minLength: 1, maxLength: 120 },
          room: { type: ["string", "null"], maxLength: 80 },
          priority: { $ref: "#/components/schemas/RequestPriority" },
          latitude: { type: ["number", "null"], minimum: -90, maximum: 90 },
          longitude: { type: ["number", "null"], minimum: -180, maximum: 180 },
          requiredSkillIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1 } },
        },
      },
      TelemetryInput: {
        type: "object", additionalProperties: false, required: ["latitude", "longitude", "accuracyM", "activityState", "occurredAt"],
        properties: {
          latitude: { type: "number", description: "Out-of-range values are retained as rejected telemetry and never update the accepted location." }, longitude: { type: "number" },
          accuracyM: { type: "number" }, activityState: { type: "string", enum: ["STATIONARY", "WALKING", "UNCERTAIN", "IDLE", "MISSING_DATA", "AVAILABLE", "ON_TASK", "OFFLINE"] },
          batteryLevel: { type: ["number", "null"], description: "Nullable. Values outside 0–100 are stored with a validation warning." },
          temperatureC: { type: ["number", "null"], description: "Nullable. Values outside -40–85 C are stored with a validation warning." },
          source: { type: "string", maxLength: 80 }, eventType: { type: "string", maxLength: 100 },
          payload: { type: "object", description: "Optional JSON payload, limited to 100 keys and 64 KB." },
          maintenanceRequestId: { type: "string" },
          occurredAt: { type: "string", format: "date-time" },
        },
      },
      TelemetryBatchInput: { type: "object", additionalProperties: false, required: ["events"], properties: { events: { type: "array", minItems: 1, maxItems: 100, items: { $ref: "#/components/schemas/TelemetryInput" } } } },
      TelemetryResult: {
        type: "object", required: ["telemetry", "locationAccepted", "validationErrors"],
        properties: {
          telemetry: { type: "object", required: ["id", "receivedAt"], properties: { id: { type: "string" }, receivedAt: { type: "string", format: "date-time" } } },
          locationAccepted: { type: "boolean" }, validationErrors: { type: "array", items: { type: "string" } },
        },
      },
      CreateRepairReportInput: {
        type: "object", additionalProperties: false, required: ["summary"],
        properties: {
          summary: { type: "string", minLength: 5, maxLength: 5000 },
          partsUsed: { type: "array", maxItems: 100, items: { type: "string", minLength: 1, maxLength: 120 } },
          laborMinutes: { type: "integer", minimum: 0, maximum: 100000 },
        },
      },
      RepairReport: {
        type: "object", required: ["id", "maintenanceRequestId", "authorId", "summary", "partsUsed", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string" }, maintenanceRequestId: { type: "string" }, authorId: { type: "string" }, summary: { type: "string" },
          partsUsed: { type: "array", items: { type: "string" } }, laborMinutes: { type: ["integer", "null"] },
          createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;
