import { defineConfig } from "vitest/config";

// Default `npm test`: unit and PGlite-backed tests. No Docker needed.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.int.test.ts", "node_modules/**", "dist/**"],
  },
});
