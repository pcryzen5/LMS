import { Request, Response } from 'express';
import { z } from 'zod';
import { pingNeonPlatformFunction } from '../../integrations/neon/functionsClient.js';
import { createAuditEvent } from '../../services/auditService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { invalidateAllAuthCaches } from '../../utils/requestCache.js';
import { sendSuccess } from '../../utils/response.js';

const listTenantsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const updateTenantStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().min(3, 'An audit reason is required').max(500).trim(),
});

const listPlatformUsersSchema = z.object({
  search: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export async function listPlatformUsers(req: Request, res: Response): Promise<Response> {
  const { search, limit } = listPlatformUsersSchema.parse(req.query);
  const trimmed = search?.trim();

  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      ...(trimmed
        ? {
            OR: [
              { email: { contains: trimmed, mode: 'insensitive' } },
              { firstName: { contains: trimmed, mode: 'insensitive' } },
              { lastName: { contains: trimmed, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      isPlatformAdmin: true,
    },
  });

  return sendSuccess(res, { users });
}

/**
 * Least-privilege platform administration overview:
 * returns ONLY aggregate non-PII operational counts and audits every call.
 */
export async function getPlatformOverview(req: Request, res: Response): Promise<Response> {
  const [
    totalTenants,
    activeTenants,
    totalUsers,
    totalCourses,
    totalEnrollments,
    totalCertificates,
    totalAuditEvents,
  ] = await Promise.all([
    prisma.tenant.count(),
    prisma.tenant.count({ where: { isActive: true } }),
    prisma.user.count(),
    prisma.course.count(),
    prisma.enrollment.count(),
    prisma.certificate.count({ where: { status: 'ISSUED' } }),
    prisma.auditEvent.count(),
  ]);

  await createAuditEvent({
    userId: req.user!.id,
    action: 'PLATFORM_OVERVIEW_VIEWED',
    entityType: 'Platform',
    metadata: { totalTenants, activeTenants },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    totalTenants,
    activeTenants,
    inactiveTenants: totalTenants - activeTenants,
    totalUsers,
    totalCourses,
    totalEnrollments,
    totalCertificates,
    totalAuditEvents,
    generatedAt: new Date().toISOString(),
  });
}

export async function listPlatformTenants(req: Request, res: Response): Promise<Response> {
  const { page, limit } = listTenantsSchema.parse(req.query);
  const skip = (page - 1) * limit;

  const [total, tenants] = await Promise.all([
    prisma.tenant.count(),
    prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        isActive: true,
        createdAt: true,
        subscription: {
          select: {
            status: true,
            plan: { select: { name: true, slug: true } },
          },
        },
        _count: {
          select: {
            memberships: true,
            courses: true,
          },
        },
      },
    }),
  ]);

  await createAuditEvent({
    userId: req.user!.id,
    action: 'PLATFORM_TENANTS_LISTED',
    entityType: 'Tenant',
    metadata: { page, limit, returned: tenants.length },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    tenants: tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      timezone: t.timezone,
      isActive: t.isActive,
      createdAt: t.createdAt,
      memberCount: t._count.memberships,
      courseCount: t._count.courses,
      subscriptionStatus: t.subscription?.status ?? null,
      planName: t.subscription?.plan?.name ?? null,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function updatePlatformTenantStatus(req: Request, res: Response): Promise<Response> {
  const { tenantId } = req.params;
  const data = updateTenantStatusSchema.parse(req.body);

  const existing = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!existing) {
    throw AppError.notFound('Organization not found');
  }

  const updated = await prisma.tenant.update({
    where: { id: tenantId },
    data: { isActive: data.isActive },
    select: {
      id: true,
      name: true,
      slug: true,
      isActive: true,
    },
  });

  invalidateAllAuthCaches();

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: updated.id,
    action: 'PLATFORM_TENANT_STATUS_UPDATED',
    entityType: 'Tenant',
    entityId: updated.id,
    metadata: {
      previousIsActive: existing.isActive,
      nextIsActive: updated.isActive,
      reason: data.reason,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, updated);
}

export async function getNeonFunctionStatus(_req: Request, res: Response): Promise<Response> {
  const result = await pingNeonPlatformFunction();
  if (!result.configured) {
    throw AppError.serviceUnavailable(
      'Neon Functions are not configured. Run `neon login` and `neon deploy` to provision and pull NEON_BRANCH_ID and NEON_FUNCTION_HOST_SUFFIX.',
      'NEON_FUNCTION_UNCONFIGURED'
    );
  }
  return sendSuccess(res, result, result.statusCode >= 200 && result.statusCode < 300 ? 200 : 502);
}
