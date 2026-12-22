import { AssessmentStatus, CourseStatus, EnrollmentStatus, TenantRole } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { assertTeacherCanAccessCourse } from '../services/teacherScopeService.js';
import { AppError } from '../utils/errors.js';
import { prisma } from '../utils/prisma.js';

export function isStaffRole(role?: TenantRole): boolean {
  return (
    role === TenantRole.TENANT_OWNER ||
    role === TenantRole.TENANT_ADMIN ||
    role === TenantRole.TEACHER
  );
}

export function assertLearnerOrStaff(req: Request): void {
  if (req.tenantRole === TenantRole.PARENT_GUARDIAN) {
    throw AppError.forbidden(
      'Guardian accounts may only access linked student summaries via the Guardian Portal'
    );
  }
}

/**
 * Derives tenantId strictly from the authenticated PostgreSQL session (`lp_sid`)
 * and verifies active membership in `tenant_memberships`.
 * Rejects with 403 Forbidden if a client supplies any mismatched tenantId in
 * route params, headers, query params, or request body.
 */
export async function enforceStrictSessionTenant(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user || !req.sessionRecord) {
      return next(AppError.unauthenticated('You must be signed in to access this resource'));
    }

    const sessionTenantId = req.sessionRecord.activeTenantId;
    if (!sessionTenantId) {
      return next(
        AppError.forbidden('No active organization context found in your authenticated session')
      );
    }

    // Never trust client-supplied tenantId; reject mismatches with 403 Forbidden
    const suppliedCandidates: Array<unknown> = [
      req.params?.tenantId,
      req.headers['x-tenant-id'],
      req.query?.tenantId,
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>).tenantId : undefined,
    ];

    for (const candidate of suppliedCandidates) {
      if (typeof candidate === 'string' && candidate.trim().length > 0) {
        if (candidate.trim() !== sessionTenantId) {
          return next(
            AppError.forbidden('Cross-tenant access denied: tenant mismatch with authenticated session')
          );
        }
      }
    }

    const prefetched = req.prefetchedMemberships?.find(
      (m) => m.tenantId === sessionTenantId
    );
    const membership =
      prefetched ??
      (await prisma.tenantMembership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: sessionTenantId,
            userId: req.user.id,
          },
        },
        include: {
          tenant: true,
        },
      }));

    if (!membership || !membership.isActive) {
      if (req.user.isPlatformAdmin) {
        const tenant = await prisma.tenant.findUnique({ where: { id: sessionTenantId } });
        if (!tenant || !tenant.isActive) {
          return next(AppError.forbidden('Organization not found or inactive'));
        }
        req.tenantId = tenant.id;
        req.tenantRole = TenantRole.TENANT_OWNER;
        return next();
      }
      return next(AppError.forbidden('You do not have an active membership in this organization'));
    }

    if (!membership.tenant.isActive) {
      return next(AppError.forbidden('This organization has been deactivated'));
    }

    req.tenantId = membership.tenantId;
    req.membership = membership;
    req.tenantRole = membership.role;

    next();
  } catch (error) {
    next(error);
  }
}

export async function assertStudentClassAccessIfScoped(
  tenantId: string,
  studentUserId: string,
  classId: string | null | undefined
): Promise<void> {
  if (!classId) return;

  const enrollment = await prisma.classEnrollment.findUnique({
    where: {
      tenantId_classId_studentUserId: {
        tenantId,
        classId,
        studentUserId,
      },
    },
    select: { status: true },
  });

  if (!enrollment || enrollment.status === EnrollmentStatus.CANCELLED) {
    throw AppError.forbidden('You are not enrolled in the class assigned to this resource');
  }
}

export async function assertStudentCourseEnrollment(
  tenantId: string,
  studentUserId: string,
  courseId: string
): Promise<void> {
  const enrollment = await prisma.enrollment.findUnique({
    where: {
      tenantId_userId_courseId: {
        tenantId,
        userId: studentUserId,
        courseId,
      },
    },
    select: { status: true },
  });

  if (!enrollment || enrollment.status === EnrollmentStatus.CANCELLED) {
    throw AppError.forbidden('Access denied: you are not enrolled in this course');
  }
}

export async function assertCourseAndGradeAccess(
  courseId: string,
  req: Request,
  options: { allowDraftForStaff?: boolean; requireStudentEnrollment?: boolean } = {}
) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      tenantId: true,
      title: true,
      slug: true,
      status: true,
      gradeId: true,
      classId: true,
      subjectId: true,
      authorId: true,
    },
  });

  if (!course) {
    throw AppError.notFound('Course not found');
  }

  if (course.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  const isStaff = isStaffRole(req.tenantRole);
  const allowDraft = options.allowDraftForStaff ?? true;
  const requireStudentEnrollment = options.requireStudentEnrollment ?? true;

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, course);
  }

  if (!isStaff) {
    assertLearnerOrStaff(req);
  }

  if (course.status !== CourseStatus.PUBLISHED && !(allowDraft && isStaff)) {
    throw AppError.forbidden('This course is not published');
  }

  if (!isStaff) {
    if (course.gradeId && course.gradeId !== req.membership?.gradeId) {
      throw AppError.forbidden('This course is not available for your grade level');
    }
    if (requireStudentEnrollment) {
      await assertStudentCourseEnrollment(req.tenantId!, req.user!.id, course.id);
    } else {
      await assertStudentClassAccessIfScoped(req.tenantId!, req.user!.id, course.classId);
    }
  }

  return course;
}

export async function assertAssessmentGradeAndTenantAccess(
  entity: {
    tenantId: string;
    courseId?: string;
    status: AssessmentStatus;
    gradeId: string | null;
    course?: {
      id?: string;
      tenantId: string;
      status: CourseStatus;
      gradeId: string | null;
      classId?: string | null;
      subjectId?: string | null;
      authorId?: string;
    } | null;
  },
  req: Request
): Promise<void> {
  if (entity.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  if (entity.course && entity.course.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  const isStaff = isStaffRole(req.tenantRole);
  if (isStaff) {
    if (req.tenantRole === TenantRole.TEACHER && entity.course?.id && entity.course.authorId) {
      await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, {
        id: entity.course.id,
        tenantId: entity.course.tenantId,
        authorId: entity.course.authorId,
        classId: entity.course.classId ?? null,
        subjectId: entity.course.subjectId ?? null,
      });
    }
    return;
  }

  assertLearnerOrStaff(req);

  if (entity.status !== AssessmentStatus.PUBLISHED) {
    throw AppError.forbidden('This assessment is not published yet');
  }

  if (entity.course && entity.course.status !== CourseStatus.PUBLISHED) {
    throw AppError.forbidden('This course is not published');
  }

  const effectiveGradeId = entity.gradeId ?? entity.course?.gradeId ?? null;
  if (effectiveGradeId && effectiveGradeId !== req.membership?.gradeId) {
    throw AppError.forbidden('This resource is not available for your grade level');
  }

  const effectiveCourseId = entity.course?.id ?? entity.courseId;
  if (effectiveCourseId) {
    await assertStudentCourseEnrollment(req.tenantId!, req.user!.id, effectiveCourseId);
  } else {
    await assertStudentClassAccessIfScoped(req.tenantId!, req.user!.id, entity.course?.classId);
  }
}
