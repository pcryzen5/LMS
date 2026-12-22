import { OutboxStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  enqueueOutboxJob,
  processPendingOutboxJobs,
  registerJobHandler,
  unregisterJobHandler,
} from '../src/jobs/queueManager.js';
import { prisma } from '../src/utils/prisma.js';

describe('Phase 4: Transactional Outbox & Queue Processing (PostgreSQL)', () => {
  let tenantId: string;
  const queueName = 'test-outbox-queue';

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: {
        name: 'Outbox Test Tenant',
        slug: `outbox-test-${Date.now()}`,
        isActive: true,
      },
    });
    tenantId = tenant.id;
  });

  afterAll(async () => {
    unregisterJobHandler(queueName, 'IDEMPOTENT_JOB');
    unregisterJobHandler(queueName, 'FAILING_JOB');
    if (tenantId) {
      await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => null);
    }
  });

  it('deduplicates jobs by (tenantId, idempotencyKey) and processes exactly once', async () => {
    let executions = 0;
    registerJobHandler(queueName, 'IDEMPOTENT_JOB', async () => {
      executions += 1;
    });

    const idempotencyKey = `idem-${Date.now()}`;
    const first = await enqueueOutboxJob({
      tenantId,
      queueName,
      jobName: 'IDEMPOTENT_JOB',
      idempotencyKey,
      payload: { sample: 'first' },
      deferProcessing: true,
    });
    expect(first.deduplicated).toBe(false);

    const second = await enqueueOutboxJob({
      tenantId,
      queueName,
      jobName: 'IDEMPOTENT_JOB',
      idempotencyKey,
      payload: { sample: 'duplicate' },
      deferProcessing: true,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.job.id).toBe(first.job.id);

    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });
    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });

    expect(executions).toBe(1);

    const stored = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: first.job.id },
    });
    expect(stored.status).toBe(OutboxStatus.PROCESSED);
    expect(stored.attempts).toBe(1);
    expect(stored.processedAt).not.toBeNull();
  });

  it('applies bounded exponential backoff retries and transitions to FAILED after maxAttempts', async () => {
    let attemptsSeen = 0;
    registerJobHandler(queueName, 'FAILING_JOB', async () => {
      attemptsSeen += 1;
      throw new Error('Simulated transient worker outage');
    });

    const enqueued = await enqueueOutboxJob({
      tenantId,
      queueName,
      jobName: 'FAILING_JOB',
      idempotencyKey: `fail-${Date.now()}`,
      payload: { reason: 'retry-test' },
      maxAttempts: 3,
      deferProcessing: true,
    });

    // Attempt 1 -> stays PENDING with backoff nextRunAt
    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });
    const afterAttempt1 = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: enqueued.job.id },
    });
    expect(afterAttempt1.status).toBe(OutboxStatus.PENDING);
    expect(afterAttempt1.attempts).toBe(1);
    expect(afterAttempt1.lastError).toContain('Simulated transient worker outage');

    // Attempt 2 -> stays PENDING
    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });
    const afterAttempt2 = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: enqueued.job.id },
    });
    expect(afterAttempt2.status).toBe(OutboxStatus.PENDING);
    expect(afterAttempt2.attempts).toBe(2);

    // Attempt 3 -> reaches maxAttempts (3) and transitions to FAILED
    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });
    const afterAttempt3 = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: enqueued.job.id },
    });
    expect(afterAttempt3.status).toBe(OutboxStatus.FAILED);
    expect(afterAttempt3.attempts).toBe(3);

    // Subsequent drains must not retry a FAILED dead-letter job
    await processPendingOutboxJobs({ tenantId, ignoreSchedule: true });
    expect(attemptsSeen).toBe(3);
  });
});
