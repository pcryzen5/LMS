/**
 * Standalone background worker: drains due PostgreSQL outbox jobs (retries, backoff) without serving HTTP.
 * Run alongside the API: `npm run start:worker --workspace=backend`.
 * Job claiming is atomic (PENDING -> PROCESSING via updateMany), so multiple workers are safe.
 */
import { config } from './config/index.js';
import { registerPhase4JobHandlers } from './jobs/handlers.js';
import { closeQueues, processPendingOutboxJobs } from './jobs/queueManager.js';
import { logger } from './utils/logger.js';
import { disconnectPrisma } from './utils/prisma.js';

registerPhase4JobHandlers();

let stopping = false;
let running: Promise<unknown> = Promise.resolve();

async function tick(): Promise<void> {
  try {
    const jobs = await processPendingOutboxJobs({ limit: 50 });
    if (jobs.length > 0) logger.info('Worker processed outbox jobs', { count: jobs.length });
  } catch (err) {
    logger.error('Worker tick failed', { message: err instanceof Error ? err.message : String(err) });
  }
}

const timer = setInterval(() => {
  if (stopping) return;
  running = tick();
}, config.WORKER_POLL_INTERVAL_MS);

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info(`Worker received ${signal}; finishing current batch...`);
  clearInterval(timer);
  const force = setTimeout(() => process.exit(1), config.SHUTDOWN_TIMEOUT_MS);
  force.unref();
  await running.catch(() => null);
  await closeQueues().catch(() => null);
  await disconnectPrisma().catch(() => null);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

logger.info('Outbox worker started', { pollIntervalMs: config.WORKER_POLL_INTERVAL_MS });
