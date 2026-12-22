// src/modules/courses/services/courseCatalogService.ts
import { prisma } from '../../../utils/prisma.js';
import { TenantRole } from '@prisma/client';
import { AppError } from '../../../utils/errors.js';

/**
 * List published courses filtered by tenant and (optionally) student grade.
 * Pagination via `skip` / `take` query parameters.
 */
export async function listCourses(params: {
  tenantId: string;
  userId: string;
  skip?: number;
  take?: number;
}) {
  const { tenantId, userId, skip = 0, take = 20 } = params;

  // Load membership to get grade (may be null for all‑grade access)
  const membership = await prisma.tenantMembership.findFirst({
    where: { tenantId, userId },
  });
  if (!membership) throw AppError.forbidden('Forbidden');

  // Build grade filter – students limited to their grade, others see all published courses
  const gradeFilter =
    membership.role === TenantRole.STUDENT && membership.gradeId
      ? { OR: [{ gradeId: membership.gradeId }, { gradeId: null }] }
      : {};

  const courses = await prisma.course.findMany({
    where: {
      tenantId,
      status: 'PUBLISHED',
      ...gradeFilter,
    },
    skip,
    take,
    include: { grade: true },
  });

  return courses;
}
