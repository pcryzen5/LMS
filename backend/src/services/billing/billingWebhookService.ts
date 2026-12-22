import { BillingEventStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { config } from '../../config/index.js';
import { getBillingProvider, NormalizedBillingEvent } from '../../integrations/billing/billingProvider.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';
import { createAuditEvent } from '../auditService.js';

export interface WebhookResult {
  eventId: string;
  duplicate: boolean;
  status: BillingEventStatus;
  note?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/** Compute the subscription changes implied by an event. Returns null when nothing should change. */
async function applyEvent(
  tx: Prisma.TransactionClient,
  event: NormalizedBillingEvent
): Promise<{ status: BillingEventStatus; note?: string }> {
  const tenant = await tx.tenant.findUnique({ where: { id: event.tenantId }, select: { id: true } });
  if (!tenant) {
    return { status: BillingEventStatus.IGNORED, note: 'Unknown tenant' };
  }

  const existing = await tx.tenantSubscription.findUnique({ where: { tenantId: tenant.id } });

  // Out-of-order / stale delivery protection
  if (existing?.lastBillingEventAt && event.occurredAt.getTime() <= existing.lastBillingEventAt.getTime()) {
    return { status: BillingEventStatus.IGNORED, note: 'Stale event (older than last applied event)' };
  }

  let planId = existing?.planId;
  if (event.planSlug) {
    const plan = await tx.plan.findUnique({ where: { slug: event.planSlug } });
    if (!plan || !plan.isActive) {
      throw AppError.badRequest(`Unknown or inactive plan: ${event.planSlug}`);
    }
    planId = plan.id;
  }

  const data: Prisma.TenantSubscriptionUncheckedUpdateInput = {
    lastBillingEventAt: event.occurredAt,
    provider: getBillingProvider().name,
  };
  if (event.providerCustomerId) data.providerCustomerId = event.providerCustomerId;
  if (event.providerSubscriptionId) data.providerSubscriptionId = event.providerSubscriptionId;
  if (planId) data.planId = planId;

  switch (event.type) {
    case 'invoice.payment_failed': {
      data.status = SubscriptionStatus.PAST_DUE;
      data.gracePeriodEnd =
        event.gracePeriodEnd ?? new Date(event.occurredAt.getTime() + config.BILLING_GRACE_DAYS * DAY_MS);
      break;
    }
    case 'invoice.paid': {
      data.status = SubscriptionStatus.ACTIVE;
      data.gracePeriodEnd = null;
      if (event.currentPeriodEnd) data.currentPeriodEnd = event.currentPeriodEnd;
      break;
    }
    case 'subscription.canceled': {
      data.status = SubscriptionStatus.CANCELED;
      data.canceledAt = event.occurredAt;
      if (event.currentPeriodEnd) data.currentPeriodEnd = event.currentPeriodEnd;
      break;
    }
    case 'subscription.updated': {
      if (event.status) data.status = event.status as SubscriptionStatus;
      if (event.currentPeriodEnd) data.currentPeriodEnd = event.currentPeriodEnd;
      if (event.gracePeriodEnd !== undefined) data.gracePeriodEnd = event.gracePeriodEnd;
      if (event.cancelAtPeriodEnd !== undefined) data.cancelAtPeriodEnd = event.cancelAtPeriodEnd;
      break;
    }
  }

  if (existing) {
    await tx.tenantSubscription.update({ where: { tenantId: tenant.id }, data });
  } else {
    if (!planId || !event.currentPeriodEnd) {
      throw AppError.badRequest('Cannot create a subscription without planSlug and currentPeriodEnd');
    }
    await tx.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId,
        status: (event.status as SubscriptionStatus | undefined) ?? SubscriptionStatus.ACTIVE,
        currentPeriodEnd: event.currentPeriodEnd,
        gracePeriodEnd: event.gracePeriodEnd ?? null,
        lastBillingEventAt: event.occurredAt,
        provider: getBillingProvider().name,
        providerCustomerId: event.providerCustomerId ?? null,
        providerSubscriptionId: event.providerSubscriptionId ?? null,
      },
    });
  }

  return { status: BillingEventStatus.PROCESSED };
}

/**
 * Verify, deduplicate and apply a billing webhook.
 *  - Signature/timestamp verification is delegated to the configured provider (raw body required).
 *  - (provider, eventId) is unique: PROCESSED/IGNORED events are never re-applied;
 *    FAILED events may be retried by the provider; in-flight RECEIVED events are reported as duplicates.
 */
export async function processBillingWebhook(
  rawBody: Buffer | undefined,
  headers: Record<string, unknown>
): Promise<WebhookResult> {
  const provider = getBillingProvider();
  const event = provider.verifyAndParseWebhook(rawBody, headers);

  let ledgerId: string;
  try {
    const row = await prisma.billingWebhookEvent.create({
      data: {
        provider: provider.name,
        eventId: event.eventId,
        eventType: event.type,
        tenantId: event.tenantId,
        payload: event.raw as Prisma.InputJsonValue,
        status: BillingEventStatus.RECEIVED,
      },
    });
    ledgerId = row.id;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const prior = await prisma.billingWebhookEvent.findUnique({
      where: { provider_eventId: { provider: provider.name, eventId: event.eventId } },
    });
    if (!prior) throw err;
    if (prior.status !== BillingEventStatus.FAILED) {
      return { eventId: event.eventId, duplicate: true, status: prior.status };
    }
    // Retry of a previously failed event: claim it atomically.
    const claimed = await prisma.billingWebhookEvent.updateMany({
      where: { id: prior.id, status: BillingEventStatus.FAILED },
      data: { status: BillingEventStatus.RECEIVED, error: null },
    });
    if (claimed.count === 0) {
      return { eventId: event.eventId, duplicate: true, status: BillingEventStatus.RECEIVED };
    }
    ledgerId = prior.id;
  }

  try {
    const outcome = await prisma.$transaction((tx) => applyEvent(tx, event));
    await prisma.billingWebhookEvent.update({
      where: { id: ledgerId },
      data: { status: outcome.status, error: outcome.note ?? null, processedAt: new Date() },
    });
    if (outcome.status === BillingEventStatus.PROCESSED) {
      await createAuditEvent({
        tenantId: event.tenantId,
        action: 'BILLING_WEBHOOK_APPLIED',
        entityType: 'TenantSubscription',
        metadata: { eventId: event.eventId, type: event.type, provider: provider.name },
      });
    }
    return { eventId: event.eventId, duplicate: false, status: outcome.status, note: outcome.note };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 500) : 'Unknown error';
    await prisma.billingWebhookEvent
      .update({ where: { id: ledgerId }, data: { status: BillingEventStatus.FAILED, error: message } })
      .catch(() => null);
    logger.warn('Billing webhook processing failed', { eventId: event.eventId, message });
    throw err;
  }
}
