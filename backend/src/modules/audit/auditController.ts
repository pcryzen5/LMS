import { Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const listAuditSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  action: z.string().optional(),
});

export async function listAuditEvents(req: Request, res: Response): Promise<Response> {
  if (!req.user) {
    throw AppError.unauthenticated();
  }

  const { page, limit, action } = listAuditSchema.parse(req.query);
  const skip = (page - 1) * limit;

  // Determine scope: if platform admin without active tenant, can view all;
  // otherwise strictly scoped to active tenant where user is at least admin
  let whereTenantId: string | undefined = undefined;

  if (req.user.isPlatformAdmin && !req.tenantId) {
    // Platform-wide view permitted for platform admin
  } else if (req.tenantId) {
    whereTenantId = req.tenantId;
  } else {
    throw AppError.forbidden('Tenant context or platform administrator privileges required');
  }

  const where = {
    ...(whereTenantId ? { tenantId: whereTenantId } : {}),
    ...(action ? { action } : {}),
  };

  const [total, events] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    }),
  ]);

  return sendSuccess(res, {
    events,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}
