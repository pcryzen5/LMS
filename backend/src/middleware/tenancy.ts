import { TenantRole } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';
import { prisma } from '../utils/prisma.js';

const ROLE_HIERARCHY: Record<TenantRole, number> = {
  TENANT_OWNER: 40,
  TENANT_ADMIN: 30,
  TEACHER: 20,
  STUDENT: 10,
  PARENT_GUARDIAN: 5,
};

/**
 * Middleware that resolves tenant context and verifies active membership.
 * Never trusts a tenant ID without verifying DB membership.
 */
export async function resolveTenantContext(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      return next(AppError.unauthenticated());
    }

    // Determine target tenant ID from route params, header, or active session tenant
    const targetTenantId =
      req.params.tenantId ||
      (req.headers['x-tenant-id'] as string | undefined) ||
      req.sessionRecord?.activeTenantId;

    if (!targetTenantId) {
      return next(
        AppError.badRequest('No tenant context specified. Please select an active organization.')
      );
    }

    // Reuse active membership + tenant prefetched in sessionMiddleware to avoid a second DB round-trip
    const prefetched = req.prefetchedMemberships?.find(
      (m) => m.tenantId === targetTenantId
    );
    const membership =
      prefetched ??
      (await prisma.tenantMembership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: targetTenantId,
            userId: req.user.id,
          },
        },
        include: {
          tenant: true,
        },
      }));

    if (!membership || !membership.isActive) {
      // If platform admin and no membership, reject tenant endpoints unless permitted
      if (req.user.isPlatformAdmin) {
        // Platform admin can inspect tenant data if tenant exists
        const tenant = await prisma.tenant.findUnique({ where: { id: targetTenantId } });
        if (!tenant || !tenant.isActive) {
          return next(AppError.notFound('Organization not found or inactive'));
        }
        req.tenantId = tenant.id;
        // Synthesize an admin role for platform admin support
        req.tenantRole = 'TENANT_OWNER';
        return next();
      }
      return next(AppError.forbidden('You do not have access to this organization'));
    }

    if (!membership.tenant.isActive) {
      return next(AppError.forbidden('This organization has been deactivated'));
    }

    if (
      !req.user.isPlatformAdmin &&
      req.sessionRecord?.activeTenantId &&
      req.sessionRecord.activeTenantId !== membership.tenantId
    ) {
      return next(
        AppError.forbidden('Cross-tenant access denied: tenant mismatch with authenticated session')
      );
    }

    req.tenantId = membership.tenantId;
    req.membership = membership;
    req.tenantRole = membership.role;

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Require a specific role or set of roles within the active tenant
 */
export function requireTenantRole(...allowedRoles: TenantRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.tenantRole) {
      return next(AppError.forbidden('No organization role established'));
    }

    if (!allowedRoles.includes(req.tenantRole)) {
      return next(
        AppError.forbidden(
          `Action requires one of the following roles: ${allowedRoles.join(', ')}`
        )
      );
    }

    next();
  };
}

/**
 * Require at least a certain role level in the hierarchy
 */
export function requireMinimumRole(minRole: TenantRole) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.tenantRole) {
      return next(AppError.forbidden('No organization role established'));
    }

    const currentLevel = ROLE_HIERARCHY[req.tenantRole] || 0;
    const requiredLevel = ROLE_HIERARCHY[minRole] || 0;

    if (currentLevel < requiredLevel) {
      return next(AppError.forbidden(`Action requires at least ${minRole} permissions`));
    }

    next();
  };
}

/**
 * Returns the assigned gradeId when the caller is a Grade Coordinator
 * (`TENANT_ADMIN` scoped to a specific grade). School-wide admins and owners return null.
 */
export function getCoordinatorGradeId(req: Request): string | null {
  if (req.tenantRole === TenantRole.TENANT_ADMIN && req.membership?.gradeId) {
    return req.membership.gradeId;
  }
  return null;
}

/**
 * Enforces that a Grade Coordinator (`TENANT_ADMIN` with non-null gradeId)
 * only accesses or mutates records belonging to their assigned grade.
 */
export function assertCoordinatorGradeScope(
  req: Request,
  targetGradeId: string | null | undefined,
  message = 'Grade coordinators can only manage records in their assigned grade'
): void {
  const coordGradeId = getCoordinatorGradeId(req);
  if (!coordGradeId) return;

  if (!targetGradeId || targetGradeId !== coordGradeId) {
    throw AppError.forbidden(message);
  }
}

/**
 * Verifies that `allowTeacherRosterManagement` is enabled for the tenant.
 */
export async function assertTeacherRosterEnabled(tenantId: string): Promise<void> {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: { allowTeacherRosterManagement: true },
  });

  if (settings && settings.allowTeacherRosterManagement === false) {
    throw AppError.forbidden('Teacher roster management is disabled by organization settings');
  }
}

/**
 * Verifies that a TEACHER can manage a student/guardian record in `targetGradeId`
 * (either matching the teacher's assigned gradeId or a course authored by the teacher).
 */
export async function assertTeacherCanManageGrade(
  req: Request,
  targetGradeId: string | null | undefined
): Promise<void> {
  if (req.tenantRole !== TenantRole.TEACHER) return;

  const teacherGradeId = req.membership?.gradeId;
  if (teacherGradeId) {
    if (!targetGradeId || targetGradeId !== teacherGradeId) {
      throw AppError.forbidden('Teachers may only manage students in their assigned grade');
    }
    return;
  }

  const courseMatch = await prisma.course.findFirst({
    where: {
      tenantId: req.tenantId!,
      authorId: req.user!.id,
      gradeId: targetGradeId ?? null,
    },
    select: { id: true },
  });

  if (!courseMatch) {
    throw AppError.forbidden(
      'Teachers without a grade assignment may only manage students in grades of courses they teach'
    );
  }
}
