import { createApp } from './app.js';
import { config } from './config/index.js';
import { closeQueues } from './jobs/queueManager.js';
import { beginShutdown } from './utils/lifecycle.js';
import { logger } from './utils/logger.js';
import { disconnectPrisma } from './utils/prisma.js';

const app = createApp();

const server = app.listen(config.PORT, () => {
  logger.info(`Server started on port ${config.PORT} [${config.NODE_ENV}]`);
  logger.info(`Liveness: ${config.API_PREFIX}/health  Readiness: ${config.API_PREFIX}/ready`);
});

let shuttingDown = false;

async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  // 1. Flip readiness to 503 first so the load balancer stops routing new requests.
  beginShutdown();
  logger.info(`Received ${signal}. Draining and shutting down...`);

  // 2. Hard deadline in case connections never drain.
  const forceTimer = setTimeout(() => {
    logger.error('Forceful shutdown: drain timeout exceeded.');
    process.exit(1);
  }, config.SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  // 3. Stop accepting connections; idle keep-alive connections are closed, in-flight requests finish.
  server.close(async (err) => {
    if (err) logger.warn('HTTP server close reported an error', { message: err.message });
    logger.info('HTTP server closed.');
    try {
      await closeQueues();
      await disconnectPrisma();
      logger.info('Queues and database connections closed.');
      process.exit(0);
    } catch (e) {
      logger.error('Error during shutdown cleanup', { message: e instanceof Error ? e.message : String(e) });
      process.exit(1);
    }
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    message: reason instanceof Error ? reason.message : String(reason),
  });
});
