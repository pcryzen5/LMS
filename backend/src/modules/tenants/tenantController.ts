import { CourseStatus, EnrollmentStatus, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  sendClassEnrollmentEmail,
  sendTenantInvitationEmail,
} from '../../integrations/email/index.js';
import { getCoordinatorGradeId } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  assertSeatAvailable,
  withTenantEntitlementLock,
} from '../../services/billing/entitlementService.js';
import {
  findActiveTrialPlanId,
  startTrialSubscription,
} from '../../services/billing/trialService.js';
import {
  assertTeacherCanAccessClass,
  assertTeacherCanAccessStudent,
  getTeacherAuthorizedStudentIds,
} from '../../services/teacherScopeService.js';
import { generateRandomToken, hashPassword, hashToken } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import {
  invalidateAllAuthCaches,
  invalidateSessionCache,
  invalidateSessionsForUser,
} from '../../utils/requestCache.js';
import { sendSuccess } from '../../utils/response.js';

const createTenantOwnerSchema = z.object({
  email: z.string().email('Valid owner email is required').transform((e) => e.toLowerCase().trim()),
  firstName: z.string().min(1).trim().optional(),
  lastName: z.string().min(1).trim().optional(),
  password: z.string().min(6, 'Owner password must be at least 6 characters').optional(),
});

const createTenantSchema = z.object({
  name: z.string().min(2, 'Organization name must be at least 2 characters').trim(),
  slug: z
    .string()
    .min(2, 'Slug must be at least 2 characters')
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .trim(),
  timezone: z.string().default('UTC'),
  locale: z.string().default('en'),
  ownerUserId: z.string().uuid('Invalid owner user ID').optional(),
  owner: createTenantOwnerSchema.optional(),
});

const updateSettingsSchema = z.object({
  name: z.string().min(2).optional(),
  timezone: z.string().optional(),
  locale: z.string().optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color').optional(),
  allowSelfEnrollment: z.boolean().optional(),
  allowTeacherRosterManagement: z.boolean().optional(),
  enableAiTutor: z.boolean().optional(),
  enableGuardianPortal: z.boolean().optional(),
});

const inviteMemberSchema = z.object({
  email: z.string().email().transform((e) => e.toLowerCase().trim()),
  role: z.enum(['TENANT_ADMIN', 'TEACHER', 'STUDENT', 'PARENT_GUARDIAN']),
});

const acceptInvitationSchema = z.object({
  token: z.string().min(1, 'Invitation token is required'),
});

const createMemberSchema = z.object({
  email: z.string().email('Invalid email address').transform((e) => e.toLowerCase().trim()),
  password: z
    .string()
    .min(4, 'Password must be at least 4 characters')
    .optional()
    .default('Student1234!'),
  firstName: z.string().min(1, 'First name is required').trim(),
  lastName: z.string().min(1, 'Last name is required').trim(),
  role: z.enum(['TENANT_ADMIN', 'TEACHER', 'STUDENT', 'PARENT_GUARDIAN']).default('STUDENT'),
  gradeId: z.string().uuid().optional().nullable(),
  classNumber: z.coerce
    .number()
    .int('Class must be a whole number between 1 and 10')
    .min(1, 'Class must be between 1 and 10')
    .max(10, 'Class must be between 1 and 10')
    .optional()
    .nullable(),
  division: z
    .string()
    .trim()
    .regex(/^[A-Za-z]$/, 'Division must be a single letter from A to Z')
    .transform((d) => d.toUpperCase())
    .optional()
    .nullable(),
  classId: z.string().uuid().optional().nullable(),
  sendEnrollmentEmail: z.boolean().optional().default(false),
  mustChangePassword: z.boolean().optional().default(true),
});

const updateMemberSchema = z.object({
  role: z.enum(['TENANT_ADMIN', 'TEACHER', 'STUDENT', 'PARENT_GUARDIAN']).optional(),
  isActive: z.boolean().optional(),
  firstName: z.string().min(1).trim().optional(),
  lastName: z.string().min(1).trim().optional(),
  email: z.string().email('Invalid email address').transform((e) => e.toLowerCase().trim()).optional(),
  password: z.string().min(4, 'Password must be at least 4 characters').optional(),
  gradeId: z.string().uuid().optional().nullable(),
  classNumber: z.coerce
    .number()
    .int('Class must be a whole number between 1 and 10')
    .min(1, 'Class must be between 1 and 10')
    .max(10, 'Class must be between 1 and 10')
    .optional()
    .nullable(),
  division: z
    .string()
    .trim()
    .regex(/^[A-Za-z]$/, 'Division must be a single letter from A to Z')
    .transform((d) => d.toUpperCase())
    .optional()
    .nullable(),
  mustChangePassword: z.boolean().optional(),
});

function extractClassNumber(grade: {
  name: string;
  code?: string | null;
  orderIndex?: number;
}): number | null {
  if (grade.orderIndex && grade.orderIndex >= 1 && grade.orderIndex <= 10) {
    return grade.orderIndex;
  }
  const match =
    grade.name.match(/(?:Grade|Class)\s*(10|[1-9])\b/i) ||
    (grade.code ? grade.code.match(/^(?:G|C|CLS-?0?)(10|[1-9])$/i) : null);
  return match ? Number(match[1]) : null;
}

function normalizeSingleDivision(section?: string | null): string | null {
  if (!section) return null;
  const trimmed = section.trim().toUpperCase();
  return /^[A-Z]$/.test(trimmed) ? trimmed : null;
}

async function resolveOrUpsertGradeByClassNumber(
  tenantId: string,
  classNumber: number,
  coordGradeId: string | null
) {
  const existing = await prisma.gradeLevel.findFirst({
    where: {
      tenantId,
      OR: [
        { orderIndex: classNumber },
        { name: { equals: `Grade ${classNumber}`, mode: 'insensitive' } },
        { name: { equals: `Class ${classNumber}`, mode: 'insensitive' } },
        { code: { equals: `G${classNumber}`, mode: 'insensitive' } },
        { code: { equals: `C${classNumber}`, mode: 'insensitive' } },
      ],
    },
  });

  if (coordGradeId) {
    if (!existing || existing.id !== coordGradeId) {
      throw AppError.forbidden(
        'Grade coordinators can only assign students to their assigned class/grade'
      );
    }
    return existing;
  }

  if (existing) {
    return existing;
  }

  return prisma.gradeLevel.upsert({
    where: {
      tenantId_name: {
        tenantId,
        name: `Grade ${classNumber}`,
      },
    },
    update: { isActive: true },
    create: {
      tenantId,
      name: `Grade ${classNumber}`,
      code: `G${classNumber}`,
      description: `School Class ${classNumber}`,
      orderIndex: classNumber,
      isActive: true,
    },
  });
}

const createGradeSchema = z.object({
  name: z.string().min(1, 'Grade name is required').trim(),
  code: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  orderIndex: z.number().int().default(0),
});

const updateGradeSchema = createGradeSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export async function createTenant(req: Request, res: Response): Promise<Response> {
  if (!req.user || !req.sessionRecord) {
    throw AppError.unauthenticated();
  }

  if (!req.user.isPlatformAdmin) {
    throw AppError.forbidden('Platform administrator privileges required');
  }

  const data = createTenantSchema.parse(req.body);

  const existingSlug = await prisma.tenant.findUnique({
    where: { slug: data.slug },
  });

  if (existingSlug) {
    throw AppError.conflict('An organization with this URL identifier already exists');
  }

  // Perform read-only lookups and CPU-heavy password hashing outside the transaction
  // so the interactive transaction only executes fast atomic writes (avoids timeouts on remote DBs).
  let existingOwnerUser: { id: string; email: string; firstName: string; lastName: string } | null =
    null;
  let newOwnerInput: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
  } | null = null;
  let resolvedOwnerUserId = req.user!.id;

  if (data.ownerUserId) {
    const existingById = await prisma.user.findUnique({
      where: { id: data.ownerUserId },
      select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
    });
    if (!existingById || !existingById.isActive) {
      throw AppError.badRequest('Specified owner user account was not found or is inactive');
    }
    resolvedOwnerUserId = existingById.id;
    existingOwnerUser = {
      id: existingById.id,
      email: existingById.email,
      firstName: existingById.firstName,
      lastName: existingById.lastName,
    };
  } else if (data.owner) {
    const existingOwner = await prisma.user.findUnique({
      where: { email: data.owner.email },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (existingOwner) {
      resolvedOwnerUserId = existingOwner.id;
      existingOwnerUser = {
        id: existingOwner.id,
        email: existingOwner.email,
        firstName: existingOwner.firstName,
        lastName: existingOwner.lastName,
      };
    } else {
      if (!data.owner.firstName || !data.owner.lastName || !data.owner.password) {
        throw AppError.badRequest(
          'firstName, lastName, and password (min 6 characters) are required when creating a new TENANT_OWNER account'
        );
      }
      const ownerPasswordHash = await hashPassword(data.owner.password);
      newOwnerInput = {
        email: data.owner.email,
        passwordHash: ownerPasswordHash,
        firstName: data.owner.firstName,
        lastName: data.owner.lastName,
      };
    }
  }

  const trialPlanId = await findActiveTrialPlanId();

  const result = await prisma.$transaction(
    async (tx) => {
      let ownerUser = existingOwnerUser;
      let ownerUserId = resolvedOwnerUserId;

      if (newOwnerInput) {
        const createdOwner = await tx.user.create({
          data: {
            email: newOwnerInput.email,
            passwordHash: newOwnerInput.passwordHash,
            firstName: newOwnerInput.firstName,
            lastName: newOwnerInput.lastName,
            isEmailVerified: true,
            isActive: true,
            mustChangePassword: true,
          },
        });
        ownerUserId = createdOwner.id;
        ownerUser = {
          id: createdOwner.id,
          email: createdOwner.email,
          firstName: createdOwner.firstName,
          lastName: createdOwner.lastName,
        };
      }

      const tenant = await tx.tenant.create({
        data: {
          name: data.name,
          slug: data.slug,
          timezone: data.timezone,
          locale: data.locale,
          settings: {
            create: {
              primaryColor: '#2563eb',
              allowSelfEnrollment: true,
              allowTeacherRosterManagement: false,
            },
          },
        },
        include: {
          settings: true,
        },
      });

      const membership = await tx.tenantMembership.create({
        data: {
          tenantId: tenant.id,
          userId: ownerUserId,
          role: TenantRole.TENANT_OWNER,
          isActive: true,
        },
      });

      await startTrialSubscription(tx, tenant.id, trialPlanId);

      await tx.session.update({
        where: { id: req.sessionRecord!.id },
        data: { activeTenantId: tenant.id },
      });

      return { tenant, membership, ownerUser };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  invalidateSessionCache(req.sessionRecord.tokenHash);

  await createAuditEvent({
    userId: req.user.id,
    tenantId: result.tenant.id,
    action: 'TENANT_CREATED',
    entityType: 'Tenant',
    entityId: result.tenant.id,
    metadata: {
      name: result.tenant.name,
      slug: result.tenant.slug,
      provisionedOwnerId: result.ownerUser?.id ?? null,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      tenant: result.tenant,
      role: result.membership.role,
      ...(result.ownerUser ? { owner: result.ownerUser } : {}),
      message: 'Organization created successfully',
    },
    201
  );
}

export async function getMyTenants(req: Request, res: Response): Promise<Response> {
  if (!req.user) {
    throw AppError.unauthenticated();
  }

  const memberships = await prisma.tenantMembership.findMany({
    where: {
      userId: req.user.id,
      isActive: true,
    },
    include: {
      tenant: {
        include: {
          settings: true,
          _count: {
            select: { memberships: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return sendSuccess(
    res,
    memberships.map((m) => ({
      tenantId: m.tenantId,
      name: m.tenant.name,
      slug: m.tenant.slug,
      role: m.role,
      isActive: m.tenant.isActive,
      memberCount: m.tenant._count.memberships,
      settings: m.tenant.settings,
      joinedAt: m.createdAt,
    }))
  );
}

export async function getTenantDetails(req: Request, res: Response): Promise<Response> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: req.tenantId },
    include: {
      settings: true,
      _count: {
        select: {
          memberships: true,
        },
      },
    },
  });

  if (!tenant) {
    throw AppError.notFound('Organization not found');
  }

  return sendSuccess(res, {
    tenant,
    myRole: req.tenantRole,
  });
}

export async function updateTenantSettings(req: Request, res: Response): Promise<Response> {
  const data = updateSettingsSchema.parse(req.body);

  const updatedTenant = await prisma.$transaction(async (tx) => {
    if (data.name || data.timezone || data.locale) {
      await tx.tenant.update({
        where: { id: req.tenantId },
        data: {
          ...(data.name ? { name: data.name } : {}),
          ...(data.timezone ? { timezone: data.timezone } : {}),
          ...(data.locale ? { locale: data.locale } : {}),
        },
      });
    }

    if (
      data.primaryColor !== undefined ||
      data.allowSelfEnrollment !== undefined ||
      data.allowTeacherRosterManagement !== undefined ||
      data.enableAiTutor !== undefined ||
      data.enableGuardianPortal !== undefined
    ) {
      await tx.tenantSettings.upsert({
        where: { tenantId: req.tenantId! },
        update: {
          ...(data.primaryColor !== undefined ? { primaryColor: data.primaryColor } : {}),
          ...(data.allowSelfEnrollment !== undefined
            ? { allowSelfEnrollment: data.allowSelfEnrollment }
            : {}),
          ...(data.allowTeacherRosterManagement !== undefined
            ? { allowTeacherRosterManagement: data.allowTeacherRosterManagement }
            : {}),
          ...(data.enableAiTutor !== undefined ? { enableAiTutor: data.enableAiTutor } : {}),
          ...(data.enableGuardianPortal !== undefined
            ? { enableGuardianPortal: data.enableGuardianPortal }
            : {}),
        },
        create: {
          tenantId: req.tenantId!,
          primaryColor: data.primaryColor || '#2563eb',
          allowSelfEnrollment: data.allowSelfEnrollment ?? true,
          allowTeacherRosterManagement: data.allowTeacherRosterManagement ?? false,
          enableAiTutor: data.enableAiTutor ?? false,
          enableGuardianPortal: data.enableGuardianPortal ?? false,
        },
      });
    }

    return tx.tenant.findUnique({
      where: { id: req.tenantId },
      include: { settings: true },
    });
  });

  invalidateAllAuthCaches();

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: req.tenantId,
    action: 'TENANT_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: req.tenantId,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    tenant: updatedTenant,
    message: 'Organization settings updated',
  });
}

export async function inviteMember(req: Request, res: Response): Promise<Response> {
  const rawRole = req.body?.role;
  if (rawRole === 'TENANT_OWNER') {
    throw AppError.forbidden('TENANT_OWNER cannot be assigned via member invitations');
  }
  if (req.tenantRole === TenantRole.TENANT_ADMIN && rawRole === 'TENANT_ADMIN') {
    throw AppError.forbidden(
      'TENANT_ADMIN can only invite TEACHER, STUDENT, and PARENT_GUARDIAN accounts'
    );
  }

  const data = inviteMemberSchema.parse(req.body);

  const tenant = await prisma.tenant.findUnique({
    where: { id: req.tenantId },
  });

  if (!tenant) {
    throw AppError.notFound('Organization not found');
  }

  const targetUser = await prisma.user.findUnique({
    where: { email: data.email },
  });

  if (targetUser) {
    const existingMembership = await prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: tenant.id,
          userId: targetUser.id,
        },
      },
    });

    if (existingMembership && existingMembership.isActive) {
      throw AppError.conflict('This user is already an active member of this organization');
    }
  }

  await assertSeatAvailable(tenant.id, data.role as TenantRole);

  const rawInviteToken = generateRandomToken(32);
  const tokenHash = hashToken(rawInviteToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const invitation = await prisma.tenantInvitation.create({
    data: {
      tenantId: tenant.id,
      email: data.email,
      role: data.role as TenantRole,
      tokenHash,
      invitedById: req.user!.id,
      expiresAt,
    },
  });

  await sendTenantInvitationEmail(data.email, tenant.name, data.role, rawInviteToken);

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: tenant.id,
    action: 'TENANT_MEMBER_INVITED',
    entityType: 'TenantInvitation',
    entityId: invitation.id,
    metadata: { email: data.email, role: data.role },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      invitationId: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      message: `Invitation successfully sent to ${invitation.email}`,
    },
    201
  );
}

export async function acceptInvitation(req: Request, res: Response): Promise<Response> {
  if (!req.user || !req.sessionRecord) {
    throw AppError.unauthenticated();
  }

  const { token } = acceptInvitationSchema.parse(req.body);
  const tokenHash = hashToken(token);

  const invitation = await prisma.tenantInvitation.findUnique({
    where: { tokenHash },
    include: { tenant: true },
  });

  if (!invitation) {
    throw AppError.badRequest('Invalid or expired invitation token');
  }

  if (invitation.acceptedAt !== null) {
    throw AppError.badRequest('This invitation has already been accepted');
  }

  if (invitation.expiresAt <= new Date()) {
    throw AppError.badRequest('This invitation has expired');
  }

  const membership = await withTenantEntitlementLock(invitation.tenantId, async (tx) => {
    await assertSeatAvailable(invitation.tenantId, invitation.role, tx);
    await tx.tenantInvitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });

    const m = await tx.tenantMembership.upsert({
      where: {
        tenantId_userId: {
          tenantId: invitation.tenantId,
          userId: req.user!.id,
        },
      },
      update: {
        role: invitation.role,
        isActive: true,
      },
      create: {
        tenantId: invitation.tenantId,
        userId: req.user!.id,
        role: invitation.role,
        isActive: true,
      },
    });

    await tx.session.update({
      where: { id: req.sessionRecord!.id },
      data: { activeTenantId: invitation.tenantId },
    });

    return m;
  });

  await createAuditEvent({
    userId: req.user.id,
    tenantId: invitation.tenantId,
    action: 'TENANT_INVITATION_ACCEPTED',
    entityType: 'TenantMembership',
    entityId: membership.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    tenant: invitation.tenant,
    role: membership.role,
    message: `You have successfully joined ${invitation.tenant.name}`,
  });
}

export async function listMembers(req: Request, res: Response): Promise<Response> {
  const { role, gradeId, classId, classNumber, division, search } = req.query;
  const tenantId = req.tenantId!;

  const parsedClassNumber =
    typeof classNumber === 'string' && classNumber.trim().length > 0
      ? Number(classNumber.trim())
      : undefined;
  if (
    parsedClassNumber !== undefined &&
    (!Number.isInteger(parsedClassNumber) || parsedClassNumber < 1 || parsedClassNumber > 10)
  ) {
    throw AppError.badRequest('classNumber filter must be an integer between 1 and 10');
  }

  const parsedDivision =
    typeof division === 'string' && division.trim().length > 0
      ? division.trim().toUpperCase()
      : undefined;
  if (parsedDivision !== undefined && !/^[A-Z]$/.test(parsedDivision)) {
    throw AppError.badRequest('division filter must be a single letter from A to Z');
  }

  const searchQuery = typeof search === 'string' && search.trim().length > 0 ? search.trim() : undefined;
  const searchFilter = searchQuery
    ? {
        user: {
          OR: [
            { firstName: { contains: searchQuery, mode: 'insensitive' as const } },
            { lastName: { contains: searchQuery, mode: 'insensitive' as const } },
            { email: { contains: searchQuery, mode: 'insensitive' as const } },
          ],
        },
      }
    : {};

  // Strict Teacher Scoping: Teachers only see students assigned to their classes/subjects
  if (req.tenantRole === TenantRole.TEACHER) {
    if (typeof classId === 'string' && classId.trim().length > 0) {
      await assertTeacherCanAccessClass(tenantId, req.user!.id, classId.trim());
    }
    if (role && role !== TenantRole.STUDENT) {
      return sendSuccess(res, []);
    }

    let allowedStudentIds: string[];
    if (typeof classId === 'string' && classId.trim().length > 0) {
      const classRows = await prisma.classEnrollment.findMany({
        where: {
          tenantId,
          classId: classId.trim(),
          status: { not: EnrollmentStatus.CANCELLED },
        },
        select: { studentUserId: true },
      });
      allowedStudentIds = classRows.map((r) => r.studentUserId);
    } else {
      const idSet = await getTeacherAuthorizedStudentIds(tenantId, req.user!.id);
      allowedStudentIds = Array.from(idSet);
    }

    if (allowedStudentIds.length === 0) {
      return sendSuccess(res, []);
    }

    const teacherScopedMembers = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        role: TenantRole.STUDENT,
        userId: { in: allowedStudentIds },
        ...(gradeId ? { gradeId: String(gradeId) } : {}),
        ...(parsedClassNumber !== undefined ? { classNumber: parsedClassNumber } : {}),
        ...(parsedDivision !== undefined ? { division: parsedDivision } : {}),
        ...searchFilter,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            isEmailVerified: true,
            mustChangePassword: true,
          },
        },
        grade: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
      orderBy: [{ classNumber: 'asc' }, { division: 'asc' }, { createdAt: 'asc' }],
    });

    return sendSuccess(
      res,
      teacherScopedMembers.map((m) => ({
        id: m.id,
        role: m.role,
        isActive: m.isActive,
        joinedAt: m.createdAt,
        gradeId: m.gradeId,
        classNumber: m.classNumber,
        division: m.division,
        grade: m.grade,
        user: m.user,
      }))
    );
  }

  const coordGradeId = getCoordinatorGradeId(req);

  const members = await prisma.tenantMembership.findMany({
    where: {
      tenantId,
      ...(role ? { role: role as TenantRole } : {}),
      ...(gradeId ? { gradeId: String(gradeId) } : {}),
      ...(parsedClassNumber !== undefined ? { classNumber: parsedClassNumber } : {}),
      ...(parsedDivision !== undefined ? { division: parsedDivision } : {}),
      ...searchFilter,
      ...(coordGradeId
        ? {
            OR: [
              { gradeId: coordGradeId },
              { role: TenantRole.PARENT_GUARDIAN, gradeId: null },
            ],
          }
        : {}),
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatarUrl: true,
          isEmailVerified: true,
          mustChangePassword: true,
        },
      },
      grade: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
    },
    orderBy: [{ createdAt: 'asc' }],
  });

  return sendSuccess(
    res,
    members.map((m) => ({
      id: m.id,
      role: m.role,
      isActive: m.isActive,
      joinedAt: m.createdAt,
      gradeId: m.gradeId,
      classNumber: m.classNumber,
      division: m.division,
      grade: m.grade,
      user: m.user,
    }))
  );
}

export async function getMemberById(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { memberId } = req.params;

  const member = await prisma.tenantMembership.findUnique({
    where: { id: memberId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatarUrl: true,
          isEmailVerified: true,
          mustChangePassword: true,
        },
      },
      grade: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
    },
  });

  if (!member || member.tenantId !== tenantId) {
    if (req.tenantRole === TenantRole.TEACHER) {
      throw AppError.forbidden('Access denied: teachers cannot view students from unassigned classes');
    }
    throw AppError.notFound('Member not found in this organization');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    if (member.role !== TenantRole.STUDENT) {
      throw AppError.forbidden('Teachers may only view students assigned to their classes');
    }
    await assertTeacherCanAccessStudent(tenantId, req.user!.id, member.userId);
  } else if (
    req.tenantRole === TenantRole.STUDENT ||
    req.tenantRole === TenantRole.PARENT_GUARDIAN
  ) {
    if (member.userId !== req.user?.id) {
      throw AppError.forbidden('Insufficient permissions to inspect another member');
    }
  } else {
    const coordGradeId = getCoordinatorGradeId(req);
    if (coordGradeId && member.gradeId !== coordGradeId) {
      throw AppError.forbidden('Grade coordinators can only inspect members in their assigned grade');
    }
  }

  return sendSuccess(res, {
    id: member.id,
    role: member.role,
    isActive: member.isActive,
    joinedAt: member.createdAt,
    gradeId: member.gradeId,
    classNumber: member.classNumber,
    division: member.division,
    grade: member.grade,
    user: member.user,
  });
}

export async function createMember(req: Request, res: Response): Promise<Response> {
  if (!req.tenantId) {
    throw AppError.badRequest('Tenant context required');
  }

  // Strict 6-role user creation gate:
  // Only TENANT_OWNER and TENANT_ADMIN can create users.
  // TEACHER, STUDENT, and PARENT_GUARDIAN are strictly forbidden (403).
  if (
    req.tenantRole !== TenantRole.TENANT_OWNER &&
    req.tenantRole !== TenantRole.TENANT_ADMIN
  ) {
    throw AppError.forbidden(
      'Only organization owners and administrators are permitted to create users'
    );
  }

  const rawRole = req.body?.role;
  if (rawRole === 'TENANT_OWNER') {
    throw AppError.forbidden(
      'TENANT_OWNER accounts can only be assigned by a Platform Administrator'
    );
  }
  if (req.tenantRole === TenantRole.TENANT_ADMIN && rawRole === 'TENANT_ADMIN') {
    throw AppError.forbidden(
      'TENANT_ADMIN can only create TEACHER, STUDENT, and PARENT_GUARDIAN accounts'
    );
  }

  const data = createMemberSchema.parse(req.body);
  const coordGradeId = getCoordinatorGradeId(req);

  if (data.role !== 'STUDENT' && data.division) {
    throw AppError.badRequest('Division (A–Z) segregation applies to STUDENT accounts');
  }
  if (data.role === 'STUDENT') {
    if (data.classNumber && !data.division && !data.classId) {
      throw AppError.badRequest(
        'Division (A–Z) must be selected when specifying student Class (1–10)'
      );
    }
    if (
      data.division &&
      !data.classNumber &&
      !data.gradeId &&
      !data.classId &&
      !coordGradeId
    ) {
      throw AppError.badRequest(
        'Class (1–10) must be selected when specifying student Division (A–Z)'
      );
    }
  }

  let effectiveGradeId: string | null = data.gradeId ?? null;
  let effectiveClassNumber: number | null = data.classNumber ?? null;
  let effectiveDivision: string | null = data.division ?? null;
  let resolvedGradeName: string | null = null;

  let linkedClass: {
    id: string;
    name: string;
    section: string | null;
    classCode: string;
    gradeId: string;
    grade: { id: string; name: string };
    courses: Array<{ id: string }>;
  } | null = null;

  if (data.classId) {
    if (data.role !== 'STUDENT') {
      throw AppError.badRequest('classId enrollment on user creation applies only to STUDENT accounts');
    }
    const foundClass = await prisma.schoolClass.findUnique({
      where: { id: data.classId },
      include: {
        grade: { select: { id: true, name: true, code: true, orderIndex: true } },
        courses: {
          where: { status: { not: CourseStatus.ARCHIVED } },
          select: { id: true },
        },
      },
    });
    if (!foundClass || foundClass.tenantId !== req.tenantId) {
      throw AppError.badRequest('Specified class was not found in this organization');
    }
    if (effectiveGradeId && effectiveGradeId !== foundClass.gradeId) {
      throw AppError.badRequest('Selected gradeId does not match the grade of the selected class');
    }
    effectiveGradeId = foundClass.gradeId;
    resolvedGradeName = foundClass.grade.name;
    effectiveClassNumber = effectiveClassNumber ?? extractClassNumber(foundClass.grade);
    effectiveDivision = effectiveDivision ?? normalizeSingleDivision(foundClass.section);
    linkedClass = foundClass;
  } else if (effectiveClassNumber) {
    const resolvedGrade = await resolveOrUpsertGradeByClassNumber(
      req.tenantId,
      effectiveClassNumber,
      coordGradeId
    );
    if (effectiveGradeId && effectiveGradeId !== resolvedGrade.id) {
      throw AppError.badRequest('Selected gradeId does not match the selected Class (1–10)');
    }
    effectiveGradeId = resolvedGrade.id;
    resolvedGradeName = resolvedGrade.name;
  }

  if (coordGradeId) {
    if (data.role === 'PARENT_GUARDIAN') {
      if (effectiveGradeId && effectiveGradeId !== coordGradeId) {
        throw AppError.forbidden(
          'Grade coordinators can only assign members to their own grade'
        );
      }
    } else {
      effectiveGradeId = effectiveGradeId ?? coordGradeId;
      if (effectiveGradeId !== coordGradeId) {
        throw AppError.forbidden(
          'Grade coordinators can only create members in their assigned grade'
        );
      }
    }
  }

  if (effectiveGradeId && !resolvedGradeName) {
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: effectiveGradeId, tenantId: req.tenantId },
    });
    if (!grade) {
      throw AppError.badRequest('The specified grade was not found in this organization');
    }
    resolvedGradeName = grade.name;
    if (data.role === 'STUDENT' && !effectiveClassNumber) {
      effectiveClassNumber = extractClassNumber(grade);
    }
  }

  await assertSeatAvailable(req.tenantId, data.role as TenantRole);

  const existingUserCheck = await prisma.user.findUnique({
    where: { email: data.email },
  });

  if (existingUserCheck) {
    const existingMembership = await prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: req.tenantId,
          userId: existingUserCheck.id,
        },
      },
    });

    if (existingMembership) {
      throw AppError.conflict('User is already a member of this organization');
    }
  }

  let wasCreatedUser = false;
  const membership = await withTenantEntitlementLock(req.tenantId, async (tx) => {
    await assertSeatAvailable(req.tenantId!, data.role as TenantRole, tx);

    let user = await tx.user.findUnique({
      where: { email: data.email },
    });

    if (!user) {
      const passwordHash = await hashPassword(data.password);
      user = await tx.user.create({
        data: {
          email: data.email,
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          isEmailVerified: true,
          isActive: true,
          mustChangePassword: data.mustChangePassword ?? true,
        },
      });
      wasCreatedUser = true;
    }

    // When a student is created with Class (1–10) / Grade + Division (A–Z) and no explicit classId,
    // automatically link or create the matching (Class, Division) classroom section so segregation is enforced end-to-end.
    if (data.role === 'STUDENT' && !linkedClass && effectiveGradeId && effectiveDivision) {
      const existingSectionClass = await tx.schoolClass.findFirst({
        where: {
          tenantId: req.tenantId!,
          gradeId: effectiveGradeId,
          section: effectiveDivision,
          isActive: true,
        },
        include: {
          grade: { select: { id: true, name: true } },
          courses: {
            where: { status: { not: CourseStatus.ARCHIVED } },
            select: { id: true },
          },
        },
      });

      if (existingSectionClass) {
        linkedClass = existingSectionClass;
      } else {
        const classLabel = effectiveClassNumber
          ? `Class ${effectiveClassNumber} - Division ${effectiveDivision}`
          : `${resolvedGradeName || 'Class'} - Division ${effectiveDivision}`;
        const classCode = `C${effectiveClassNumber || 'G'}-${effectiveDivision}-${generateRandomToken(2).toUpperCase()}`;
        linkedClass = await tx.schoolClass.create({
          data: {
            tenantId: req.tenantId!,
            gradeId: effectiveGradeId,
            name: classLabel,
            section: effectiveDivision,
            classCode,
            createdById: req.user!.id,
            isActive: true,
          },
          include: {
            grade: { select: { id: true, name: true } },
            courses: {
              where: { status: { not: CourseStatus.ARCHIVED } },
              select: { id: true },
            },
          },
        });
      }
    }

    const createdMembership = await tx.tenantMembership.create({
      data: {
        tenantId: req.tenantId!,
        userId: user.id,
        role: data.role as TenantRole,
        gradeId: effectiveGradeId,
        classNumber: data.role === 'STUDENT' ? effectiveClassNumber : null,
        division: data.role === 'STUDENT' ? effectiveDivision : null,
        isActive: true,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            isEmailVerified: true,
            mustChangePassword: true,
          },
        },
        grade: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    if (linkedClass) {
      await tx.classEnrollment.upsert({
        where: {
          tenantId_classId_studentUserId: {
            tenantId: req.tenantId!,
            classId: linkedClass.id,
            studentUserId: user.id,
          },
        },
        update: {
          status: EnrollmentStatus.ACTIVE,
          enrolledById: req.user?.id ?? null,
          enrollmentMethod: data.sendEnrollmentEmail ? 'EMAIL_INVITE' : 'MANUAL',
          ...(data.sendEnrollmentEmail ? { inviteEmailSentAt: new Date() } : {}),
        },
        create: {
          tenantId: req.tenantId!,
          classId: linkedClass.id,
          studentUserId: user.id,
          enrolledById: req.user?.id ?? null,
          enrollmentMethod: data.sendEnrollmentEmail ? 'EMAIL_INVITE' : 'MANUAL',
          inviteEmailSentAt: data.sendEnrollmentEmail ? new Date() : null,
          status: EnrollmentStatus.ACTIVE,
        },
      });

      if (linkedClass.courses.length > 0) {
        await tx.enrollment.createMany({
          data: linkedClass.courses.map((c) => ({
            tenantId: req.tenantId!,
            courseId: c.id,
            userId: user!.id,
            status: EnrollmentStatus.ACTIVE,
          })),
          skipDuplicates: true,
        });
      }
    }

    return createdMembership;
  });

  let emailDelivery = null;
  if (linkedClass && data.sendEnrollmentEmail) {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.tenantId },
      select: { name: true },
    });
    if (tenant) {
      emailDelivery = await sendClassEnrollmentEmail({
        to: membership.user.email,
        studentFirstName: membership.user.firstName,
        tenantName: tenant.name,
        className: linkedClass.name,
        section: linkedClass.section,
        gradeName: linkedClass.grade.name,
        classCode: linkedClass.classCode,
        temporaryPassword: wasCreatedUser ? data.password : null,
      });
    }
  }

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: req.tenantId,
    action: 'TENANT_MEMBER_CREATED',
    entityType: 'TenantMembership',
    entityId: membership.id,
    metadata: {
      email: data.email,
      role: data.role,
      gradeId: effectiveGradeId,
      classNumber: membership.classNumber,
      division: membership.division,
      classId: linkedClass?.id ?? null,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      id: membership.id,
      role: membership.role,
      isActive: membership.isActive,
      joinedAt: membership.createdAt,
      gradeId: membership.gradeId,
      classNumber: membership.classNumber,
      division: membership.division,
      grade: membership.grade,
      user: membership.user,
      ...(linkedClass ? { enrolledClassId: linkedClass.id } : {}),
      ...(emailDelivery ? { emailDelivery } : {}),
    },
    201
  );
}

export async function updateMember(req: Request, res: Response): Promise<Response> {
  const { memberId } = req.params;
  if (req.body?.role === 'TENANT_OWNER') {
    throw AppError.forbidden('Cannot promote a member to TENANT_OWNER');
  }
  const data = updateMemberSchema.parse(req.body);

  const targetMember = await prisma.tenantMembership.findUnique({
    where: { id: memberId },
  });

  if (!targetMember || targetMember.tenantId !== req.tenantId) {
    throw AppError.notFound('Member not found in this organization');
  }

  if (targetMember.role === TenantRole.TENANT_OWNER && data.role) {
    throw AppError.badRequest('The organization owner cannot be demoted');
  }

  // TENANT_ADMIN cannot modify TENANT_OWNER or TENANT_ADMIN, nor promote anyone to TENANT_ADMIN
  if (req.tenantRole === TenantRole.TENANT_ADMIN) {
    if (
      targetMember.role === TenantRole.TENANT_OWNER ||
      targetMember.role === TenantRole.TENANT_ADMIN
    ) {
      throw AppError.forbidden(
        'Administrators cannot modify organization owner or administrator accounts'
      );
    }
    if (data.role === 'TENANT_ADMIN') {
      throw AppError.forbidden('Administrators cannot promote members to TENANT_ADMIN');
    }
  }

  const coordGradeId = getCoordinatorGradeId(req);
  if (coordGradeId) {
    if (
      targetMember.gradeId !== coordGradeId &&
      !(targetMember.role === TenantRole.PARENT_GUARDIAN && targetMember.gradeId === null)
    ) {
      throw AppError.forbidden(
        'Grade coordinators can only modify members within their assigned grade'
      );
    }
    if (data.gradeId !== undefined && data.gradeId !== coordGradeId) {
      throw AppError.forbidden(
        'Grade coordinators cannot move members outside their assigned grade'
      );
    }
  }

  if (data.email) {
    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });
    if (existingUser && existingUser.id !== targetMember.userId) {
      throw AppError.conflict('A user with this email address already exists');
    }
  }

  let nextGradeId: string | null | undefined = data.gradeId;
  let nextClassNumber: number | null | undefined = data.classNumber;
  const nextDivision: string | null | undefined = data.division;
  let nextGradeName: string | null = null;

  if (nextClassNumber !== undefined && nextClassNumber !== null) {
    const resolvedGrade = await resolveOrUpsertGradeByClassNumber(
      req.tenantId!,
      nextClassNumber,
      coordGradeId
    );
    nextGradeId = resolvedGrade.id;
    nextGradeName = resolvedGrade.name;
  } else if (nextGradeId) {
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: nextGradeId, tenantId: req.tenantId },
    });
    if (!grade) {
      throw AppError.badRequest('The specified grade was not found in this organization');
    }
    nextGradeName = grade.name;
    if (nextClassNumber === undefined) {
      nextClassNumber = extractClassNumber(grade);
    }
  } else if (nextGradeId === null) {
    nextClassNumber = null;
  }

  let newPasswordHash: string | undefined = undefined;
  if (data.password && data.password.trim().length > 0) {
    newPasswordHash = await hashPassword(data.password);
  }

  if (
    data.firstName !== undefined ||
    data.lastName !== undefined ||
    data.email !== undefined ||
    newPasswordHash !== undefined ||
    data.mustChangePassword !== undefined
  ) {
    await prisma.user.update({
      where: { id: targetMember.userId },
      data: {
        ...(data.firstName ? { firstName: data.firstName } : {}),
        ...(data.lastName ? { lastName: data.lastName } : {}),
        ...(data.email ? { email: data.email } : {}),
        ...(newPasswordHash ? { passwordHash: newPasswordHash } : {}),
        ...(data.mustChangePassword !== undefined
          ? { mustChangePassword: data.mustChangePassword }
          : {}),
      },
    });

    if (newPasswordHash) {
      await prisma.session.deleteMany({
        where: { userId: targetMember.userId },
      });
    }
  }

  const nextRole = (data.role as TenantRole | undefined) ?? targetMember.role;
  if (nextRole !== TenantRole.STUDENT && data.division) {
    throw AppError.badRequest('Division (A–Z) segregation applies to STUDENT accounts');
  }
  const resultingDivision =
    nextDivision !== undefined ? nextDivision : targetMember.division;
  const resultingClassNumber =
    nextClassNumber !== undefined ? nextClassNumber : targetMember.classNumber;
  const resultingGradeId =
    nextGradeId !== undefined ? nextGradeId : targetMember.gradeId;

  if (nextRole === TenantRole.STUDENT) {
    if (data.classNumber !== undefined && data.classNumber !== null && !resultingDivision) {
      throw AppError.badRequest(
        'Division (A–Z) must be selected when specifying student Class (1–10)'
      );
    }
    if (
      data.division !== undefined &&
      data.division !== null &&
      !resultingClassNumber &&
      !resultingGradeId
    ) {
      throw AppError.badRequest(
        'Class (1–10) must be selected when specifying student Division (A–Z)'
      );
    }
  }

  const nextActive = data.isActive ?? targetMember.isActive;
  const needsSeat = nextActive && (!targetMember.isActive || nextRole !== targetMember.role);
  const updated = await withTenantEntitlementLock(req.tenantId!, async (tx) => {
    if (needsSeat) {
      await assertSeatAvailable(req.tenantId!, nextRole, tx);
    }

    const effectiveUpdatedGradeId =
      nextGradeId !== undefined ? nextGradeId : targetMember.gradeId;
    const effectiveUpdatedClassNumber =
      nextRole === TenantRole.STUDENT
        ? nextClassNumber !== undefined
          ? nextClassNumber
          : targetMember.classNumber
        : null;
    const effectiveUpdatedDivision =
      nextRole === TenantRole.STUDENT
        ? nextDivision !== undefined
          ? nextDivision
          : targetMember.division
        : null;

    if (
      nextRole === TenantRole.STUDENT &&
      (nextClassNumber !== undefined || nextDivision !== undefined) &&
      effectiveUpdatedGradeId &&
      effectiveUpdatedDivision
    ) {
      let targetClass = await tx.schoolClass.findFirst({
        where: {
          tenantId: req.tenantId!,
          gradeId: effectiveUpdatedGradeId,
          section: effectiveUpdatedDivision,
          isActive: true,
        },
        include: {
          courses: {
            where: { status: { not: CourseStatus.ARCHIVED } },
            select: { id: true },
          },
        },
      });

      if (!targetClass) {
        const label = effectiveUpdatedClassNumber
          ? `Class ${effectiveUpdatedClassNumber} - Division ${effectiveUpdatedDivision}`
          : `${nextGradeName || 'Class'} - Division ${effectiveUpdatedDivision}`;
        targetClass = await tx.schoolClass.create({
          data: {
            tenantId: req.tenantId!,
            gradeId: effectiveUpdatedGradeId,
            name: label,
            section: effectiveUpdatedDivision,
            classCode: `C${effectiveUpdatedClassNumber || 'G'}-${effectiveUpdatedDivision}-${generateRandomToken(2).toUpperCase()}`,
            createdById: req.user!.id,
            isActive: true,
          },
          include: {
            courses: {
              where: { status: { not: CourseStatus.ARCHIVED } },
              select: { id: true },
            },
          },
        });
      }

      // Cancel previous division enrollments so the student is strictly segregated into their new Class & Division
      await tx.classEnrollment.updateMany({
        where: {
          tenantId: req.tenantId!,
          studentUserId: targetMember.userId,
          classId: { not: targetClass.id },
          status: EnrollmentStatus.ACTIVE,
        },
        data: { status: EnrollmentStatus.CANCELLED },
      });

      await tx.enrollment.updateMany({
        where: {
          tenantId: req.tenantId!,
          userId: targetMember.userId,
          status: EnrollmentStatus.ACTIVE,
          course: {
            classId: { not: null },
            NOT: { classId: targetClass.id },
          },
        },
        data: { status: EnrollmentStatus.CANCELLED },
      });

      await tx.classEnrollment.upsert({
        where: {
          tenantId_classId_studentUserId: {
            tenantId: req.tenantId!,
            classId: targetClass.id,
            studentUserId: targetMember.userId,
          },
        },
        update: {
          status: EnrollmentStatus.ACTIVE,
          enrolledById: req.user?.id ?? null,
        },
        create: {
          tenantId: req.tenantId!,
          classId: targetClass.id,
          studentUserId: targetMember.userId,
          enrolledById: req.user?.id ?? null,
          enrollmentMethod: 'MANUAL',
          status: EnrollmentStatus.ACTIVE,
        },
      });

      if (targetClass.courses.length > 0) {
        for (const c of targetClass.courses) {
          await tx.enrollment.upsert({
            where: {
              tenantId_userId_courseId: {
                tenantId: req.tenantId!,
                userId: targetMember.userId,
                courseId: c.id,
              },
            },
            update: { status: EnrollmentStatus.ACTIVE },
            create: {
              tenantId: req.tenantId!,
              userId: targetMember.userId,
              courseId: c.id,
              status: EnrollmentStatus.ACTIVE,
            },
          });
        }
      }
    }

    return tx.tenantMembership.update({
      where: { id: memberId },
      data: {
        ...(data.role ? { role: data.role as TenantRole } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(nextGradeId !== undefined ? { gradeId: nextGradeId } : {}),
        classNumber: effectiveUpdatedClassNumber,
        division: effectiveUpdatedDivision,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            isEmailVerified: true,
            mustChangePassword: true,
          },
        },
        grade: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });
  });

  invalidateSessionsForUser(targetMember.userId);

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: req.tenantId,
    action: 'TENANT_MEMBER_UPDATED',
    entityType: 'TenantMembership',
    entityId: memberId,
    metadata: {
      role: updated.role,
      isActive: updated.isActive,
      gradeId: updated.gradeId,
      classNumber: updated.classNumber,
      division: updated.division,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    member: updated,
    message: 'Member updated successfully',
  });
}

export async function listGrades(req: Request, res: Response): Promise<Response> {
  const grades = await prisma.gradeLevel.findMany({
    where: { tenantId: req.tenantId },
    orderBy: { orderIndex: 'asc' },
    include: {
      _count: {
        select: {
          memberships: true,
          courses: true,
          schoolClasses: true,
        },
      },
    },
  });
  return sendSuccess(res, grades);
}

export async function createGrade(req: Request, res: Response): Promise<Response> {
  const data = createGradeSchema.parse(req.body);

  const existing = await prisma.gradeLevel.findUnique({
    where: {
      tenantId_name: {
        tenantId: req.tenantId!,
        name: data.name,
      },
    },
  });

  if (existing) {
    throw AppError.conflict('A grade or cohort with this name already exists in this school');
  }

  const grade = await prisma.gradeLevel.create({
    data: {
      tenantId: req.tenantId!,
      name: data.name,
      code: data.code,
      description: data.description,
      orderIndex: data.orderIndex,
    },
  });

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: req.tenantId,
    action: 'GRADE_LEVEL_CREATED',
    entityType: 'GradeLevel',
    entityId: grade.id,
    metadata: { name: grade.name, code: grade.code },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, grade, 201);
}

export async function updateGrade(req: Request, res: Response): Promise<Response> {
  const { gradeId } = req.params;
  const data = updateGradeSchema.parse(req.body);

  const existing = await prisma.gradeLevel.findUnique({
    where: { id: gradeId },
  });

  if (!existing || existing.tenantId !== req.tenantId) {
    throw AppError.notFound('Grade level not found in this school');
  }

  if (data.name && data.name !== existing.name) {
    const duplicate = await prisma.gradeLevel.findUnique({
      where: {
        tenantId_name: {
          tenantId: req.tenantId!,
          name: data.name,
        },
      },
    });
    if (duplicate) {
      throw AppError.conflict('A grade with this name already exists in this school');
    }
  }

  const updated = await prisma.gradeLevel.update({
    where: { id: gradeId },
    data: {
      ...(data.name ? { name: data.name } : {}),
      ...(data.code !== undefined ? { code: data.code } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
  });

  return sendSuccess(res, updated);
}

export async function deleteGrade(req: Request, res: Response): Promise<Response> {
  const { gradeId } = req.params;

  const existing = await prisma.gradeLevel.findUnique({
    where: { id: gradeId },
  });

  if (!existing || existing.tenantId !== req.tenantId) {
    throw AppError.notFound('Grade level not found in this school');
  }

  await prisma.gradeLevel.delete({
    where: { id: gradeId },
  });

  return sendSuccess(res, { message: 'Grade level deleted successfully' });
}

export async function deleteMember(req: Request, res: Response): Promise<Response> {
  const { memberId } = req.params;

  const targetMember = await prisma.tenantMembership.findUnique({
    where: { id: memberId },
  });

  if (!targetMember || targetMember.tenantId !== req.tenantId) {
    throw AppError.notFound('Member not found in this organization');
  }

  if (targetMember.role === TenantRole.TENANT_OWNER) {
    throw AppError.badRequest('The organization owner cannot be deleted');
  }

  if (
    req.tenantRole === TenantRole.TENANT_ADMIN &&
    targetMember.role === TenantRole.TENANT_ADMIN
  ) {
    throw AppError.forbidden('Administrators cannot remove other administrators');
  }

  const coordGradeId = getCoordinatorGradeId(req);
  if (coordGradeId) {
    if (
      targetMember.gradeId !== coordGradeId &&
      !(targetMember.role === TenantRole.PARENT_GUARDIAN && targetMember.gradeId === null)
    ) {
      throw AppError.forbidden(
        'Grade coordinators can only remove members within their assigned grade'
      );
    }
  }

  if (targetMember.userId === req.user?.id) {
    throw AppError.badRequest('You cannot delete your own membership from this action');
  }

  await prisma.tenantMembership.delete({
    where: { id: memberId },
  });
  invalidateSessionsForUser(targetMember.userId);

  await createAuditEvent({
    userId: req.user?.id,
    tenantId: req.tenantId,
    action: 'TENANT_MEMBER_DELETED',
    entityType: 'TenantMembership',
    entityId: memberId,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    message: 'Member removed successfully',
  });
}
