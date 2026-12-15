import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": import.meta.dirname },
  },
  test: {
    // pnpm test:coverage; floors in scripts/coverage-floors.json
    coverage: {
      exclude: ["lib/testing/**", "**/*.test.ts"],
      include: ["lib/**/*.{ts,tsx}"],
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
    },
    environment: "node",
    exclude: ["**/node_modules/**", "**/.next/**", "**/.agents/**"],
    include: ["**/*.test.ts"],
  },
});
