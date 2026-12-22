import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();

// Load root .env.local -> root .env -> backend .env -> cwd .env (existing process.env always wins)
dotenv.config({ path: path.resolve(currentDir, '../../../.env.local') });
dotenv.config({ path: path.resolve(currentDir, '../../../.env') });
dotenv.config({ path: path.resolve(currentDir, '../../.env') });
dotenv.config();

// Derive unpooled URL from pooled Neon URL if not explicitly provided (Prisma directUrl)
if (!process.env.DATABASE_URL_UNPOOLED && process.env.DATABASE_URL) {
  process.env.DATABASE_URL_UNPOOLED = process.env.DATABASE_URL.replace('-pooler.', '.');
}

const optionalNonEmptyString = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().optional()
);

const optionalUrlString = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().url().optional()
);

const configSchema = z.object({
  PORT: z.coerce.number().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  API_PREFIX: z.string().default('/api/v1'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_UNPOOLED: optionalNonEmptyString,
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters long'),
  SESSION_COOKIE_NAME: z.string().default('lp_sid'),
  SESSION_MAX_AGE_MS: z.coerce.number().default(7 * 24 * 60 * 60 * 1000), // 7 days
  EMAIL_PROVIDER: z.enum(['console', 'test']).default('console'),
  CLOUDFLARE_WEBHOOK_TTL_SECONDS: z.coerce.number().default(300), // 5 minutes replay window
  CLOUDFLARE_WEBHOOK_MAX_SKEW_SECONDS: z.coerce.number().default(60), // allow clock skew

  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000), // 15 mins
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().default(20),

  // Phase 4: Coding Sandbox, Queues, and Private Attachment Storage
  CODE_EXECUTION_ENABLED: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val) => val === true || val === 'true'),
  CODE_EXECUTION_PROVIDER: z.enum(['disabled', 'external_sandbox']).default('disabled'),
  CODE_SANDBOX_URL: optionalUrlString,
  QUEUE_DRIVER: z.enum(['auto', 'bullmq', 'local']).default('auto'),
  QUEUE_REDIS_URL: optionalNonEmptyString,
  CACHE_REDIS_URL: optionalNonEmptyString,
  QUEUE_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  QUEUE_BACKOFF_MS: z.coerce.number().int().min(50).default(200),
  PRIVATE_STORAGE_DIR: z.string().default('.private_storage'),

  // Phase 5: AI Tutor Provider Adapter (server-side only; unconfigured by default)
  AI_PROVIDER: z.enum(['unconfigured', 'openai_compatible', 'neon_ai_gateway']).default('unconfigured'),
  AI_API_KEY: optionalNonEmptyString,
  AI_BASE_URL: optionalUrlString,
  AI_MODEL: optionalNonEmptyString,
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  AI_DAILY_USER_LIMIT: z.coerce.number().int().min(1).max(1000).default(25),
  AI_DAILY_TENANT_LIMIT: z.coerce.number().int().min(1).max(50000).default(500),

  // Neon Services (populated via `neon deploy` / `neon env pull`)
  NEON_AI_GATEWAY_BASE_URL: optionalUrlString,
  NEON_AI_GATEWAY_TOKEN: optionalNonEmptyString,
  NEON_AI_GATEWAY_MODEL: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().default('gpt-5-mini')
  ),
  NEON_BRANCH: optionalNonEmptyString,
  NEON_BRANCH_ID: optionalNonEmptyString,
  NEON_FUNCTION_HOST_SUFFIX: optionalNonEmptyString,
  NEON_FUNCTION_SHARED_SECRET: optionalNonEmptyString,
  NEON_REALTIME_URL: optionalUrlString,
  NEON_REALTIME_SECRET: optionalNonEmptyString,

  // Class 5 media delivery (optional GitHub Raw source with local fallback)
  CLASS5_MEDIA_GITHUB_BASE_URL: optionalUrlString,
  CLASS5_MEDIA_GITHUB_TOKEN: optionalNonEmptyString,

  // Phase 6: Billing (provider-neutral; no live payment gateway is selected)
  BILLING_PROVIDER: z.enum(['unconfigured', 'mock']).default('unconfigured'),
  BILLING_MOCK_WEBHOOK_SECRET: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().min(16, 'BILLING_MOCK_WEBHOOK_SECRET must be at least 16 characters').optional()
  ),
  BILLING_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  BILLING_DEFAULT_TRIAL_PLAN_SLUG: z.string().default('trial'),
  BILLING_TRIAL_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(90).default(7),

  // Phase 6: Observability & lifecycle
  METRICS_TOKEN: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().min(16, 'METRICS_TOKEN must be at least 16 characters').optional()
  ),
  READINESS_TIMEOUT_MS: z.coerce.number().int().min(200).max(10000).default(1500),
  OUTBOX_BACKLOG_WARN_AGE_SECONDS: z.coerce.number().int().min(10).default(300),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(2000),
});

const parsed = configSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Configuration validation failed:');
  parsed.error.issues.forEach((err) => {
    console.error(`  - ${err.path.join('.')}: ${err.message}`);
  });
  throw new Error('Invalid application configuration');
}

if (
  parsed.data.CODE_EXECUTION_ENABLED &&
  (parsed.data.CODE_EXECUTION_PROVIDER === 'disabled' || !parsed.data.CODE_SANDBOX_URL)
) {
  throw new Error(
    'Unsafe configuration: CODE_EXECUTION_ENABLED=true requires CODE_EXECUTION_PROVIDER=external_sandbox and a valid CODE_SANDBOX_URL.'
  );
}

if (parsed.data.BILLING_PROVIDER === 'mock') {
  if (parsed.data.NODE_ENV === 'production') {
    throw new Error(
      'Unsafe configuration: BILLING_PROVIDER=mock is a local development/test adapter and is refused in production.'
    );
  }
  if (!parsed.data.BILLING_MOCK_WEBHOOK_SECRET) {
    throw new Error('BILLING_PROVIDER=mock requires BILLING_MOCK_WEBHOOK_SECRET.');
  }
}

export const config = parsed.data;
export type Config = z.infer<typeof configSchema>;
