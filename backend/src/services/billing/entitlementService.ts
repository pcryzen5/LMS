import { Prisma, SubscriptionStatus, TenantRole } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';

/**
 * Entitlement keys. Numeric keys use PlanEntitlement.limitValue (null = unlimited);
 * boolean feature keys use PlanEntitlement.enabled.
 */
export const ENTITLEMENT_KEYS = {
  MAX_STUDENTS: 'max_students',
  MAX_TEACHERS: 'max_teachers',
  MAX_COURSES: 'max_courses',
  MAX_VIDEO_ASSETS: 'max_video_assets',
  MAX_VIDEO_UPLOADS_PER_DAY: 'max_video_uploads_per_day',
  FEATURE_AI_TUTOR: 'feature_ai_tutor',
  FEATURE_CODING_LABS: 'feature_coding_labs',
} as const;

export type EntitlementKey = (typeof ENTITLEMENT_KEYS)[keyof typeof ENTITLEMENT_KEYS];

export const NUMERIC_ENTITLEMENT_KEYS: EntitlementKey[] = [
  ENTITLEMENT_KEYS.MAX_STUDENTS,
  ENTITLEMENT_KEYS.MAX_TEACHERS,
  ENTITLEMENT_KEYS.MAX_COURSES,
  ENTITLEMENT_KEYS.MAX_VIDEO_ASSETS,
  ENTITLEMENT_KEYS.MAX_VIDEO_UPLOADS_PER_DAY,
];
export const FEATURE_ENTITLEMENT_KEYS: EntitlementKey[] = [
  ENTITLEMENT_KEYS.FEATURE_AI_TUTOR,
  ENTITLEMENT_KEYS.FEATURE_CODING_LABS,
];
export const ALL_ENTITLEMENT_KEYS: EntitlementKey[] = [
  ...NUMERIC_ENTITLEMENT_KEYS,
  ...FEATURE_ENTITLEMENT_KEYS,
];

export const USAGE_METRICS = {
  VIDEO_UPLOADS: 'video_uploads',
} as const;

/**
 * FULL      – all plan-permitted writes allowed.
 * GRACE     – payment failed but inside the grace window; writes still allowed (UI shows warning).
 * READ_ONLY – trial/period ended, grace elapsed, canceled period over, or expired: reads only.
 * NONE      – tenant has no subscription record: treated as READ_ONLY for writes.
 */
export type AccessState = 'FULL' | 'GRACE' | 'READ_ONLY' | 'NONE';

export interface SubscriptionLike {
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  gracePeriodEnd: Date | null;
}

/** Pure function: derive the write-access state from stored subscription fields. */
export function computeAccessState(sub: SubscriptionLike | null, now: Date = new Date()): AccessState {
  if (!sub) return 'NONE';
  switch (sub.status) {
    case 'ACTIVE':
    case 'TRIALING':
      return sub.currentPeriodEnd.getTime() > now.getTime() ? 'FULL' : 'READ_ONLY';
    case 'PAST_DUE':
      return sub.gracePeriodEnd && sub.gracePeriodEnd.getTime() > now.getTime() ? 'GRACE' : 'READ_ONLY';
    case 'CANCELED':
      // Canceled subscriptions keep access until the paid period ends.
      return sub.currentPeriodEnd.getTime() > now.getTime() ? 'FULL' : 'READ_ONLY';
    case 'EXPIRED':
    default:
      return 'READ_ONLY';
  }
}

export interface ResolvedEntitlements {
  numeric: Record<string, number | null>; // null = unlimited
  features: Record<string, boolean>;
}

type PlanWithEntitlements = Prisma.PlanGetPayload<{ include: { entitlements: true } }>;

export function resolveEntitlements(plan: PlanWithEntitlements): ResolvedEntitlements {
  const rows = new Map(plan.entitlements.map((e) => [e.key, e]));
  const numeric: Record<string, number | null> = {};
  const legacy: Record<string, number> = {
    [ENTITLEMENT_KEYS.MAX_STUDENTS]: plan.maxStudents,
    [ENTITLEMENT_KEYS.MAX_TEACHERS]: plan.maxTeachers,
    [ENTITLEMENT_KEYS.MAX_COURSES]: plan.maxCourses,
  };
  for (const key of NUMERIC_ENTITLEMENT_KEYS) {
    const row = rows.get(key);
    if (row) {
      numeric[key] = row.enabled ? row.limitValue : 0;
    } else if (key in legacy) {
      numeric[key] = legacy[key];
    } else {
      numeric[key] = null;
    }
  }
  const features: Record<string, boolean> = {};
  for (const key of FEATURE_ENTITLEMENT_KEYS) {
    // Safe default: a feature absent from the plan is NOT granted.
    features[key] = rows.get(key)?.enabled ?? false;
  }
  return { numeric, features };
}

export interface TenantBillingState {
  tenantId: string;
  hasSubscription: boolean;
  status: SubscriptionStatus | null;
  accessState: AccessState;
  plan: { id: string; slug: string; name: string } | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  gracePeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  entitlements: ResolvedEntitlements;
}

const EMPTY_ENTITLEMENTS: ResolvedEntitlements = { numeric: {}, features: {} };

export async function getTenantBillingState(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<TenantBillingState> {
  const sub = await client.tenantSubscription.findUnique({
    where: { tenantId },
    include: { plan: { include: { entitlements: true } } },
  });
  if (!sub) {
    return {
      tenantId,
      hasSubscription: false,
      status: null,
      accessState: 'NONE',
      plan: null,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEnd: null,
      cancelAtPeriodEnd: false,
      entitlements: EMPTY_ENTITLEMENTS,
    };
  }
  return {
    tenantId,
    hasSubscription: true,
    status: sub.status,
    accessState: computeAccessState(sub),
    plan: { id: sub.plan.id, slug: sub.plan.slug, name: sub.plan.name },
    currentPeriodStart: sub.currentPeriodStart,
    currentPeriodEnd: sub.currentPeriodEnd,
    gracePeriodEnd: sub.gracePeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    entitlements: resolveEntitlements(sub.plan),
  };
}

export function assertWritable(state: TenantBillingState): void {
  if (state.accessState === 'FULL' || state.accessState === 'GRACE') return;
  const message =
    state.accessState === 'NONE'
      ? 'This organization has no active subscription. Existing data is preserved and readable, but changes are disabled.'
      : 'This organization subscription is read-only (expired, canceled or unpaid). Existing data is preserved and readable, but changes are disabled until the subscription is renewed.';
  throw AppError.subscriptionReadOnly(message, {
    accessState: state.accessState,
    subscriptionStatus: state.status,
  });
}

export function assertFeature(state: TenantBillingState, key: EntitlementKey): void {
  if (!state.entitlements.features[key]) {
    throw AppError.featureNotEntitled(`Your current plan does not include this feature (${key}).`, {
      entitlement: key,
      plan: state.plan?.slug ?? null,
    });
  }
}

export function assertWithinLimit(
  state: TenantBillingState,
  key: EntitlementKey,
  currentCount: number,
  adding = 1
): void {
  const limit = state.entitlements.numeric[key];
  if (limit === null || limit === undefined) return; // unlimited
  if (currentCount + adding > limit) {
    throw AppError.limitReached(
      `Plan limit reached for ${key}: ${currentCount} of ${limit} used. Upgrade the plan to add more.`,
      { entitlement: key, limit, used: currentCount, plan: state.plan?.slug ?? null }
    );
  }
}

/** Express middleware: block writes when the tenant subscription is read-only. Requires req.tenantId. */
export async function requireWritableSubscription(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.tenantId) return next(AppError.badRequest('Tenant context required'));
    const state = await getTenantBillingState(req.tenantId);
    assertWritable(state);
    next();
  } catch (err) {
    next(err);
  }
}

/** Express middleware factory: block when the plan does not include a feature flag. */
export function requireFeature(key: EntitlementKey) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.tenantId) return next(AppError.badRequest('Tenant context required'));
      const state = await getTenantBillingState(req.tenantId);
      assertFeature(state, key);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export interface SeatUsage {
  students: number;
  teachers: number;
  courses: number;
  videoAssets: number;
}

export async function getSeatUsage(
  tenantId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<SeatUsage> {
  const [students, teachers, courses, videoAssets] = await Promise.all([
    client.tenantMembership.count({ where: { tenantId, isActive: true, role: TenantRole.STUDENT } }),
    client.tenantMembership.count({ where: { tenantId, isActive: true, role: TenantRole.TEACHER } }),
    client.course.count({ where: { tenantId } }),
    client.videoAsset.count({ where: { tenantId } }),
  ]);
  return { students, teachers, courses, videoAssets };
}

/**
 * Serialize entitlement-checked creations per tenant using a transaction-scoped advisory lock,
 * so concurrent requests cannot both pass a "count < limit" check.
 */
export async function withTenantEntitlementLock<T>(
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'entitlement:' + tenantId}, 0))`;
      return fn(tx);
    },
    { timeout: 15000 }
  );
}

export function seatKeyForRole(role: TenantRole): EntitlementKey | null {
  if (role === TenantRole.STUDENT) return ENTITLEMENT_KEYS.MAX_STUDENTS;
  if (role === TenantRole.TEACHER) return ENTITLEMENT_KEYS.MAX_TEACHERS;
  return null;
}

/** Assert that one more active member with `role` fits within the plan. */
export async function assertSeatAvailable(
  tenantId: string,
  role: TenantRole,
  tx: Prisma.TransactionClient | typeof prisma = prisma
): Promise<void> {
  const key = seatKeyForRole(role);
  if (!key) return;
  const state = await getTenantBillingState(tenantId, tx);
  assertWritable(state);
  const count = await tx.tenantMembership.count({
    where: { tenantId, isActive: true, role },
  });
  assertWithinLimit(state, key, count);
}

export function currentPeriodKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10); // UTC day bucket
}

export async function incrementUsage(
  tenantId: string,
  metric: string,
  quantity = 1,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<void> {
  const periodKey = currentPeriodKey();
  await client.usageRecord.upsert({
    where: { tenantId_metric_periodKey: { tenantId, metric, periodKey } },
    create: { tenantId, metric, periodKey, quantity },
    update: { quantity: { increment: quantity } },
  });
}

export async function getUsageToday(
  tenantId: string,
  metric: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<number> {
  const row = await client.usageRecord.findUnique({
    where: { tenantId_metric_periodKey: { tenantId, metric, periodKey: currentPeriodKey() } },
  });
  return row?.quantity ?? 0;
}
