import { Prisma } from '@prisma/client';
import { config } from '../../config/index.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';

/**
 * Resolve the configured active trial plan ID outside an open transaction
 * to minimize interactive transaction duration against remote databases.
 */
export async function findActiveTrialPlanId(): Promise<string | null> {
  const plan = await prisma.plan.findFirst({
    where: { slug: config.BILLING_DEFAULT_TRIAL_PLAN_SLUG, isActive: true },
    select: { id: true },
  });
  return plan?.id ?? null;
}

/**
 * Give a newly created tenant a trial subscription on the configured trial plan.
 * Pass `preloadedPlanId` (including `null`) to skip the lookup inside the transaction.
 * If the trial plan does not exist (not seeded) no subscription is created and the tenant is read-only
 * until a platform administrator assigns a plan. This is logged so it is never silent.
 */
export async function startTrialSubscription(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preloadedPlanId?: string | null
): Promise<boolean> {
  const planId =
    preloadedPlanId !== undefined
      ? preloadedPlanId
      : (
          await tx.plan.findFirst({
            where: { slug: config.BILLING_DEFAULT_TRIAL_PLAN_SLUG, isActive: true },
            select: { id: true },
          })
        )?.id ?? null;

  if (!planId) {
    logger.warn('Trial plan not found; tenant created without a subscription', {
      tenantId,
      planSlug: config.BILLING_DEFAULT_TRIAL_PLAN_SLUG,
    });
    return false;
  }
  const now = new Date();
  await tx.tenantSubscription.create({
    data: {
      tenantId,
      planId,
      status: 'TRIALING',
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + config.BILLING_TRIAL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return true;
}
