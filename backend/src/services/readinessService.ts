import { OutboxStatus } from '@prisma/client';
import net from 'net';
import { config } from '../config/index.js';
import { getQueueBackendStatus } from '../jobs/queueManager.js';
import { isShuttingDown } from '../utils/lifecycle.js';
import { prisma } from '../utils/prisma.js';

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

/** Minimal Redis PING over RESP inline commands (no extra dependency). Never returns connection details. */
export async function pingRedis(redisUrl: string, timeoutMs: number): Promise<boolean> {
  const url = new URL(redisUrl);
  const host = url.hostname || '127.0.0.1';
  const port = url.port ? Number(url.port) : 6379;
  const password = url.password ? decodeURIComponent(url.password) : undefined;
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    let buf = '';
    const done = (ok: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.once('error', () => done(false));
    socket.on('data', (d) => {
      buf += d.toString('utf8');
      if (buf.includes('+PONG')) done(true);
      else if (buf.includes('-')) done(false);
    });
    socket.once('connect', () => {
      if (password) socket.write(`AUTH ${password.replace(/[\r\n]/g, '')}\r\n`);
      socket.write('PING\r\n');
    });
  });
}

export interface ReadinessReport {
  ready: boolean;
  status: 'ready' | 'not_ready' | 'shutting_down';
  timestamp: string;
  checks: {
    database: 'up' | 'down';
    redis: 'up' | 'down' | 'not_configured';
    queue: { driver: 'bullmq' | 'local'; redisConfigured: boolean };
    outbox: { overduePending: number | null; failed: number | null; degraded: boolean };
  };
}

export async function getReadiness(): Promise<ReadinessReport> {
  const timeout = config.READINESS_TIMEOUT_MS;
  let database: 'up' | 'down' = 'down';
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, timeout);
    database = 'up';
  } catch {
    database = 'down';
  }

  const redisUrl = config.QUEUE_REDIS_URL ?? config.CACHE_REDIS_URL;
  let redis: 'up' | 'down' | 'not_configured' = 'not_configured';
  if (redisUrl) {
    try {
      redis = (await pingRedis(redisUrl, timeout)) ? 'up' : 'down';
    } catch {
      redis = 'down';
    }
  }

  let overduePending: number | null = null;
  let failed: number | null = null;
  if (database === 'up') {
    try {
      const cutoff = new Date(Date.now() - config.OUTBOX_BACKLOG_WARN_AGE_SECONDS * 1000);
      [overduePending, failed] = await withTimeout(
        Promise.all([
          prisma.outboxJob.count({ where: { status: OutboxStatus.PENDING, nextRunAt: { lt: cutoff } } }),
          prisma.outboxJob.count({ where: { status: OutboxStatus.FAILED } }),
        ]),
        timeout
      );
    } catch {
      overduePending = null;
      failed = null;
    }
  }

  const q = getQueueBackendStatus();
  const shuttingDown = isShuttingDown();
  // Readiness fails only on hard dependencies: DB, and Redis when it is configured. Outbox backlog is degraded-only.
  const ready = !shuttingDown && database === 'up' && redis !== 'down';
  return {
    ready,
    status: shuttingDown ? 'shutting_down' : ready ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    checks: {
      database,
      redis,
      queue: { driver: q.driver, redisConfigured: q.redisConfigured },
      outbox: {
        overduePending,
        failed,
        degraded: (overduePending ?? 0) > 0,
      },
    },
  };
}
