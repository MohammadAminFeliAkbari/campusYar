import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "server-only": path.resolve(import.meta.dirname, "src/test/server-only.ts"),
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts", "apps/technician-client/**/*.test.ts"], exclude: ["**/node_modules/**", "**/.next/**"], setupFiles: ["src/test/setup.ts"] },
});
