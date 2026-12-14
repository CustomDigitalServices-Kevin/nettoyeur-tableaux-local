import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["scripts/*.generate.ts"], testTimeout: 120_000 },
});
