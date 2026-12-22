import { Request, Response } from 'express';
import { getBillingProvider } from '../../integrations/billing/billingProvider.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  getSeatUsage,
  getTenantBillingState,
  getUsageToday,
  USAGE_METRICS,
  ENTITLEMENT_KEYS,
  ALL_ENTITLEMENT_KEYS,
  resolveEntitlements,
} from '../../services/billing/entitlementService.js';
import { processBillingWebhook } from '../../services/billing/billingWebhookService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

export async function listPublicPlans(_req: Request, res: Response): Promise<Response> {
  const plans = await prisma.plan.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    include: { entitlements: true },
  });
  // Note: no prices are stored or returned; pricing is not defined until a billing provider is chosen.
  return sendSuccess(res, {
    plans: plans.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      entitlements: resolveEntitlements(p),
    })),
  });
}

export async function getMySubscription(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const [state, seats, uploadsToday] = await Promise.all([
    getTenantBillingState(tenantId),
    getSeatUsage(tenantId),
    getUsageToday(tenantId, USAGE_METRICS.VIDEO_UPLOADS),
  ]);
  const n = state.entitlements.numeric;
  return sendSuccess(res, {
    subscription: {
      hasSubscription: state.hasSubscription,
      status: state.status,
      accessState: state.accessState,
      plan: state.plan,
      currentPeriodStart: state.currentPeriodStart,
      currentPeriodEnd: state.currentPeriodEnd,
      gracePeriodEnd: state.gracePeriodEnd,
      cancelAtPeriodEnd: state.cancelAtPeriodEnd,
    },
    entitlements: state.entitlements,
    usage: {
      students: { used: seats.students, limit: n[ENTITLEMENT_KEYS.MAX_STUDENTS] ?? null },
      teachers: { used: seats.teachers, limit: n[ENTITLEMENT_KEYS.MAX_TEACHERS] ?? null },
      courses: { used: seats.courses, limit: n[ENTITLEMENT_KEYS.MAX_COURSES] ?? null },
      videoAssets: { used: seats.videoAssets, limit: n[ENTITLEMENT_KEYS.MAX_VIDEO_ASSETS] ?? null },
      videoUploadsToday: {
        used: uploadsToday,
        limit: n[ENTITLEMENT_KEYS.MAX_VIDEO_UPLOADS_PER_DAY] ?? null,
      },
    },
    provider: getBillingProvider().getStatus(),
    entitlementKeys: ALL_ENTITLEMENT_KEYS,
  });
}

export async function createCheckout(req: Request, _res: Response): Promise<Response> {
  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId,
    action: 'BILLING_CHECKOUT_ATTEMPTED',
    entityType: 'TenantSubscription',
    metadata: { provider: getBillingProvider().name },
    ipAddress: req.ip,
  });
  // Both adapters throw 503 BILLING_PROVIDER_UNCONFIGURED; a real provider will return a hosted URL.
  getBillingProvider().createCheckoutSession();
  throw AppError.internal();
}

export async function receiveBillingWebhook(req: Request, res: Response): Promise<Response> {
  const result = await processBillingWebhook(
    (req as Request & { rawBody?: Buffer }).rawBody,
    req.headers as Record<string, unknown>
  );
  return sendSuccess(res, result, 200);
}
