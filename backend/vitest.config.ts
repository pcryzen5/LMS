import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false,
    testTimeout: 15000,
    // Phase 6: local-only mock billing adapter + metrics token for tests. Never used in production.
    env: {
      BILLING_PROVIDER: 'mock',
      BILLING_MOCK_WEBHOOK_SECRET: 'test-only-billing-secret-0123456789',
      METRICS_TOKEN: 'test-only-metrics-token-0123456789',
      // Single-IP supertest traffic would otherwise trip the per-IP limiters (limiter logic is not under test here).
      RATE_LIMIT_MAX_REQUESTS: '100000',
      AUTH_RATE_LIMIT_MAX: '1000',
    },
  },
});
