import { SubscriptionStatus } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { createAuditEvent } from '../../services/auditService.js';
import {
  ALL_ENTITLEMENT_KEYS,
  FEATURE_ENTITLEMENT_KEYS,
  getSeatUsage,
  resolveEntitlements,
  computeAccessState,
} from '../../services/billing/entitlementService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const entitlementInput = z.object({
  key: z.enum(ALL_ENTITLEMENT_KEYS as [string, ...string[]]),
  limitValue: z.number().int().min(0).max(10_000_000).nullable().optional(),
  enabled: z.boolean().optional(),
});

const slugSchema = z
  .string()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers and hyphens');

const createPlanSchema = z.object({
  slug: slugSchema,
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
  entitlements: z.array(entitlementInput).max(20).default([]),
});

const updatePlanSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  entitlements: z.array(entitlementInput).max(20).optional(),
});

const assignSubscriptionSchema = z.object({
  planSlug: z.string().min(1),
  status: z.nativeEnum(SubscriptionStatus),
  currentPeriodEnd: z.string().datetime(),
  gracePeriodEnd: z.string().datetime().nullable().optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
});

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** Normalize an entitlement input: numeric keys use limitValue (null = unlimited), flags use enabled. */
function toRow(e: z.infer<typeof entitlementInput>) {
  const isFeature = (FEATURE_ENTITLEMENT_KEYS as string[]).includes(e.key);
  return {
    key: e.key,
    limitValue: isFeature ? null : (e.limitValue ?? null),
    enabled: e.enabled ?? true,
  };
}

function serializePlan(p: Awaited<ReturnType<typeof loadPlan>>) {
  return {
    id: p!.id,
    slug: p!.slug,
    name: p!.name,
    description: p!.description,
    isActive: p!.isActive,
    entitlements: resolveEntitlements(p!),
    subscriberCount: p!._count.subscriptions,
  };
}

async function loadPlan(id: string) {
  return prisma.plan.findUnique({
    where: { id },
    include: { entitlements: true, _count: { select: { subscriptions: true } } },
  });
}

export async function listPlatformPlans(_req: Request, res: Response): Promise<Response> {
  const plans = await prisma.plan.findMany({
    orderBy: { name: 'asc' },
    include: { entitlements: true, _count: { select: { subscriptions: true } } },
  });
  return sendSuccess(res, { plans: plans.map((p) => serializePlan(p)) });
}

export async function createPlatformPlan(req: Request, res: Response): Promise<Response> {
  const data = createPlanSchema.parse(req.body);
  const dup = await prisma.plan.findUnique({ where: { slug: data.slug } });
  if (dup) throw AppError.conflict('A plan with this slug already exists');

  const created = await prisma.plan.create({
    data: {
      slug: data.slug,
      name: data.name,
      description: data.description,
      isActive: data.isActive,
      entitlements: { create: data.entitlements.map(toRow) },
    },
  });
  await createAuditEvent({
    userId: req.user!.id,
    action: 'PLAN_CREATED',
    entityType: 'Plan',
    entityId: created.id,
    metadata: { slug: created.slug },
    ipAddress: req.ip,
  });
  return sendSuccess(res, { plan: serializePlan(await loadPlan(created.id)) }, 201);
}

export async function updatePlatformPlan(req: Request, res: Response): Promise<Response> {
  const { planId } = req.params;
  const data = updatePlanSchema.parse(req.body);
  const existing = await prisma.plan.findUnique({ where: { id: planId } });
  if (!existing) throw AppError.notFound('Plan not found');

  await prisma.$transaction(async (tx) => {
    await tx.plan.update({
      where: { id: planId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
    for (const e of data.entitlements ?? []) {
      const row = toRow(e);
      await tx.planEntitlement.upsert({
        where: { planId_key: { planId, key: row.key } },
        create: { planId, ...row },
        update: { limitValue: row.limitValue, enabled: row.enabled },
      });
    }
  });
  await createAuditEvent({
    userId: req.user!.id,
    action: 'PLAN_UPDATED',
    entityType: 'Plan',
    entityId: planId,
    metadata: { fields: Object.keys(data) },
    ipAddress: req.ip,
  });
  return sendSuccess(res, { plan: serializePlan(await loadPlan(planId)) });
}

export async function listPlatformSubscriptions(req: Request, res: Response): Promise<Response> {
  const { page, limit } = pageSchema.parse(req.query);
  const [total, rows] = await Promise.all([
    prisma.tenantSubscription.count(),
    prisma.tenantSubscription.findMany({
      orderBy: { updatedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        plan: { select: { slug: true, name: true } },
        tenant: { select: { id: true, name: true, slug: true, isActive: true } },
      },
    }),
  ]);
  return sendSuccess(res, {
    subscriptions: rows.map((s) => ({
      tenant: s.tenant,
      plan: s.plan,
      status: s.status,
      accessState: computeAccessState(s),
      currentPeriodEnd: s.currentPeriodEnd,
      gracePeriodEnd: s.gracePeriodEnd,
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      provider: s.provider,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function assignTenantSubscription(req: Request, res: Response): Promise<Response> {
  const { tenantId } = req.params;
  const data = assignSubscriptionSchema.parse(req.body);

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) throw AppError.notFound('Organization not found');
  const plan = await prisma.plan.findUnique({ where: { slug: data.planSlug } });
  if (!plan) throw AppError.badRequest(`Unknown plan: ${data.planSlug}`);

  const fields = {
    planId: plan.id,
    status: data.status,
    currentPeriodEnd: new Date(data.currentPeriodEnd),
    gracePeriodEnd: data.gracePeriodEnd ? new Date(data.gracePeriodEnd) : null,
    cancelAtPeriodEnd: data.cancelAtPeriodEnd ?? false,
    provider: 'manual',
  };
  const sub = await prisma.tenantSubscription.upsert({
    where: { tenantId },
    create: { tenantId, ...fields },
    update: fields,
    include: { plan: { select: { slug: true, name: true } } },
  });
  await createAuditEvent({
    userId: req.user!.id,
    tenantId,
    action: 'SUBSCRIPTION_ASSIGNED_BY_PLATFORM',
    entityType: 'TenantSubscription',
    entityId: sub.id,
    metadata: { plan: plan.slug, status: data.status },
    ipAddress: req.ip,
  });
  const seats = await getSeatUsage(tenantId);
  return sendSuccess(res, {
    subscription: {
      tenantId,
      plan: sub.plan,
      status: sub.status,
      accessState: computeAccessState(sub),
      currentPeriodEnd: sub.currentPeriodEnd,
      gracePeriodEnd: sub.gracePeriodEnd,
    },
    usage: seats,
  });
}

export async function listBillingEvents(req: Request, res: Response): Promise<Response> {
  const { page, limit } = pageSchema.parse(req.query);
  const [total, rows] = await Promise.all([
    prisma.billingWebhookEvent.count(),
    prisma.billingWebhookEvent.findMany({
      orderBy: { receivedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        provider: true,
        eventId: true,
        eventType: true,
        tenantId: true,
        status: true,
        error: true,
        receivedAt: true,
        processedAt: true,
      },
    }),
  ]);
  return sendSuccess(res, {
    events: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
