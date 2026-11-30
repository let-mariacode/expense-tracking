import { defineConfig } from "vitest/config";

// `npm run test:integration`: tests against the docker-compose PostgreSQL and
// Redis (see docs/phase-0-foundations.md). Files run one at a time because
// they share one test database.
export default defineConfig({
  test: {
    include: ["src/**/*.int.test.ts"],
    globalSetup: ["src/test/integration/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
