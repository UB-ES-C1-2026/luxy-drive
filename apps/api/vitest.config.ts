import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            AUTH_PEPPER: "test-pepper-not-a-real-secret-000000",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
      // El runtime de Workers no admite coverage nativo de V8: se instrumenta con Istanbul.
      coverage: {
        provider: "istanbul" as const,
        include: ["src/**"],
        reporter: ["text", "json-summary", "html"],
        // Suelo de calidad (TR-012). Medido en staging al empezar el Sprint 3: 93 % sentencias,
        // 88 % ramas, 100 % funciones, 95 % líneas. Solo se mueve hacia arriba.
        thresholds: { statements: 90, branches: 85, functions: 95, lines: 90 },
      },
    },
  };
});
