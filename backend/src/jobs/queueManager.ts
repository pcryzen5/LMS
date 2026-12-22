import { OutboxJob, OutboxStatus, Prisma } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import net from 'net';
import { config } from '../config/index.js';
import { outboxJobsTotal } from '../telemetry/metrics.js';
import { withSpan } from '../telemetry/tracing.js';
import { logger } from '../utils/logger.js';
import { prisma } from '../utils/prisma.js';
import { getCorrelationId, runWithContext } from '../utils/requestContext.js';

export interface OutboxJobContext {
  id: string;
  tenantId: string;
  queueName: string;
  jobName: string;
  idempotencyKey: string;
  attempt: number;
  payload: Record<string, unknown>;
}

export type OutboxJobHandler = (ctx: OutboxJobContext) => Promise<void>;

export interface EnqueueOutboxOptions {
  tx?: Prisma.TransactionClient;
  tenantId: string;
  queueName: string;
  jobName: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  deferProcessing?: boolean;
}

export interface EnqueueResult {
  job: OutboxJob;
  deduplicated: boolean;
}

const handlerRegistry = new Map<string, OutboxJobHandler>();
const bullQueues = new Map<string, Queue>();
const bullWorkers = new Map<string, Worker>();
let activeDriver: 'bullmq' | 'local' = 'local';
let drainScheduled = false;
let activeDrainPromise: Promise<OutboxJob[]> | null = null;

function handlerKey(queueName: string, jobName: string): string {
  return `${queueName}::${jobName}`;
}

export function registerJobHandler(
  queueName: string,
  jobName: string,
  handler: OutboxJobHandler
): void {
  handlerRegistry.set(handlerKey(queueName, jobName), handler);
}

export function unregisterJobHandler(queueName: string, jobName: string): void {
  handlerRegistry.delete(handlerKey(queueName, jobName));
}

function parseRedisConnectionOptions(redisUrl: string): { host: string; port: number; password?: string } {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
  };
}

async function isRedisReachable(redisUrl: string): Promise<boolean> {
  try {
    const { host, port } = parseRedisConnectionOptions(redisUrl);
    return await new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, 300);

      socket.once('connect', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      });

      socket.once('error', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(false);
      });
    });
  } catch {
    return false;
  }
}

async function resolveQueueDriver(): Promise<'bullmq' | 'local'> {
  if (config.QUEUE_DRIVER === 'local' || !config.QUEUE_REDIS_URL) {
    activeDriver = 'local';
    return 'local';
  }

  if (config.QUEUE_DRIVER === 'bullmq') {
    activeDriver = 'bullmq';
    return 'bullmq';
  }

  const reachable = await isRedisReachable(config.QUEUE_REDIS_URL);
  activeDriver = reachable ? 'bullmq' : 'local';
  return activeDriver;
}

function ensureBullQueueAndWorker(queueName: string): Queue | null {
  if (!config.QUEUE_REDIS_URL) return null;

  const existingQueue = bullQueues.get(queueName);
  if (existingQueue) return existingQueue;

  const conn = {
    ...parseRedisConnectionOptions(config.QUEUE_REDIS_URL),
    maxRetriesPerRequest: null,
  };

  const queue = new Queue(queueName, { connection: conn });
  const worker = new Worker(
    queueName,
    async (bullJob) => {
      const data = bullJob.data as { outboxJobId: string };
      await executeOutboxJobById(data.outboxJobId);
    },
    {
      connection: conn,
      concurrency: 5,
    }
  );

  worker.on('error', (err) => {
    logger.warn('BullMQ worker error', { queueName, message: err.message });
  });

  bullQueues.set(queueName, queue);
  bullWorkers.set(queueName, worker);
  return queue;
}

export async function executeOutboxJobById(outboxJobId: string): Promise<OutboxJob | null> {
  const job = await prisma.outboxJob.findUnique({
    where: { id: outboxJobId },
  });

  if (!job || job.status === OutboxStatus.PROCESSED || job.status === OutboxStatus.FAILED) {
    return job;
  }

  // Re-verify tenant existence and active state before executing background work
  const tenant = await prisma.tenant.findUnique({
    where: { id: job.tenantId },
    select: { id: true, isActive: true },
  });

  if (!tenant || !tenant.isActive) {
    return prisma.outboxJob.update({
      where: { id: job.id },
      data: {
        status: OutboxStatus.FAILED,
        lastError: 'Target tenant is inactive or missing',
      },
    });
  }

  const claimed = await prisma.outboxJob.updateMany({
    where: {
      id: job.id,
      status: OutboxStatus.PENDING,
    },
    data: {
      status: OutboxStatus.PROCESSING,
    },
  });

  if (claimed.count === 0) {
    return prisma.outboxJob.findUnique({ where: { id: job.id } });
  }

  const nextAttempt = job.attempts + 1;
  const handler = handlerRegistry.get(handlerKey(job.queueName, job.jobName));

  try {
    if (!handler) {
      throw new Error(`No handler registered for ${job.queueName}::${job.jobName}`);
    }

    const jobPayload = (job.payload as Record<string, unknown>) || {};
    const correlationId =
      typeof jobPayload._correlationId === 'string' ? jobPayload._correlationId : `outbox-${job.id}`;
    await runWithContext({ requestId: correlationId, tenantId: job.tenantId }, () =>
      withSpan('outbox.job', { 'outbox.queue': job.queueName, 'outbox.job': job.jobName }, () =>
        handler({
          id: job.id,
          tenantId: job.tenantId,
          queueName: job.queueName,
          jobName: job.jobName,
          idempotencyKey: job.idempotencyKey,
          attempt: nextAttempt,
          payload: jobPayload,
        })
      )
    );
    outboxJobsTotal.inc({ outcome: 'success' });

    return await prisma.outboxJob.update({
      where: { id: job.id },
      data: {
        status: OutboxStatus.PROCESSED,
        attempts: nextAttempt,
        lastError: null,
        processedAt: new Date(),
      },
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message.slice(0, 500) : 'Unknown job error';
    outboxJobsTotal.inc({ outcome: 'failure' });
    const exhausted = nextAttempt >= job.maxAttempts;
    const backoffDelayMs = config.QUEUE_BACKOFF_MS * Math.pow(2, Math.max(0, nextAttempt - 1));

    logger.warn('Outbox job execution failed', {
      jobId: job.id,
      queueName: job.queueName,
      jobName: job.jobName,
      attempt: nextAttempt,
      maxAttempts: job.maxAttempts,
      exhausted,
      error: errorMessage,
    });

    return await prisma.outboxJob.update({
      where: { id: job.id },
      data: {
        status: exhausted ? OutboxStatus.FAILED : OutboxStatus.PENDING,
        attempts: nextAttempt,
        lastError: errorMessage,
        nextRunAt: exhausted ? job.nextRunAt : new Date(Date.now() + backoffDelayMs),
      },
    });
  }
}

async function drainPendingOutboxOnce(
  options: { ignoreSchedule?: boolean; limit?: number; tenantId?: string } = {}
): Promise<OutboxJob[]> {
  const { ignoreSchedule = false, limit = 25, tenantId } = options;

  const jobs = await prisma.outboxJob.findMany({
    where: {
      status: OutboxStatus.PENDING,
      ...(tenantId ? { tenantId } : {}),
      ...(ignoreSchedule ? {} : { nextRunAt: { lte: new Date() } }),
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  const results: OutboxJob[] = [];
  for (const job of jobs) {
    const updated = await executeOutboxJobById(job.id);
    if (updated) {
      results.push(updated);
    }
  }
  return results;
}

export async function processPendingOutboxJobs(
  options: { ignoreSchedule?: boolean; limit?: number; tenantId?: string } = {}
): Promise<OutboxJob[]> {
  while (activeDrainPromise) {
    await activeDrainPromise.catch(() => []);
  }

  const currentPromise = drainPendingOutboxOnce(options);
  activeDrainPromise = currentPromise;
  try {
    return await currentPromise;
  } finally {
    if (activeDrainPromise === currentPromise) {
      activeDrainPromise = null;
    }
  }
}

export function scheduleOutboxDrain(): void {
  if (drainScheduled) return;
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    void processPendingOutboxJobs().catch((err) => {
      logger.error('Background outbox drain error', {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  });
}

export async function enqueueOutboxJob(options: EnqueueOutboxOptions): Promise<EnqueueResult> {
  const client = options.tx ?? prisma;
  const maxAttempts = options.maxAttempts ?? config.QUEUE_MAX_ATTEMPTS;

  const existing = await client.outboxJob.findUnique({
    where: {
      tenantId_idempotencyKey: {
        tenantId: options.tenantId,
        idempotencyKey: options.idempotencyKey,
      },
    },
  });

  if (existing) {
    return { job: existing, deduplicated: true };
  }

  let created: OutboxJob;
  try {
    created = await client.outboxJob.create({
      data: {
        tenantId: options.tenantId,
        queueName: options.queueName,
        jobName: options.jobName,
        idempotencyKey: options.idempotencyKey,
        payload: ((): Prisma.InputJsonValue => {
          const cid = getCorrelationId();
          return (cid && !('_correlationId' in options.payload)
            ? { ...options.payload, _correlationId: cid }
            : options.payload) as Prisma.InputJsonValue;
        })(),
        status: OutboxStatus.PENDING,
        maxAttempts,
      },
    });
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: unknown }).code === 'P2002'
    ) {
      const concurrent = await client.outboxJob.findUnique({
        where: {
          tenantId_idempotencyKey: {
            tenantId: options.tenantId,
            idempotencyKey: options.idempotencyKey,
          },
        },
      });
      if (concurrent) {
        return { job: concurrent, deduplicated: true };
      }
    }
    throw err;
  }

  if (!options.tx && !options.deferProcessing) {
    const driver = await resolveQueueDriver();
    if (driver === 'bullmq') {
      const queue = ensureBullQueueAndWorker(options.queueName);
      if (queue) {
        const safeBullJobId = `${options.tenantId}-${options.idempotencyKey}`.replace(/:/g, '-');
        await queue.add(
          options.jobName,
          { outboxJobId: created.id },
          {
            jobId: safeBullJobId,
            attempts: maxAttempts,
            backoff: {
              type: 'exponential',
              delay: config.QUEUE_BACKOFF_MS,
            },
            removeOnComplete: 100,
            removeOnFail: 200,
          }
        );
        return { job: created, deduplicated: false };
      }
    }

    scheduleOutboxDrain();
  }

  return { job: created, deduplicated: false };
}

export function getQueueBackendStatus(): {
  driver: 'bullmq' | 'local';
  redisConfigured: boolean;
  registeredHandlers: string[];
} {
  return {
    driver: activeDriver,
    redisConfigured: Boolean(config.QUEUE_REDIS_URL),
    registeredHandlers: Array.from(handlerRegistry.keys()),
  };
}

export async function closeQueues(): Promise<void> {
  await Promise.all([
    ...Array.from(bullWorkers.values()).map((w) => w.close().catch(() => null)),
    ...Array.from(bullQueues.values()).map((q) => q.close().catch(() => null)),
  ]);
  bullWorkers.clear();
  bullQueues.clear();
}
