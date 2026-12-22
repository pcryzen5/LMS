import { CourseStatus, EnrollmentStatus, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { sendClassEnrollmentEmail } from '../../integrations/email/index.js';
import { assertLearnerOrStaff } from '../../middleware/phase4Tenancy.js';
import {
  assertCoordinatorGradeScope,
  getCoordinatorGradeId,
} from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  assertSeatAvailable,
  assertWithinLimit,
  ENTITLEMENT_KEYS,
  getTenantBillingState,
  withTenantEntitlementLock,
} from '../../services/billing/entitlementService.js';
import {
  assertTeacherCanAccessClass,
  assertTeacherCanAccessStudent,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { generateRandomToken, hashPassword } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { invalidateTeacherScopeCache } from '../../utils/requestCache.js';
import { sendSuccess } from '../../utils/response.js';

export const DEFAULT_FIVE_SUBJECTS = [
  { name: 'Mathematics', code: 'MATH', description: 'Arithmetic, algebra, geometry, and problem solving' },
  { name: 'Science', code: 'SCI', description: 'Physics, chemistry, biology, and scientific inquiry' },
  { name: 'English', code: 'ENG', description: 'Reading comprehension, grammar, writing, and literature' },
  { name: 'Social Studies', code: 'SST', description: 'History, geography, civics, and global awareness' },
  { name: 'Computer & IT', code: 'CS-IT', description: 'Programming, digital literacy, and information technology' },
] as const;

const createSubjectSchema = z.object({
  name: z.string().min(2, 'Subject name must be at least 2 characters').max(100).trim(),
  code: z
    .string()
    .min(2, 'Subject code must be at least 2 characters')
    .max(24)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '-')),
  description: z.string().max(500).optional().nullable(),
  gradeId: z.string().uuid().optional().nullable(),
});

const updateSubjectSchema = createSubjectSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const subjectTeacherAssignmentInputSchema = z.object({
  subjectId: z.string().uuid(),
  teacherUserIds: z.array(z.string().uuid()).min(1),
});

const createClassSchema = z.object({
  name: z.string().min(2, 'Class name must be at least 2 characters').max(120).trim(),
  section: z.string().max(30).trim().optional().nullable(),
  gradeId: z.string().uuid('Valid gradeId is required'),
  academicYear: z.string().max(30).trim().optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
  classCode: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Class code may only contain letters, numbers, hyphens, and underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  createSubjectCourses: z.boolean().optional().default(false),
  subjectAssignments: z.array(subjectTeacherAssignmentInputSchema).optional().default([]),
});

const updateClassSchema = z.object({
  name: z.string().min(2).max(120).trim().optional(),
  section: z.string().max(30).trim().optional().nullable(),
  academicYear: z.string().max(30).trim().optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
});

const putSubjectTeachersSchema = z.object({
  teacherUserIds: z.array(z.string().uuid()).max(25),
  createCourseIfMissing: z.boolean().optional().default(false),
});

const postClassTeachersSchema = z
  .object({
    subjectId: z.string().uuid(),
    teacherUserId: z.string().uuid().optional(),
    teacherUserIds: z.array(z.string().uuid()).optional(),
    createCourseIfMissing: z.boolean().optional().default(false),
  })
  .refine(
    (d) => Boolean(d.teacherUserId) || Boolean(d.teacherUserIds && d.teacherUserIds.length > 0),
    { message: 'Provide teacherUserId or teacherUserIds' }
  );

const enrollStudentSchema = z
  .object({
    studentUserId: z.string().uuid().optional(),
    email: z
      .string()
      .email('Valid student email is required')
      .transform((e) => e.toLowerCase().trim())
      .optional(),
    firstName: z.string().min(1).max(80).trim().optional(),
    lastName: z.string().min(1).max(80).trim().optional(),
    password: z.string().min(4, 'Password must be at least 4 characters').max(128).optional(),
    sendInviteEmail: z.boolean().optional().default(false),
    syncGrade: z.boolean().optional().default(false),
  })
  .refine((d) => Boolean(d.studentUserId) || Boolean(d.email), {
    message: 'Either studentUserId or student email is required',
  });

const bulkEnrollClassStudentsSchema = z
  .object({
    studentUserIds: z.array(z.string().uuid()).max(500).optional(),
    selectAllFiltered: z.boolean().optional().default(false),
    classNumber: z.coerce
      .number()
      .int('Class must be between 1 and 10')
      .min(1, 'Class must be between 1 and 10')
      .max(10, 'Class must be between 1 and 10')
      .optional(),
    division: z
      .string()
      .trim()
      .regex(/^[A-Za-z]$/, 'Division must be a single letter from A to Z')
      .transform((d) => d.toUpperCase())
      .optional(),
    search: z.string().max(120).trim().optional(),
    syncGrade: z.boolean().optional().default(true),
  })
  .refine(
    (d) => Boolean(d.selectAllFiltered) || Boolean(d.studentUserIds && d.studentUserIds.length > 0),
    { message: 'Provide studentUserIds or set selectAllFiltered=true' }
  );

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

function buildClassCode(gradeCodeOrName: string, section?: string | null): string {
  const prefix = gradeCodeOrName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'CLS';
  const sec = section ? section.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) : 'SEC';
  const suffix = generateRandomToken(2).toUpperCase();
  return `${prefix}-${sec}-${suffix}`;
}

function extractClassNumberFromGrade(grade: {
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
  if (match) {
    return Number(match[1]);
  }
  return null;
}

function normalizeSingleLetterDivision(section?: string | null): string | null {
  if (!section) return null;
  const trimmed = section.trim().toUpperCase();
  return /^[A-Z]$/.test(trimmed) ? trimmed : null;
}

async function validateTeachersInTenant(tenantId: string, teacherUserIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(teacherUserIds));
  if (uniqueIds.length === 0) return;

  const memberships = await prisma.tenantMembership.findMany({
    where: {
      tenantId,
      userId: { in: uniqueIds },
      role: TenantRole.TEACHER,
      isActive: true,
    },
    select: { userId: true },
  });

  if (memberships.length !== uniqueIds.length) {
    throw AppError.badRequest(
      'One or more specified users are not active TEACHER members of this organization'
    );
  }
}

// -------------------------------------------------------------
// GRADES 1–10 BOOTSTRAP
// -------------------------------------------------------------

export async function bootstrapGradesOneToTen(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const coordGradeId = getCoordinatorGradeId(req);
  if (coordGradeId) {
    throw AppError.forbidden('Only school-wide administrators or owners can bootstrap all grades');
  }

  const createdOrUpdated = await prisma.$transaction(async (tx) => {
    const items = [];
    for (let i = 1; i <= 10; i++) {
      const name = `Grade ${i}`;
      const code = `G${i}`;
      const grade = await tx.gradeLevel.upsert({
        where: { tenantId_name: { tenantId, name } },
        update: { code, orderIndex: i, isActive: true },
        create: {
          tenantId,
          name,
          code,
          description: `School Grade ${i}`,
          orderIndex: i,
          isActive: true,
        },
      });
      items.push(grade);
    }
    return items;
  });

  await createAuditEvent({
    tenantId,
    userId: req.user?.id,
    action: 'GRADE_LEVELS_BOOTSTRAPPED',
    entityType: 'GradeLevel',
    metadata: { count: createdOrUpdated.length },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { grades: createdOrUpdated, count: createdOrUpdated.length }, 201);
}

// -------------------------------------------------------------
// SUBJECTS (5 CORE SUBJECTS + CUSTOM)
// -------------------------------------------------------------

export async function listSubjects(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const gradeId = typeof req.query.gradeId === 'string' ? req.query.gradeId : undefined;
  const assignedOnly = req.query.assignedOnly === 'true';

  let assignedSubjectIds: string[] | undefined;
  if (req.tenantRole === TenantRole.TEACHER && assignedOnly) {
    const scope = await getTeacherAssignedScope(tenantId, req.user!.id);
    const set = new Set<string>();
    for (const pair of scope.classSubjectPairs) {
      set.add(pair.subjectId);
    }
    assignedSubjectIds = Array.from(set);
  }

  const subjects = await prisma.subject.findMany({
    where: {
      tenantId,
      ...(gradeId ? { OR: [{ gradeId }, { gradeId: null }] } : {}),
      ...(assignedSubjectIds ? { id: { in: assignedSubjectIds } } : {}),
    },
    orderBy: [{ name: 'asc' }],
    include: {
      grade: { select: { id: true, name: true, code: true } },
      _count: { select: { classTeachers: true, courses: true } },
    },
  });

  return sendSuccess(res, subjects);
}

export async function createSubject(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createSubjectSchema.parse(req.body);

  if (data.gradeId !== undefined && data.gradeId !== null) {
    assertCoordinatorGradeScope(
      req,
      data.gradeId,
      'Grade coordinators can only create subjects for their assigned grade'
    );
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: data.gradeId, tenantId },
    });
    if (!grade) {
      throw AppError.badRequest('Specified grade was not found in this organization');
    }
  } else if (getCoordinatorGradeId(req)) {
    throw AppError.forbidden('Grade coordinators cannot create school-wide subjects');
  }

  const existing = await prisma.subject.findUnique({
    where: { tenantId_code: { tenantId, code: data.code } },
  });
  if (existing) {
    throw AppError.conflict(`A subject with code ${data.code} already exists in this school`);
  }

  const subject = await prisma.subject.create({
    data: {
      tenantId,
      name: data.name,
      code: data.code,
      description: data.description ?? null,
      gradeId: data.gradeId ?? null,
      isActive: true,
    },
    include: {
      grade: { select: { id: true, name: true, code: true } },
    },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'SUBJECT_CREATED',
    entityType: 'Subject',
    entityId: subject.id,
    metadata: { name: subject.name, code: subject.code, gradeId: subject.gradeId },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, subject, 201);
}

export async function bootstrapSubjects(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  if (getCoordinatorGradeId(req)) {
    throw AppError.forbidden('Only school-wide administrators or owners can bootstrap subjects');
  }

  const subjects = await prisma.$transaction(async (tx) => {
    const out = [];
    for (const def of DEFAULT_FIVE_SUBJECTS) {
      const s = await tx.subject.upsert({
        where: { tenantId_code: { tenantId, code: def.code } },
        update: { name: def.name, description: def.description, isActive: true },
        create: {
          tenantId,
          name: def.name,
          code: def.code,
          description: def.description,
          isActive: true,
        },
      });
      out.push(s);
    }
    return out;
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'SUBJECTS_BOOTSTRAPPED',
    entityType: 'Subject',
    metadata: { count: subjects.length },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { subjects, count: subjects.length }, 201);
}

export async function updateSubject(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { subjectId } = req.params;
  const data = updateSubjectSchema.parse(req.body);

  const existing = await prisma.subject.findUnique({ where: { id: subjectId } });
  if (!existing) {
    throw AppError.notFound('Subject not found');
  }
  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  assertCoordinatorGradeScope(req, existing.gradeId);

  if (data.code && data.code !== existing.code) {
    const dup = await prisma.subject.findUnique({
      where: { tenantId_code: { tenantId, code: data.code } },
    });
    if (dup) {
      throw AppError.conflict(`A subject with code ${data.code} already exists`);
    }
  }

  const updated = await prisma.subject.update({
    where: { id: subjectId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.code !== undefined ? { code: data.code } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.gradeId !== undefined ? { gradeId: data.gradeId } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
  });

  return sendSuccess(res, updated);
}

export async function deleteSubject(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { subjectId } = req.params;

  const existing = await prisma.subject.findUnique({ where: { id: subjectId } });
  if (!existing) {
    throw AppError.notFound('Subject not found');
  }
  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  assertCoordinatorGradeScope(req, existing.gradeId);

  await prisma.subject.delete({ where: { id: subjectId } });
  return sendSuccess(res, { message: 'Subject deleted successfully' });
}

// -------------------------------------------------------------
// GOOGLE CLASSROOM-STYLE CLASSES & SUBJECT-TEACHER ASSIGNMENTS
// -------------------------------------------------------------

function formatClassResponse(
  c: {
    id: string;
    tenantId: string;
    gradeId: string;
    name: string;
    section: string | null;
    classCode: string;
    academicYear: string | null;
    description: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    grade: { id: string; name: string; code: string | null };
    subjectTeachers: Array<{
      id: string;
      subjectId: string;
      teacherUserId: string;
      subject: { id: string; name: string; code: string };
      teacher: { id: string; firstName: string; lastName: string; email: string };
    }>;
    courses?: Array<{
      id: string;
      title: string;
      slug: string;
      status: CourseStatus;
      subjectId: string | null;
      subject: { id: string; name: string; code: string } | null;
      courseTeachers?: Array<{
        teacher: { id: string; firstName: string; lastName: string; email: string };
      }>;
      _count?: { enrollments: number };
    }>;
    _count?: { enrollments: number; courses: number };
  },
  callerTeacherUserId?: string,
  enrolledCourseIds?: Set<string>
) {
  const bySubjectMap = new Map<
    string,
    {
      subject: { id: string; name: string; code: string };
      teachers: Array<{ id: string; firstName: string; lastName: string; email: string }>;
    }
  >();

  for (const st of c.subjectTeachers) {
    let entry = bySubjectMap.get(st.subjectId);
    if (!entry) {
      entry = { subject: st.subject, teachers: [] };
      bySubjectMap.set(st.subjectId, entry);
    }
    entry.teachers.push(st.teacher);
  }

  const assignedSubjectIds = callerTeacherUserId
    ? new Set(
        c.subjectTeachers
          .filter((st) => st.teacherUserId === callerTeacherUserId)
          .map((st) => st.subjectId)
      )
    : null;

  const formattedCourses = (c.courses ?? [])
    .filter((course) => {
      if (callerTeacherUserId) {
        const directTeacherMatch = course.courseTeachers?.some(
          (ct) => ct.teacher.id === callerTeacherUserId
        );
        if (directTeacherMatch) return true;
        if (!course.subjectId) {
          return (course.courseTeachers?.length ?? 0) === 0;
        }
        return assignedSubjectIds!.has(course.subjectId);
      }
      if (enrolledCourseIds) {
        return course.status === CourseStatus.PUBLISHED && enrolledCourseIds.has(course.id);
      }
      return true;
    })
    .map((course) => {
      const merged = new Map<
        string,
        { id: string; firstName: string; lastName: string; email: string }
      >();
      for (const ct of course.courseTeachers ?? []) {
        merged.set(ct.teacher.id, ct.teacher);
      }
      if (course.subjectId) {
        for (const st of c.subjectTeachers) {
          if (st.subjectId === course.subjectId) {
            merged.set(st.teacher.id, st.teacher);
          }
        }
      }
      return {
        id: course.id,
        title: course.title,
        slug: course.slug,
        status: course.status,
        subjectId: course.subjectId,
        subject: course.subject,
        teachers: Array.from(merged.values()),
        enrolledCount: course._count?.enrollments ?? 0,
      };
    });

  const mySubjects = callerTeacherUserId
    ? c.subjectTeachers
        .filter((st) => st.teacherUserId === callerTeacherUserId)
        .map((st) => st.subject)
    : undefined;

  return {
    id: c.id,
    tenantId: c.tenantId,
    gradeId: c.gradeId,
    name: c.name,
    section: c.section,
    classCode: c.classCode,
    academicYear: c.academicYear,
    description: c.description,
    isActive: c.isActive,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    grade: c.grade,
    subjectAssignments: Array.from(bySubjectMap.values()),
    subjectTeachers: c.subjectTeachers,
    courses: formattedCourses,
    ...(mySubjects ? { mySubjects } : {}),
    studentCount: c._count?.enrollments ?? 0,
    courseCount: c._count?.courses ?? formattedCourses.length,
  };
}

export async function listClasses(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const gradeIdFilter = typeof req.query.gradeId === 'string' ? req.query.gradeId : undefined;
  const coordGradeId = getCoordinatorGradeId(req);

  const where: Record<string, unknown> = {
    tenantId,
    ...(gradeIdFilter ? { gradeId: gradeIdFilter } : {}),
    ...(coordGradeId ? { gradeId: coordGradeId } : {}),
  };

  let studentEnrolledCourseIds: Set<string> | undefined;
  if (req.tenantRole === TenantRole.TEACHER) {
    where.OR = [
      {
        subjectTeachers: {
          some: {
            tenantId,
            teacherUserId: req.user!.id,
          },
        },
      },
      {
        courses: {
          some: {
            tenantId,
            courseTeachers: {
              some: {
                tenantId,
                teacherUserId: req.user!.id,
              },
            },
          },
        },
      },
    ];
  } else if (req.tenantRole === TenantRole.STUDENT) {
    where.enrollments = {
      some: {
        tenantId,
        studentUserId: req.user!.id,
        status: { not: EnrollmentStatus.CANCELLED },
      },
    };
    const studentEnrollments = await prisma.enrollment.findMany({
      where: {
        tenantId,
        userId: req.user!.id,
        status: { not: EnrollmentStatus.CANCELLED },
      },
      select: { courseId: true },
    });
    studentEnrolledCourseIds = new Set(studentEnrollments.map((e) => e.courseId));
  }

  const classes = await prisma.schoolClass.findMany({
    where,
    orderBy: [{ grade: { orderIndex: 'asc' } }, { name: 'asc' }],
    include: {
      grade: { select: { id: true, name: true, code: true } },
      subjectTeachers: {
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      courses: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
          subjectId: true,
          subject: { select: { id: true, name: true, code: true } },
          courseTeachers: {
            select: {
              teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
          _count: {
            select: {
              enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
            },
          },
        },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
          courses: true,
        },
      },
    },
  });

  const callerTeacherId = req.tenantRole === TenantRole.TEACHER ? req.user!.id : undefined;
  return sendSuccess(
    res,
    classes.map((c) => formatClassResponse(c, callerTeacherId, studentEnrolledCourseIds))
  );
}

export async function createClass(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createClassSchema.parse(req.body);

  assertCoordinatorGradeScope(
    req,
    data.gradeId,
    'Grade coordinators can only create classes in their assigned grade'
  );

  const grade = await prisma.gradeLevel.findFirst({
    where: { id: data.gradeId, tenantId },
  });
  if (!grade) {
    throw AppError.badRequest('Specified grade was not found in this organization');
  }

  const duplicateName = await prisma.schoolClass.findUnique({
    where: {
      tenantId_gradeId_name: {
        tenantId,
        gradeId: data.gradeId,
        name: data.name,
      },
    },
  });
  if (duplicateName) {
    throw AppError.conflict('A class with this name already exists in the selected grade');
  }

  // Validate subjectAssignments if supplied
  const uniqueSubjectIds = Array.from(new Set(data.subjectAssignments.map((s) => s.subjectId)));
  const allTeacherIds = Array.from(
    new Set(data.subjectAssignments.flatMap((s) => s.teacherUserIds))
  );

  let subjectsById = new Map<string, { id: string; name: string; code: string }>();
  if (uniqueSubjectIds.length > 0) {
    const subjects = await prisma.subject.findMany({
      where: { tenantId, id: { in: uniqueSubjectIds }, isActive: true },
      select: { id: true, name: true, code: true },
    });
    if (subjects.length !== uniqueSubjectIds.length) {
      throw AppError.badRequest('One or more subjects were not found in this organization');
    }
    subjectsById = new Map(subjects.map((s) => [s.id, s]));
  }

  await validateTeachersInTenant(tenantId, allTeacherIds);

  const classCode = data.classCode ?? buildClassCode(grade.code || grade.name, data.section);
  const existingCode = await prisma.schoolClass.findUnique({
    where: { tenantId_classCode: { tenantId, classCode } },
  });
  if (existingCode) {
    throw AppError.conflict('A class with this class code already exists in this organization');
  }

  const created = await withTenantEntitlementLock(tenantId, async (tx) => {
    if (data.createSubjectCourses && uniqueSubjectIds.length > 0) {
      const state = await getTenantBillingState(tenantId, tx);
      const existingCourses = await tx.course.count({ where: { tenantId } });
      assertWithinLimit(
        state,
        ENTITLEMENT_KEYS.MAX_COURSES,
        existingCourses + uniqueSubjectIds.length - 1
      );
    }

    const schoolClass = await tx.schoolClass.create({
      data: {
        tenantId,
        gradeId: data.gradeId,
        name: data.name,
        section: data.section ?? null,
        classCode,
        academicYear: data.academicYear ?? null,
        description: data.description ?? null,
        createdById: req.user!.id,
        isActive: true,
      },
    });

    for (const assignment of data.subjectAssignments) {
      const dedupedTeachers = Array.from(new Set(assignment.teacherUserIds));
      await tx.classSubjectTeacher.createMany({
        data: dedupedTeachers.map((teacherUserId) => ({
          tenantId,
          classId: schoolClass.id,
          subjectId: assignment.subjectId,
          teacherUserId,
          assignedById: req.user!.id,
        })),
        skipDuplicates: true,
      });

      if (data.createSubjectCourses && dedupedTeachers.length > 0) {
        const subj = subjectsById.get(assignment.subjectId)!;
        const courseSlug = `${slugify(schoolClass.name)}-${slugify(subj.code)}-${generateRandomToken(2)}`;
        await tx.course.create({
          data: {
            tenantId,
            authorId: dedupedTeachers[0],
            gradeId: data.gradeId,
            classId: schoolClass.id,
            subjectId: subj.id,
            title: `${schoolClass.name} — ${subj.name}`,
            slug: courseSlug,
            summary: `${subj.name} classroom stream for ${schoolClass.name}`,
            category: subj.name,
            targetGrade: grade.name,
            status: CourseStatus.PUBLISHED,
            publishedAt: new Date(),
          },
        });
      }
    }

    return tx.schoolClass.findUniqueOrThrow({
      where: { id: schoolClass.id },
      include: {
        grade: { select: { id: true, name: true, code: true } },
        subjectTeachers: {
          include: {
            subject: { select: { id: true, name: true, code: true } },
            teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        _count: {
          select: {
            enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
            courses: true,
          },
        },
      },
    });
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'SCHOOL_CLASS_CREATED',
    entityType: 'SchoolClass',
    entityId: created.id,
    metadata: {
      name: created.name,
      section: created.section,
      gradeId: created.gradeId,
      classCode: created.classCode,
      subjectAssignmentCount: created.subjectTeachers.length,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, formatClassResponse(created), 201);
}

export async function getClassById(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const { classId } = req.params;

  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    include: {
      grade: { select: { id: true, name: true, code: true } },
      subjectTeachers: {
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      courses: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
          subjectId: true,
          subject: { select: { id: true, name: true, code: true } },
          author: { select: { id: true, firstName: true, lastName: true } },
          courseTeachers: {
            select: {
              teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
          _count: {
            select: {
              enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
            },
          },
        },
      },
      enrollments: {
        where: { status: { not: EnrollmentStatus.CANCELLED } },
        orderBy: { enrolledAt: 'asc' },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
          courses: true,
        },
      },
    },
  });

  if (!schoolClass) {
    throw AppError.notFound('Class not found');
  }
  if (schoolClass.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessClass(tenantId, req.user!.id, classId);
  } else if (req.tenantRole === TenantRole.STUDENT) {
    const enrolled = schoolClass.enrollments.some((e) => e.studentUserId === req.user!.id);
    if (!enrolled) {
      throw AppError.forbidden('You are not enrolled in this class');
    }
  } else {
    assertCoordinatorGradeScope(req, schoolClass.gradeId);
  }

  const assignedSubjectIdsForTeacher =
    req.tenantRole === TenantRole.TEACHER
      ? new Set(
          schoolClass.subjectTeachers
            .filter((st) => st.teacherUserId === req.user!.id)
            .map((st) => st.subjectId)
        )
      : null;

  let studentCourseSet: Set<string> | null = null;
  if (req.tenantRole === TenantRole.STUDENT) {
    const courseIds = schoolClass.courses.map((c) => c.id);
    const activeEnrollments =
      courseIds.length > 0
        ? await prisma.enrollment.findMany({
            where: {
              tenantId,
              userId: req.user!.id,
              courseId: { in: courseIds },
              status: { not: EnrollmentStatus.CANCELLED },
            },
            select: { courseId: true },
          })
        : [];
    studentCourseSet = new Set(activeEnrollments.map((e) => e.courseId));
  }

  const visibleCourses =
    req.tenantRole === TenantRole.TEACHER
      ? schoolClass.courses.filter((course) => {
          const direct = course.courseTeachers?.some((ct) => ct.teacher.id === req.user!.id);
          if (direct) return true;
          if (!course.subjectId) return (course.courseTeachers?.length ?? 0) === 0;
          return assignedSubjectIdsForTeacher!.has(course.subjectId);
        })
      : req.tenantRole === TenantRole.STUDENT
      ? schoolClass.courses.filter(
          (course) => course.status === CourseStatus.PUBLISHED && studentCourseSet!.has(course.id)
        )
      : schoolClass.courses;

  const base = formatClassResponse(
    schoolClass,
    req.tenantRole === TenantRole.TEACHER ? req.user!.id : undefined,
    studentCourseSet ?? undefined
  );

  const formattedVisibleCourses = visibleCourses.map((course) => {
    const matchingBaseCourse = base.courses.find((bc) => bc.id === course.id);
    return {
      ...course,
      teachers: matchingBaseCourse?.teachers ?? [],
      enrolledCount: matchingBaseCourse?.enrolledCount ?? course._count?.enrollments ?? 0,
    };
  });

  return sendSuccess(res, {
    ...base,
    courses: formattedVisibleCourses,
    students:
      req.tenantRole === TenantRole.STUDENT
        ? undefined
        : schoolClass.enrollments.map((e) => ({
            enrollmentId: e.id,
            studentUserId: e.studentUserId,
            firstName: e.student.firstName,
            lastName: e.student.lastName,
            email: e.student.email,
            status: e.status,
            enrollmentMethod: e.enrollmentMethod,
            inviteEmailSentAt: e.inviteEmailSentAt,
            enrolledAt: e.enrolledAt,
          })),
  });
}

export async function updateClass(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;
  const data = updateClassSchema.parse(req.body);

  const existing = await prisma.schoolClass.findUnique({ where: { id: classId } });
  if (!existing) {
    throw AppError.notFound('Class not found');
  }
  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  assertCoordinatorGradeScope(req, existing.gradeId);

  const updated = await prisma.schoolClass.update({
    where: { id: classId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.section !== undefined ? { section: data.section } : {}),
      ...(data.academicYear !== undefined ? { academicYear: data.academicYear } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
    include: {
      grade: { select: { id: true, name: true, code: true } },
      subjectTeachers: {
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
          courses: true,
        },
      },
    },
  });

  return sendSuccess(res, formatClassResponse(updated));
}

export async function deleteClass(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;

  const existing = await prisma.schoolClass.findUnique({ where: { id: classId } });
  if (!existing) {
    throw AppError.notFound('Class not found');
  }
  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  assertCoordinatorGradeScope(req, existing.gradeId);

  await prisma.schoolClass.delete({ where: { id: classId } });
  return sendSuccess(res, { message: 'Class deleted successfully' });
}

export async function replaceSubjectTeachersForClass(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId, subjectId } = req.params;
  const data = putSubjectTeachersSchema.parse(req.body);

  const [schoolClass, subject] = await Promise.all([
    prisma.schoolClass.findUnique({
      where: { id: classId },
      include: { grade: { select: { id: true, name: true } } },
    }),
    prisma.subject.findUnique({ where: { id: subjectId } }),
  ]);

  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(req, schoolClass.gradeId);

  if (!subject || subject.tenantId !== tenantId) {
    throw AppError.badRequest('Subject not found in this organization');
  }

  const uniqueTeacherIds = Array.from(new Set(data.teacherUserIds));
  await validateTeachersInTenant(tenantId, uniqueTeacherIds);

  const assignments = await withTenantEntitlementLock(tenantId, async (tx) => {
    await tx.classSubjectTeacher.deleteMany({
      where: { tenantId, classId, subjectId },
    });

    if (uniqueTeacherIds.length > 0) {
      await tx.classSubjectTeacher.createMany({
        data: uniqueTeacherIds.map((teacherUserId) => ({
          tenantId,
          classId,
          subjectId,
          teacherUserId,
          assignedById: req.user!.id,
        })),
      });

      if (data.createCourseIfMissing) {
        const existingCourse = await tx.course.findFirst({
          where: { tenantId, classId, subjectId },
        });
        if (!existingCourse) {
          const state = await getTenantBillingState(tenantId, tx);
          const count = await tx.course.count({ where: { tenantId } });
          assertWithinLimit(state, ENTITLEMENT_KEYS.MAX_COURSES, count);

          const createdCourse = await tx.course.create({
            data: {
              tenantId,
              authorId: uniqueTeacherIds[0],
              gradeId: schoolClass.gradeId,
              classId,
              subjectId,
              title: `${schoolClass.name} — ${subject.name}`,
              slug: `${slugify(schoolClass.name)}-${slugify(subject.code)}-${generateRandomToken(2)}`,
              summary: `${subject.name} course for ${schoolClass.name}`,
              category: subject.name,
              targetGrade: schoolClass.grade.name,
              status: CourseStatus.PUBLISHED,
              publishedAt: new Date(),
            },
          });

          // Auto-enroll active class students into the newly created subject course
          const activeClassEnrollments = await tx.classEnrollment.findMany({
            where: { tenantId, classId, status: EnrollmentStatus.ACTIVE },
            select: { studentUserId: true },
          });
          if (activeClassEnrollments.length > 0) {
            await tx.enrollment.createMany({
              data: activeClassEnrollments.map((ce) => ({
                tenantId,
                courseId: createdCourse.id,
                userId: ce.studentUserId,
                status: EnrollmentStatus.ACTIVE,
              })),
              skipDuplicates: true,
            });
          }
        }
      }
    }

    // Keep CourseTeacher records in sync with class subject teacher assignments (batched)
    const matchingCourses = await tx.course.findMany({
      where: { tenantId, classId, subjectId },
      select: { id: true },
    });
    if (matchingCourses.length > 0) {
      const matchingCourseIds = matchingCourses.map((mc) => mc.id);
      await tx.courseTeacher.deleteMany({
        where: { tenantId, courseId: { in: matchingCourseIds } },
      });
      if (uniqueTeacherIds.length > 0) {
        await tx.courseTeacher.createMany({
          data: matchingCourseIds.flatMap((mcId) =>
            uniqueTeacherIds.map((teacherUserId) => ({
              tenantId,
              courseId: mcId,
              teacherUserId,
              assignedById: req.user!.id,
            }))
          ),
          skipDuplicates: true,
        });
      }
    }

    return tx.classSubjectTeacher.findMany({
      where: { tenantId, classId, subjectId },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  });

  invalidateTeacherScopeCache(tenantId);

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS_SUBJECT_TEACHERS_UPDATED',
    entityType: 'SchoolClass',
    entityId: classId,
    metadata: { subjectId, teacherCount: uniqueTeacherIds.length, teacherUserIds: uniqueTeacherIds },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    classId,
    subjectId,
    subject: { id: subject.id, name: subject.name, code: subject.code },
    teachers: assignments.map((a) => a.teacher),
    assignments,
  });
}

export async function addTeachersToClassSubject(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;
  const data = postClassTeachersSchema.parse(req.body);

  const [schoolClass, subject] = await Promise.all([
    prisma.schoolClass.findUnique({
      where: { id: classId },
      include: { grade: { select: { id: true, name: true } } },
    }),
    prisma.subject.findUnique({ where: { id: data.subjectId } }),
  ]);

  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(req, schoolClass.gradeId);

  if (!subject || subject.tenantId !== tenantId) {
    throw AppError.badRequest('Subject not found in this organization');
  }

  const idsToAdd = Array.from(
    new Set([
      ...(data.teacherUserId ? [data.teacherUserId] : []),
      ...(data.teacherUserIds ?? []),
    ])
  );
  await validateTeachersInTenant(tenantId, idsToAdd);

  const assignments = await withTenantEntitlementLock(tenantId, async (tx) => {
    await tx.classSubjectTeacher.createMany({
      data: idsToAdd.map((teacherUserId) => ({
        tenantId,
        classId,
        subjectId: data.subjectId,
        teacherUserId,
        assignedById: req.user!.id,
      })),
      skipDuplicates: true,
    });

    if (data.createCourseIfMissing && idsToAdd.length > 0) {
      const existingCourse = await tx.course.findFirst({
        where: { tenantId, classId, subjectId: data.subjectId },
      });
      if (!existingCourse) {
        const state = await getTenantBillingState(tenantId, tx);
        const count = await tx.course.count({ where: { tenantId } });
        assertWithinLimit(state, ENTITLEMENT_KEYS.MAX_COURSES, count);

        const createdCourse = await tx.course.create({
          data: {
            tenantId,
            authorId: idsToAdd[0],
            gradeId: schoolClass.gradeId,
            classId,
            subjectId: data.subjectId,
            title: `${schoolClass.name} — ${subject.name}`,
            slug: `${slugify(schoolClass.name)}-${slugify(subject.code)}-${generateRandomToken(2)}`,
            summary: `${subject.name} course for ${schoolClass.name}`,
            category: subject.name,
            targetGrade: schoolClass.grade.name,
            status: CourseStatus.PUBLISHED,
            publishedAt: new Date(),
          },
        });

        const activeClassEnrollments = await tx.classEnrollment.findMany({
          where: { tenantId, classId, status: EnrollmentStatus.ACTIVE },
          select: { studentUserId: true },
        });
        if (activeClassEnrollments.length > 0) {
          await tx.enrollment.createMany({
            data: activeClassEnrollments.map((ce) => ({
              tenantId,
              courseId: createdCourse.id,
              userId: ce.studentUserId,
              status: EnrollmentStatus.ACTIVE,
            })),
            skipDuplicates: true,
          });
        }
      }
    }

    if (idsToAdd.length > 0) {
      const matchingCourses = await tx.course.findMany({
        where: { tenantId, classId, subjectId: data.subjectId },
        select: { id: true },
      });
      if (matchingCourses.length > 0) {
        await tx.courseTeacher.createMany({
          data: matchingCourses.flatMap((mc) =>
            idsToAdd.map((teacherUserId) => ({
              tenantId,
              courseId: mc.id,
              teacherUserId,
              assignedById: req.user!.id,
            }))
          ),
          skipDuplicates: true,
        });
      }
    }

    return tx.classSubjectTeacher.findMany({
      where: { tenantId, classId, subjectId: data.subjectId },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  });

  invalidateTeacherScopeCache(tenantId);

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS_SUBJECT_TEACHERS_ADDED',
    entityType: 'SchoolClass',
    entityId: classId,
    metadata: { subjectId: data.subjectId, addedTeacherUserIds: idsToAdd },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      classId,
      subjectId: data.subjectId,
      subject: { id: subject.id, name: subject.name, code: subject.code },
      teachers: assignments.map((a) => a.teacher),
      assignments,
    },
    201
  );
}

export async function removeTeacherFromClassSubject(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId, subjectId, teacherUserId } = req.params;

  const schoolClass = await prisma.schoolClass.findUnique({ where: { id: classId } });
  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(req, schoolClass.gradeId);

  await prisma.$transaction(async (tx) => {
    await tx.classSubjectTeacher.deleteMany({
      where: { tenantId, classId, subjectId, teacherUserId },
    });

    await tx.courseTeacher.deleteMany({
      where: {
        tenantId,
        teacherUserId,
        course: { classId, subjectId },
      },
    });
  });
  invalidateTeacherScopeCache(tenantId, teacherUserId);

  return sendSuccess(res, { message: 'Teacher unassigned from class subject' });
}

// -------------------------------------------------------------
// CLASS ROSTER & MANUAL / EMAIL STUDENT ENROLLMENT
// -------------------------------------------------------------

export async function listClassStudents(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;

  if (req.tenantRole === TenantRole.STUDENT || req.tenantRole === TenantRole.PARENT_GUARDIAN) {
    throw AppError.forbidden('Only teachers and school administrators can view class rosters');
  }

  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    include: { grade: { select: { id: true, name: true, code: true } } },
  });
  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessClass(tenantId, req.user!.id, classId);
  } else {
    assertCoordinatorGradeScope(req, schoolClass.gradeId);
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { tenantId, classId, status: { not: EnrollmentStatus.CANCELLED } },
    orderBy: { enrolledAt: 'asc' },
    include: {
      student: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          mustChangePassword: true,
        },
      },
    },
  });

  const studentUserIds = enrollments.map((e) => e.studentUserId);
  const memberships =
    studentUserIds.length > 0
      ? await prisma.tenantMembership.findMany({
          where: { tenantId, userId: { in: studentUserIds } },
          select: { userId: true, classNumber: true, division: true },
        })
      : [];
  const membershipByUserId = new Map(memberships.map((m) => [m.userId, m]));

  return sendSuccess(res, {
    classId: schoolClass.id,
    className: schoolClass.name,
    section: schoolClass.section,
    grade: schoolClass.grade,
    students: enrollments.map((e) => {
      const m = membershipByUserId.get(e.studentUserId);
      return {
        enrollmentId: e.id,
        studentUserId: e.studentUserId,
        firstName: e.student.firstName,
        lastName: e.student.lastName,
        email: e.student.email,
        mustChangePassword: e.student.mustChangePassword,
        classNumber: m?.classNumber ?? null,
        division: m?.division ?? null,
        enrollmentMethod: e.enrollmentMethod,
        inviteEmailSentAt: e.inviteEmailSentAt,
        status: e.status,
        enrolledAt: e.enrolledAt,
      };
    }),
  });
}

async function performStudentClassEnrollment(
  req: Request,
  res: Response,
  forceEmailInvite = false
): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;
  const parsed = enrollStudentSchema.parse(req.body);
  const sendInviteEmail = forceEmailInvite || parsed.sendInviteEmail;

  const [tenant, schoolClass] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true } }),
    prisma.schoolClass.findUnique({
      where: { id: classId },
      include: {
        grade: { select: { id: true, name: true, code: true, orderIndex: true } },
        courses: {
          where: { status: { not: CourseStatus.ARCHIVED } },
          select: { id: true },
        },
      },
    }),
  ]);

  if (!tenant) throw AppError.notFound('Organization not found');
  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(
    req,
    schoolClass.gradeId,
    'Grade coordinators can only enroll students into classes in their assigned grade'
  );

  let credentialForEmail: string | null = null;
  const now = new Date();

  const txResult = await withTenantEntitlementLock(tenantId, async (tx) => {
    let targetUser: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
    } | null = null;

    if (parsed.studentUserId) {
      const u = await tx.user.findUnique({
        where: { id: parsed.studentUserId },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
      if (!u) {
        throw AppError.notFound('Specified student user was not found');
      }
      targetUser = u;
    } else if (parsed.email) {
      const existingByEmail = await tx.user.findUnique({
        where: { email: parsed.email },
        select: { id: true, email: true, firstName: true, lastName: true },
      });

      if (existingByEmail) {
        targetUser = existingByEmail;
      } else {
        if (!parsed.firstName || !parsed.lastName) {
          throw AppError.badRequest(
            'firstName and lastName are required when enrolling a new student account'
          );
        }
        await assertSeatAvailable(tenantId, TenantRole.STUDENT, tx);
        const tempPw = parsed.password ?? `Join${generateRandomToken(4)}!1`;
        credentialForEmail = tempPw;
        const pwHash = await hashPassword(tempPw);
        targetUser = await tx.user.create({
          data: {
            email: parsed.email,
            passwordHash: pwHash,
            firstName: parsed.firstName,
            lastName: parsed.lastName,
            isEmailVerified: true,
            isActive: true,
            mustChangePassword: true,
          },
          select: { id: true, email: true, firstName: true, lastName: true },
        });
      }
    }

    const membership = await tx.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId,
          userId: targetUser!.id,
        },
      },
    });

    if (membership) {
      if (membership.role !== TenantRole.STUDENT) {
        throw AppError.badRequest('Only users with the STUDENT role can be enrolled as class students');
      }
      if (!membership.isActive) {
        await assertSeatAvailable(tenantId, TenantRole.STUDENT, tx);
      }
      if (
        membership.gradeId &&
        membership.gradeId !== schoolClass.gradeId &&
        !parsed.syncGrade
      ) {
        throw AppError.badRequest(
          'Student belongs to a different grade level; pass syncGrade=true or update their grade first'
        );
      }
      const inferredClassNumber = extractClassNumberFromGrade(schoolClass.grade);
      const inferredDivision = normalizeSingleLetterDivision(schoolClass.section);
      await tx.tenantMembership.update({
        where: { id: membership.id },
        data: {
          isActive: true,
          gradeId: schoolClass.gradeId,
          ...(inferredClassNumber ? { classNumber: inferredClassNumber } : {}),
          ...(inferredDivision ? { division: inferredDivision } : {}),
        },
      });

      // If admin explicitly provided a fresh temporary password when sending invite email to existing student
      if (sendInviteEmail && parsed.password && !credentialForEmail) {
        credentialForEmail = parsed.password;
        const pwHash = await hashPassword(parsed.password);
        await tx.user.update({
          where: { id: targetUser!.id },
          data: { passwordHash: pwHash, mustChangePassword: true },
        });
      }
    } else {
      await assertSeatAvailable(tenantId, TenantRole.STUDENT, tx);
      const inferredClassNumber = extractClassNumberFromGrade(schoolClass.grade);
      const inferredDivision = normalizeSingleLetterDivision(schoolClass.section);
      await tx.tenantMembership.create({
        data: {
          tenantId,
          userId: targetUser!.id,
          role: TenantRole.STUDENT,
          gradeId: schoolClass.gradeId,
          classNumber: inferredClassNumber,
          division: inferredDivision,
          isActive: true,
        },
      });
      if (sendInviteEmail && parsed.password && !credentialForEmail) {
        credentialForEmail = parsed.password;
        const pwHash = await hashPassword(parsed.password);
        await tx.user.update({
          where: { id: targetUser!.id },
          data: { passwordHash: pwHash, mustChangePassword: true },
        });
      }
    }

    const existingClassEnrollment = await tx.classEnrollment.findUnique({
      where: {
        tenantId_classId_studentUserId: {
          tenantId,
          classId: schoolClass.id,
          studentUserId: targetUser!.id,
        },
      },
    });

    const enrollmentMethod = sendInviteEmail ? 'EMAIL_INVITE' : 'MANUAL';
    const classEnrollment = existingClassEnrollment
      ? await tx.classEnrollment.update({
          where: { id: existingClassEnrollment.id },
          data: {
            status: EnrollmentStatus.ACTIVE,
            enrolledById: req.user!.id,
            enrollmentMethod,
            ...(sendInviteEmail ? { inviteEmailSentAt: now } : {}),
          },
        })
      : await tx.classEnrollment.create({
          data: {
            tenantId,
            classId: schoolClass.id,
            studentUserId: targetUser!.id,
            enrolledById: req.user!.id,
            enrollmentMethod,
            inviteEmailSentAt: sendInviteEmail ? now : null,
            status: EnrollmentStatus.ACTIVE,
          },
        });

    if (schoolClass.courses.length > 0) {
      const courseIds = schoolClass.courses.map((c) => c.id);
      await tx.enrollment.createMany({
        data: courseIds.map((courseId) => ({
          tenantId,
          userId: targetUser!.id,
          courseId,
          status: EnrollmentStatus.ACTIVE,
        })),
        skipDuplicates: true,
      });
      await tx.enrollment.updateMany({
        where: {
          tenantId,
          userId: targetUser!.id,
          courseId: { in: courseIds },
          status: EnrollmentStatus.CANCELLED,
        },
        data: { status: EnrollmentStatus.ACTIVE },
      });
    }

    return {
      student: targetUser!,
      classEnrollment,
      wasAlreadyEnrolled: Boolean(
        existingClassEnrollment && existingClassEnrollment.status === EnrollmentStatus.ACTIVE
      ),
    };
  });

  let emailDelivery: {
    sent: boolean;
    deliveredLive: boolean;
    loggedLocally: boolean;
    provider: string;
    messageId?: string;
  } | null = null;

  if (sendInviteEmail) {
    const emailRes = await sendClassEnrollmentEmail({
      to: txResult.student.email,
      studentFirstName: txResult.student.firstName,
      tenantName: tenant.name,
      className: schoolClass.name,
      section: schoolClass.section,
      gradeName: schoolClass.grade.name,
      classCode: schoolClass.classCode,
      temporaryPassword: credentialForEmail,
    });
    emailDelivery = {
      sent: true,
      ...emailRes,
    };
  }

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS_STUDENT_ENROLLED',
    entityType: 'ClassEnrollment',
    entityId: txResult.classEnrollment.id,
    metadata: {
      classId: schoolClass.id,
      studentUserId: txResult.student.id,
      enrollmentMethod: txResult.classEnrollment.enrollmentMethod,
      emailDispatched: Boolean(emailDelivery?.sent),
      emailProvider: emailDelivery?.provider ?? null,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      enrollment: txResult.classEnrollment,
      student: txResult.student,
      class: {
        id: schoolClass.id,
        name: schoolClass.name,
        section: schoolClass.section,
        classCode: schoolClass.classCode,
        gradeName: schoolClass.grade.name,
      },
      emailDelivery,
    },
    txResult.wasAlreadyEnrolled ? 200 : 201
  );
}

export async function enrollStudentInClass(req: Request, res: Response): Promise<Response> {
  return performStudentClassEnrollment(req, res, false);
}

export async function enrollStudentInClassByEmail(req: Request, res: Response): Promise<Response> {
  return performStudentClassEnrollment(req, res, true);
}

export async function removeStudentFromClass(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId, studentUserId } = req.params;

  const schoolClass = await prisma.schoolClass.findUnique({ where: { id: classId } });
  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(req, schoolClass.gradeId);

  const existing = await prisma.classEnrollment.findUnique({
    where: {
      tenantId_classId_studentUserId: {
        tenantId,
        classId,
        studentUserId,
      },
    },
  });
  if (!existing) {
    throw AppError.notFound('Student enrollment not found in this class');
  }

  await prisma.$transaction(async (tx) => {
    await tx.classEnrollment.update({
      where: { id: existing.id },
      data: { status: EnrollmentStatus.CANCELLED },
    });

    await tx.enrollment.updateMany({
      where: {
        tenantId,
        userId: studentUserId,
        status: EnrollmentStatus.ACTIVE,
        course: { classId },
      },
      data: { status: EnrollmentStatus.CANCELLED },
    });
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS_STUDENT_REMOVED',
    entityType: 'ClassEnrollment',
    entityId: existing.id,
    metadata: { classId, studentUserId },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { message: 'Student removed from class' });
}

export async function bulkEnrollStudentsInClass(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { classId } = req.params;
  const data = bulkEnrollClassStudentsSchema.parse(req.body);
  const coordGradeId = getCoordinatorGradeId(req);

  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    include: {
      grade: { select: { id: true, name: true, code: true, orderIndex: true } },
      courses: {
        where: { status: { not: CourseStatus.ARCHIVED } },
        select: { id: true },
      },
    },
  });
  if (!schoolClass) throw AppError.notFound('Class not found');
  if (schoolClass.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(
    req,
    schoolClass.gradeId,
    'Grade coordinators can only enroll students into classes in their assigned grade'
  );

  let targetStudents: Array<{ userId: string; gradeId: string | null }> = [];
  if (data.selectAllFiltered) {
    const searchFilter = data.search
      ? {
          user: {
            OR: [
              { firstName: { contains: data.search, mode: 'insensitive' as const } },
              { lastName: { contains: data.search, mode: 'insensitive' as const } },
              { email: { contains: data.search, mode: 'insensitive' as const } },
            ],
          },
        }
      : {};

    targetStudents = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        role: TenantRole.STUDENT,
        isActive: true,
        ...(coordGradeId ? { gradeId: coordGradeId } : {}),
        ...(data.classNumber !== undefined ? { classNumber: data.classNumber } : {}),
        ...(data.division !== undefined ? { division: data.division } : {}),
        ...searchFilter,
      },
      select: { userId: true, gradeId: true },
    });
  } else {
    const uniqueIds = Array.from(new Set(data.studentUserIds ?? []));
    targetStudents = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        userId: { in: uniqueIds },
        role: TenantRole.STUDENT,
        isActive: true,
      },
      select: { userId: true, gradeId: true },
    });
    if (targetStudents.length !== uniqueIds.length) {
      throw AppError.badRequest(
        'One or more specified users are not active STUDENT members of this organization'
      );
    }
    if (coordGradeId && targetStudents.some((s) => s.gradeId !== coordGradeId)) {
      throw AppError.forbidden(
        'Grade coordinators can only enroll students in their assigned grade'
      );
    }
  }

  if (targetStudents.length === 0) {
    throw AppError.badRequest('No active students matched the selected Class/Division filter');
  }

  if (!data.syncGrade) {
    const mismatched = targetStudents.some(
      (s) => s.gradeId && s.gradeId !== schoolClass.gradeId
    );
    if (mismatched) {
      throw AppError.badRequest(
        'One or more students belong to a different grade level; pass syncGrade=true or update their grade first'
      );
    }
  }

  const inferredClassNumber = extractClassNumberFromGrade(schoolClass.grade);
  const inferredDivision = normalizeSingleLetterDivision(schoolClass.section);
  const targetUserIds = targetStudents.map((s) => s.userId);

  const summary = await prisma.$transaction(
    async (tx) => {
      const existingRows = await tx.classEnrollment.findMany({
        where: {
          tenantId,
          classId: schoolClass.id,
          studentUserId: { in: targetUserIds },
        },
        select: { id: true, studentUserId: true, status: true },
      });
      const existingMap = new Map(existingRows.map((r) => [r.studentUserId, r]));

      // 1. Batch-update grade/class/division on all target memberships in one query
      await tx.tenantMembership.updateMany({
        where: { tenantId, userId: { in: targetUserIds } },
        data: {
          gradeId: schoolClass.gradeId,
          ...(inferredClassNumber ? { classNumber: inferredClassNumber } : {}),
          ...(inferredDivision ? { division: inferredDivision } : {}),
        },
      });

      // 2. Partition class enrollments into new vs cancelled-to-reactivate vs already active
      const toCreateStudentIds: string[] = [];
      const toReactivateRowIds: string[] = [];
      let alreadyEnrolledCount = 0;

      for (const studentUserId of targetUserIds) {
        const existing = existingMap.get(studentUserId);
        if (!existing) {
          toCreateStudentIds.push(studentUserId);
        } else if (existing.status === EnrollmentStatus.CANCELLED) {
          toReactivateRowIds.push(existing.id);
        } else {
          alreadyEnrolledCount++;
        }
      }

      if (toCreateStudentIds.length > 0) {
        await tx.classEnrollment.createMany({
          data: toCreateStudentIds.map((studentUserId) => ({
            tenantId,
            classId: schoolClass.id,
            studentUserId,
            enrolledById: req.user!.id,
            enrollmentMethod: 'MANUAL',
            status: EnrollmentStatus.ACTIVE,
          })),
          skipDuplicates: true,
        });
      }

      if (toReactivateRowIds.length > 0) {
        await tx.classEnrollment.updateMany({
          where: { id: { in: toReactivateRowIds } },
          data: {
            status: EnrollmentStatus.ACTIVE,
            enrolledById: req.user!.id,
          },
        });
      }

      // 3. Batch-enroll all students into all courses belonging to this class
      if (schoolClass.courses.length > 0) {
        const courseIds = schoolClass.courses.map((c) => c.id);
        await tx.enrollment.createMany({
          data: targetUserIds.flatMap((userId) =>
            courseIds.map((courseId) => ({
              tenantId,
              userId,
              courseId,
              status: EnrollmentStatus.ACTIVE,
            }))
          ),
          skipDuplicates: true,
        });
        await tx.enrollment.updateMany({
          where: {
            tenantId,
            userId: { in: targetUserIds },
            courseId: { in: courseIds },
            status: EnrollmentStatus.CANCELLED,
          },
          data: { status: EnrollmentStatus.ACTIVE },
        });
      }

      return {
        enrolledCount: targetUserIds.length,
        newlyEnrolledCount: toCreateStudentIds.length + toReactivateRowIds.length,
        alreadyEnrolledCount,
      };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS_STUDENTS_BULK_ENROLLED',
    entityType: 'SchoolClass',
    entityId: schoolClass.id,
    metadata: {
      enrolledCount: summary.enrolledCount,
      newlyEnrolledCount: summary.newlyEnrolledCount,
      classNumber: data.classNumber ?? null,
      division: data.division ?? null,
      selectAllFiltered: data.selectAllFiltered,
    },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      classId: schoolClass.id,
      ...summary,
      studentUserIds: targetUserIds,
    },
    summary.newlyEnrolledCount > 0 ? 201 : 200
  );
}

// -------------------------------------------------------------
// STAFF / TEACHER SCOPED STUDENT PROFILE & PROGRESS
// -------------------------------------------------------------

export async function getStudentScopedProfile(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { studentUserId } = req.params;

  if (req.tenantRole === TenantRole.STUDENT || req.tenantRole === TenantRole.PARENT_GUARDIAN) {
    throw AppError.forbidden('Only teachers and school administrators can inspect student profiles');
  }

  const studentMembership = await prisma.tenantMembership.findUnique({
    where: {
      tenantId_userId: {
        tenantId,
        userId: studentUserId,
      },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          isActive: true,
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

  if (!studentMembership || studentMembership.role !== TenantRole.STUDENT) {
    if (req.tenantRole === TenantRole.TEACHER) {
      throw AppError.forbidden('Access denied: teachers cannot view students from unassigned classes');
    }
    throw AppError.notFound('Student not found in this organization');
  }

  let teacherScope = null;
  if (req.tenantRole === TenantRole.TEACHER) {
    teacherScope = await getTeacherAssignedScope(tenantId, req.user!.id);
    await assertTeacherCanAccessStudent(tenantId, req.user!.id, studentUserId, teacherScope);
  } else {
    assertCoordinatorGradeScope(req, studentMembership.gradeId);
  }

  const [classEnrollments, courseEnrollments] = await Promise.all([
    prisma.classEnrollment.findMany({
      where: {
        tenantId,
        studentUserId,
        status: { not: EnrollmentStatus.CANCELLED },
        ...(teacherScope ? { classId: { in: Array.from(teacherScope.classIds) } } : {}),
      },
      include: {
        schoolClass: {
          select: {
            id: true,
            name: true,
            section: true,
            classCode: true,
            grade: { select: { id: true, name: true, code: true } },
          },
        },
      },
    }),
    prisma.enrollment.findMany({
      where: {
        tenantId,
        userId: studentUserId,
        status: { not: EnrollmentStatus.CANCELLED },
        ...(teacherScope
          ? { course: buildTeacherCourseWhere(tenantId, req.user!.id, teacherScope) }
          : {}),
      },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            classId: true,
            subjectId: true,
            subject: { select: { id: true, name: true, code: true } },
            sections: {
              include: { lessons: { select: { id: true } } },
            },
          },
        },
      },
    }),
  ]);

  const lessonIds = courseEnrollments.flatMap((e) =>
    e.course.sections.flatMap((s) => s.lessons.map((l) => l.id))
  );
  const completedLessonsRows =
    lessonIds.length > 0
      ? await prisma.lessonProgress.findMany({
          where: {
            tenantId,
            userId: studentUserId,
            lessonId: { in: lessonIds },
            status: 'COMPLETED',
          },
          select: { lessonId: true },
        })
      : [];
  const completedLessonSet = new Set(completedLessonsRows.map((r) => r.lessonId));

  return sendSuccess(res, {
    student: {
      id: studentMembership.user.id,
      firstName: studentMembership.user.firstName,
      lastName: studentMembership.user.lastName,
      email: studentMembership.user.email,
      grade: studentMembership.grade,
    },
    enrolledClasses: classEnrollments.map((ce) => ({
      enrollmentId: ce.id,
      classId: ce.classId,
      name: ce.schoolClass.name,
      section: ce.schoolClass.section,
      classCode: ce.schoolClass.classCode,
      grade: ce.schoolClass.grade,
      enrolledAt: ce.enrolledAt,
    })),
    courseProgress: courseEnrollments.map((e) => {
      const courseLessonIds = e.course.sections.flatMap((s) => s.lessons.map((l) => l.id));
      const completedLessons = courseLessonIds.filter((lid) => completedLessonSet.has(lid)).length;
      const totalLessons = courseLessonIds.length;
      return {
        courseId: e.course.id,
        courseTitle: e.course.title,
        classId: e.course.classId,
        subject: e.course.subject,
        status: e.status,
        completedLessons,
        totalLessons,
        progressPercent:
          totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
      };
    }),
  });
}
