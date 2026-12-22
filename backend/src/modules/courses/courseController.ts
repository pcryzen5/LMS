import { CourseStatus, EnrollmentStatus, LessonType, Prisma, TenantRole, VideoStatus } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { getStreamProvider } from '../../integrations/cloudflare/streamProvider.js';
import {
  assertLearnerOrStaff,
  assertStudentCourseEnrollment,
} from '../../middleware/phase4Tenancy.js';
import {
  assertCoordinatorGradeScope,
  getCoordinatorGradeId,
} from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  assertWithinLimit,
  ENTITLEMENT_KEYS,
  getTenantBillingState,
  getUsageToday,
  incrementUsage,
  USAGE_METRICS,
  withTenantEntitlementLock,
} from '../../services/billing/entitlementService.js';
import {
  assertTeacherCanAccessClass,
  assertTeacherCanAccessCourse,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { invalidateTeacherScopeCache } from '../../utils/requestCache.js';
import { sendSuccess } from '../../utils/response.js';
import {
  extractExternalVideoUrl,
  serializeLessonDocuments,
  VIDEO_LINK_FILE_TYPE,
} from './lessonResourceController.js';

const createCourseSchema = z.object({
  title: z.string().min(2, 'Title must be at least 2 characters').trim(),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  summary: z.string().optional(),
  description: z.string().optional(),
  coverImageUrl: z.string().url().optional().nullable(),
  category: z.string().default('Programming'),
  skillLevel: z.string().default('Beginner'),
  targetGrade: z.string().default('Grades 6-8'),
  estimatedHours: z.coerce.number().min(1).default(10),
  prerequisites: z.string().optional().nullable(),
  programId: z.string().uuid().optional().nullable(),
  gradeId: z.string().uuid().optional().nullable(),
  classId: z.string().uuid().optional().nullable(),
  subjectId: z.string().uuid().optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  teacherUserIds: z.array(z.string().uuid()).max(25).optional(),
  studentUserIds: z.array(z.string().uuid()).max(500).optional(),
  enrollClassStudents: z.boolean().optional().default(true),
});

const replaceCourseTeachersSchema = z.object({
  teacherUserIds: z.array(z.string().uuid()).max(25),
  syncClassSubject: z.boolean().optional().default(true),
});

const bulkEnrollCourseStudentsSchema = z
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
    syncClassEnrollment: z.boolean().optional().default(false),
  })
  .refine(
    (d) => Boolean(d.selectAllFiltered) || Boolean(d.studentUserIds && d.studentUserIds.length > 0),
    { message: 'Provide studentUserIds or set selectAllFiltered=true' }
  );

type TeacherInfo = { id: string; firstName: string; lastName: string; email: string };

function mergeCourseTeachers(
  courseTeachers: Array<{ teacher: TeacherInfo }>,
  subjectTeachers?: Array<{ subjectId: string; teacher: TeacherInfo }> | null,
  subjectId?: string | null
): TeacherInfo[] {
  const byId = new Map<string, TeacherInfo>();
  for (const ct of courseTeachers) {
    byId.set(ct.teacher.id, ct.teacher);
  }
  if (subjectTeachers && subjectId) {
    for (const st of subjectTeachers) {
      if (st.subjectId === subjectId) {
        byId.set(st.teacher.id, st.teacher);
      }
    }
  }
  return Array.from(byId.values());
}

const updateCourseSchema = createCourseSchema.partial().extend({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
});

const createSectionSchema = z.object({
  title: z.string().min(2).trim(),
  description: z.string().optional().nullable(),
  orderIndex: z.coerce.number().int().default(0),
});

const updateSectionSchema = createSectionSchema.partial();

const externalVideoUrlSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z
    .string()
    .trim()
    .max(2048, 'Video link is too long')
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    }, 'Video link must be a valid http:// or https:// URL')
    .optional()
    .nullable()
);

const createLessonSchema = z.object({
  title: z.string().min(2).trim(),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  description: z.string().optional().nullable(),
  type: z
    .enum(['VIDEO', 'TEXT', 'DOCUMENT', 'QUIZ_REF', 'ASSIGNMENT_REF', 'CODE_LAB_REF'])
    .default('VIDEO'),
  orderIndex: z.coerce.number().int().default(0),
  durationSec: z.coerce.number().int().min(0).default(300),
  isPreview: z.boolean().default(false),
  textContent: z.string().optional().nullable(),
  videoAssetId: z.string().uuid().optional().nullable(),
  externalVideoUrl: externalVideoUrlSchema,
  linkedQuizId: z.string().uuid().optional().nullable(),
  linkedAssignmentId: z.string().uuid().optional().nullable(),
  linkedCodingExerciseId: z.string().uuid().optional().nullable(),
});

const updateLessonSchema = createLessonSchema.partial();

async function syncExternalVideoLink(
  lessonId: string,
  title: string,
  externalVideoUrl?: string | null
): Promise<void> {
  if (externalVideoUrl === undefined) return;
  const existing = await prisma.lessonResource.findFirst({
    where: { lessonId, fileType: VIDEO_LINK_FILE_TYPE },
    select: { id: true },
  });
  if (!externalVideoUrl) {
    if (existing) {
      await prisma.lessonResource.delete({ where: { id: existing.id } });
    }
    return;
  }
  if (existing) {
    await prisma.lessonResource.update({
      where: { id: existing.id },
      data: { title: title || 'Video Link', fileUrl: externalVideoUrl },
    });
  } else {
    await prisma.lessonResource.create({
      data: {
        lessonId,
        title: title || 'Video Link',
        fileUrl: externalVideoUrl,
        fileType: VIDEO_LINK_FILE_TYPE,
      },
    });
  }
}

async function syncLessonReferenceLinks(
  tenantId: string,
  courseId: string,
  lessonId: string,
  links: {
    linkedQuizId?: string | null;
    linkedAssignmentId?: string | null;
    linkedCodingExerciseId?: string | null;
  }
): Promise<void> {
  if (links.linkedQuizId !== undefined) {
    if (links.linkedQuizId) {
      const quiz = await prisma.quiz.findFirst({
        where: { id: links.linkedQuizId, tenantId, courseId },
        select: { id: true },
      });
      if (!quiz) {
        throw AppError.badRequest('Selected quiz was not found in this course');
      }
      await prisma.quiz.updateMany({
        where: { tenantId, courseId, lessonId, id: { not: links.linkedQuizId } },
        data: { lessonId: null },
      });
      await prisma.quiz.update({ where: { id: links.linkedQuizId }, data: { lessonId } });
    } else {
      await prisma.quiz.updateMany({
        where: { tenantId, courseId, lessonId },
        data: { lessonId: null },
      });
    }
  }

  if (links.linkedAssignmentId !== undefined) {
    if (links.linkedAssignmentId) {
      const assignment = await prisma.assignment.findFirst({
        where: { id: links.linkedAssignmentId, tenantId, courseId },
        select: { id: true },
      });
      if (!assignment) {
        throw AppError.badRequest('Selected assignment was not found in this course');
      }
      await prisma.assignment.updateMany({
        where: { tenantId, courseId, lessonId, id: { not: links.linkedAssignmentId } },
        data: { lessonId: null },
      });
      await prisma.assignment.update({
        where: { id: links.linkedAssignmentId },
        data: { lessonId },
      });
    } else {
      await prisma.assignment.updateMany({
        where: { tenantId, courseId, lessonId },
        data: { lessonId: null },
      });
    }
  }

  if (links.linkedCodingExerciseId !== undefined) {
    if (links.linkedCodingExerciseId) {
      const exercise = await prisma.codingExercise.findFirst({
        where: { id: links.linkedCodingExerciseId, tenantId, courseId },
        select: { id: true },
      });
      if (!exercise) {
        throw AppError.badRequest('Selected coding lab was not found in this course');
      }
      await prisma.codingExercise.updateMany({
        where: { tenantId, courseId, lessonId, id: { not: links.linkedCodingExerciseId } },
        data: { lessonId: null },
      });
      await prisma.codingExercise.update({
        where: { id: links.linkedCodingExerciseId },
        data: { lessonId },
      });
    } else {
      await prisma.codingExercise.updateMany({
        where: { tenantId, courseId, lessonId },
        data: { lessonId: null },
      });
    }
  }
}

const requestUploadUrlSchema = z.object({
  title: z.string().min(1),
  courseId: z.string().uuid().optional().nullable(),
  maxDurationSeconds: z.number().int().max(14400).default(3600),
});

export async function listCourses(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const { category, status, skillLevel, gradeId, classId, subjectId } = req.query;
  const tenantId = req.tenantId!;

  const isStaff =
    req.tenantRole === 'TENANT_OWNER' ||
    req.tenantRole === 'TENANT_ADMIN' ||
    req.tenantRole === 'TEACHER';

  const andClauses: Prisma.CourseWhereInput[] = [];

  if (req.tenantRole === TenantRole.TEACHER) {
    if (typeof classId === 'string' && classId.trim().length > 0) {
      await assertTeacherCanAccessClass(
        tenantId,
        req.user!.id,
        classId.trim(),
        typeof subjectId === 'string' && subjectId.trim().length > 0
          ? subjectId.trim()
          : undefined
      );
    }
    const scope = await getTeacherAssignedScope(tenantId, req.user!.id);
    andClauses.push(buildTeacherCourseWhere(tenantId, req.user!.id, scope));
  } else if (!isStaff) {
    const studentGradeId = req.membership?.gradeId;
    andClauses.push({
      OR: [{ gradeId: null }, ...(studentGradeId ? [{ gradeId: studentGradeId }] : [])],
    });
    andClauses.push({
      enrollments: {
        some: {
          tenantId,
          userId: req.user!.id,
          status: { not: EnrollmentStatus.CANCELLED },
        },
      },
    });
  } else {
    const coordGradeId = getCoordinatorGradeId(req);
    if (coordGradeId) {
      andClauses.push({ gradeId: coordGradeId });
    }
  }

  const where: Prisma.CourseWhereInput = {
    tenantId,
    ...(status && isStaff
      ? { status: status as CourseStatus }
      : isStaff
      ? {}
      : { status: CourseStatus.PUBLISHED }),
    ...(category ? { category: String(category) } : {}),
    ...(skillLevel ? { skillLevel: String(skillLevel) } : {}),
    ...(isStaff && gradeId ? { gradeId: String(gradeId) } : {}),
    ...(isStaff && classId ? { classId: String(classId) } : {}),
    ...(isStaff && subjectId ? { subjectId: String(subjectId) } : {}),
    ...(andClauses.length > 0 ? { AND: andClauses } : {}),
  };

  const courses = await prisma.course.findMany({
    where,
    orderBy: { orderIndex: 'asc' },
    include: {
      author: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
      grade: {
        select: { id: true, name: true, code: true },
      },
      schoolClass: {
        select: {
          id: true,
          name: true,
          section: true,
          classCode: true,
          subjectTeachers: {
            select: {
              subjectId: true,
              teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
      },
      subject: {
        select: { id: true, name: true, code: true },
      },
      courseTeachers: {
        include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      _count: {
        select: {
          sections: true,
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
        },
      },
    },
  });

  return sendSuccess(
    res,
    courses.map((c) => {
      const teachers = mergeCourseTeachers(
        c.courseTeachers,
        c.schoolClass?.subjectTeachers,
        c.subjectId
      );
      return {
        ...c,
        schoolClass: c.schoolClass
          ? {
              id: c.schoolClass.id,
              name: c.schoolClass.name,
              section: c.schoolClass.section,
              classCode: c.schoolClass.classCode,
            }
          : null,
        teachers,
        enrolledCount: c._count.enrollments,
      };
    })
  );
}

export async function getCourseById(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const { courseId } = req.params;

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      author: {
        select: { id: true, firstName: true, lastName: true },
      },
      grade: {
        select: { id: true, name: true, code: true },
      },
      schoolClass: {
        select: {
          id: true,
          name: true,
          section: true,
          classCode: true,
          subjectTeachers: {
            select: {
              subjectId: true,
              teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
      },
      subject: {
        select: { id: true, name: true, code: true },
      },
      courseTeachers: {
        include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      sections: {
        orderBy: { orderIndex: 'asc' },
        include: {
          lessons: {
            orderBy: { orderIndex: 'asc' },
            include: {
              videoAsset: true,
              resources: { orderBy: { createdAt: 'asc' } },
              quizzes: { select: { id: true, title: true, status: true } },
              assignments: { select: { id: true, title: true, status: true } },
              codingExercises: { select: { id: true, title: true, status: true, language: true } },
            },
          },
        },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
        },
      },
    },
  });

  if (!course || course.tenantId !== req.tenantId) {
    throw AppError.notFound('Course not found in this organization');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, course);
  }

  const isStaff =
    req.tenantRole === 'TENANT_OWNER' ||
    req.tenantRole === 'TENANT_ADMIN' ||
    req.tenantRole === 'TEACHER';
  if (course.status === CourseStatus.DRAFT && !isStaff) {
    throw AppError.forbidden('This course is currently in draft mode and unpublished.');
  }

  if (!isStaff) {
    if (course.gradeId && course.gradeId !== req.membership?.gradeId) {
      throw AppError.forbidden('This course is not available for your grade level.');
    }
    await assertStudentCourseEnrollment(req.tenantId!, req.user!.id, course.id);
  }

  const teachers = mergeCourseTeachers(
    course.courseTeachers,
    course.schoolClass?.subjectTeachers,
    course.subjectId
  );

  const serializedSections = course.sections.map((section) => ({
    ...section,
    lessons: section.lessons.map((lesson) => ({
      ...lesson,
      externalVideoUrl: extractExternalVideoUrl(lesson.resources),
      resources: serializeLessonDocuments(lesson.id, lesson.resources),
      quizzes: isStaff ? lesson.quizzes : lesson.quizzes.filter((q) => q.status === 'PUBLISHED'),
      assignments: isStaff
        ? lesson.assignments
        : lesson.assignments.filter((a) => a.status === 'PUBLISHED'),
      codingExercises: isStaff
        ? lesson.codingExercises
        : lesson.codingExercises.filter((e) => e.status === 'PUBLISHED'),
    })),
  }));

  return sendSuccess(res, {
    ...course,
    sections: serializedSections,
    schoolClass: course.schoolClass
      ? {
          id: course.schoolClass.id,
          name: course.schoolClass.name,
          section: course.schoolClass.section,
          classCode: course.schoolClass.classCode,
        }
      : null,
    teachers,
    enrolledCount: course._count.enrollments,
  });
}

export async function createCourse(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createCourseSchema.parse(req.body);

  let effectiveGradeId: string | null = data.gradeId ?? null;

  if (data.classId) {
    const schoolClass = await prisma.schoolClass.findFirst({
      where: { id: data.classId, tenantId },
    });
    if (!schoolClass) {
      throw AppError.badRequest('Specified class was not found in this organization');
    }
    if (effectiveGradeId && effectiveGradeId !== schoolClass.gradeId) {
      throw AppError.badRequest('Course gradeId must match the grade of the specified class');
    }
    effectiveGradeId = schoolClass.gradeId;

    if (req.tenantRole === TenantRole.TEACHER) {
      await assertTeacherCanAccessClass(
        tenantId,
        req.user!.id,
        data.classId,
        data.subjectId ?? undefined
      );
    }
  }

  if (data.subjectId) {
    const subject = await prisma.subject.findFirst({
      where: { id: data.subjectId, tenantId },
    });
    if (!subject) {
      throw AppError.badRequest('Specified subject was not found in this organization');
    }
  }

  assertCoordinatorGradeScope(
    req,
    effectiveGradeId,
    'Grade coordinators can only create courses for their assigned grade'
  );

  if (effectiveGradeId) {
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: effectiveGradeId, tenantId },
    });
    if (!grade) {
      throw AppError.badRequest('The specified grade was not found in this organization');
    }
  }

  const existingSlug = await prisma.course.findUnique({
    where: {
      tenantId_slug: {
        tenantId,
        slug: data.slug,
      },
    },
  });

  if (existingSlug) {
    throw AppError.conflict('A course with this URL identifier already exists in your organization');
  }

  const teacherUserIds = Array.from(new Set(data.teacherUserIds ?? []));
  const studentUserIds = Array.from(new Set(data.studentUserIds ?? []));

  if ((teacherUserIds.length > 0 || studentUserIds.length > 0) && req.tenantRole === TenantRole.TEACHER) {
    throw AppError.forbidden('Only organization owners and administrators can assign course teachers or bulk-enroll students');
  }

  if (teacherUserIds.length > 0) {
    const teacherMemberships = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        userId: { in: teacherUserIds },
        role: TenantRole.TEACHER,
        isActive: true,
      },
      select: { userId: true },
    });
    if (teacherMemberships.length !== teacherUserIds.length) {
      throw AppError.badRequest(
        'One or more specified users are not active TEACHER members of this organization'
      );
    }
  }

  if (studentUserIds.length > 0) {
    const studentMemberships = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        userId: { in: studentUserIds },
        role: TenantRole.STUDENT,
        isActive: true,
      },
      select: { userId: true, gradeId: true },
    });
    if (studentMemberships.length !== studentUserIds.length) {
      throw AppError.badRequest(
        'One or more specified users are not active STUDENT members of this organization'
      );
    }
    if (effectiveGradeId) {
      const mismatched = studentMemberships.some(
        (m) => m.gradeId && m.gradeId !== effectiveGradeId
      );
      if (mismatched) {
        throw AppError.forbidden(
          'One or more selected students do not belong to the grade level required for this course'
        );
      }
    }
  }

  const courseStatus = (data.status as CourseStatus | undefined) ?? CourseStatus.DRAFT;

  const course = await withTenantEntitlementLock(tenantId, async (tx) => {
    const state = await getTenantBillingState(tenantId, tx);
    const existingCourses = await tx.course.count({ where: { tenantId } });
    assertWithinLimit(state, ENTITLEMENT_KEYS.MAX_COURSES, existingCourses);
    const created = await tx.course.create({
      data: {
        tenantId,
        authorId: req.user!.id,
        title: data.title,
        slug: data.slug,
        summary: data.summary,
        description: data.description,
        coverImageUrl: data.coverImageUrl,
        category: data.category,
        skillLevel: data.skillLevel,
        targetGrade: data.targetGrade,
        estimatedHours: data.estimatedHours,
        prerequisites: data.prerequisites,
        programId: data.programId || null,
        gradeId: effectiveGradeId,
        classId: data.classId || null,
        subjectId: data.subjectId || null,
        status: courseStatus,
        ...(courseStatus === CourseStatus.PUBLISHED ? { publishedAt: new Date() } : {}),
      },
      include: {
        grade: { select: { id: true, name: true, code: true } },
        schoolClass: { select: { id: true, name: true, section: true, classCode: true } },
        subject: { select: { id: true, name: true, code: true } },
      },
    });

    if (teacherUserIds.length > 0) {
      await tx.courseTeacher.createMany({
        data: teacherUserIds.map((teacherUserId) => ({
          tenantId,
          courseId: created.id,
          teacherUserId,
          assignedById: req.user!.id,
        })),
        skipDuplicates: true,
      });

      if (created.classId && created.subjectId) {
        await tx.classSubjectTeacher.createMany({
          data: teacherUserIds.map((teacherUserId) => ({
            tenantId,
            classId: created.classId!,
            subjectId: created.subjectId!,
            teacherUserId,
            assignedById: req.user!.id,
          })),
          skipDuplicates: true,
        });
      }
    }

    const enrollmentsToCreate = new Set<string>(studentUserIds);
    if (created.classId && data.enrollClassStudents) {
      const classEnrollments = await tx.classEnrollment.findMany({
        where: { tenantId, classId: created.classId, status: EnrollmentStatus.ACTIVE },
        select: { studentUserId: true },
      });
      for (const ce of classEnrollments) {
        enrollmentsToCreate.add(ce.studentUserId);
      }
    }

    if (enrollmentsToCreate.size > 0) {
      await tx.enrollment.createMany({
        data: Array.from(enrollmentsToCreate).map((userId) => ({
          tenantId,
          courseId: created.id,
          userId,
          status: EnrollmentStatus.ACTIVE,
        })),
        skipDuplicates: true,
      });
    }

    return created;
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId,
    action: 'COURSE_CREATED',
    entityType: 'Course',
    entityId: course.id,
    metadata: {
      title: course.title,
      slug: course.slug,
      gradeId: course.gradeId,
      classId: course.classId,
      subjectId: course.subjectId,
    },
    ipAddress: req.ip,
  });

  return sendSuccess(res, course, 201);
}

export async function updateCourse(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const data = updateCourseSchema.parse(req.body);

  const existing = await prisma.course.findUnique({ where: { id: courseId } });
  if (!existing || existing.tenantId !== req.tenantId) {
    throw AppError.notFound('Course not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, existing);
  }

  assertCoordinatorGradeScope(
    req,
    existing.gradeId,
    'Grade coordinators can only modify courses in their assigned grade'
  );
  if (data.gradeId !== undefined) {
    assertCoordinatorGradeScope(
      req,
      data.gradeId,
      'Grade coordinators cannot reassign courses outside their assigned grade'
    );
  }

  if (data.gradeId) {
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: data.gradeId, tenantId: req.tenantId! },
    });
    if (!grade) {
      throw AppError.badRequest('The specified grade was not found in this organization');
    }
  }

  if (data.classId) {
    const sc = await prisma.schoolClass.findFirst({
      where: { id: data.classId, tenantId: req.tenantId! },
    });
    if (!sc) {
      throw AppError.badRequest('The specified class was not found in this organization');
    }
  }

  if (data.subjectId) {
    const subj = await prisma.subject.findFirst({
      where: { id: data.subjectId, tenantId: req.tenantId! },
    });
    if (!subj) {
      throw AppError.badRequest('The specified subject was not found in this organization');
    }
  }

  const updated = await prisma.course.update({
    where: { id: courseId },
    data: {
      ...(data.title ? { title: data.title } : {}),
      ...(data.slug ? { slug: data.slug } : {}),
      ...(data.summary !== undefined ? { summary: data.summary } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.coverImageUrl !== undefined ? { coverImageUrl: data.coverImageUrl } : {}),
      ...(data.category ? { category: data.category } : {}),
      ...(data.skillLevel ? { skillLevel: data.skillLevel } : {}),
      ...(data.targetGrade ? { targetGrade: data.targetGrade } : {}),
      ...(data.estimatedHours !== undefined ? { estimatedHours: data.estimatedHours } : {}),
      ...(data.gradeId !== undefined ? { gradeId: data.gradeId } : {}),
      ...(data.classId !== undefined ? { classId: data.classId } : {}),
      ...(data.subjectId !== undefined ? { subjectId: data.subjectId } : {}),
      ...(data.status
        ? {
            status: data.status as CourseStatus,
            ...(data.status === 'PUBLISHED' && !existing.publishedAt
              ? { publishedAt: new Date() }
              : {}),
          }
        : {}),
    },
    include: {
      grade: { select: { id: true, name: true, code: true } },
      schoolClass: { select: { id: true, name: true, section: true, classCode: true } },
      subject: { select: { id: true, name: true, code: true } },
    },
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_UPDATED',
    entityType: 'Course',
    entityId: courseId,
    metadata: { status: updated.status, title: updated.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

export async function deleteCourse(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;

  const existing = await prisma.course.findUnique({ where: { id: courseId } });
  if (!existing || existing.tenantId !== req.tenantId) {
    throw AppError.notFound('Course not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, existing);
  }

  await prisma.course.delete({ where: { id: courseId } });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_DELETED',
    entityType: 'Course',
    entityId: courseId,
    metadata: { title: existing.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, { message: 'Course deleted successfully' });
}

export async function addSection(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const data = createSectionSchema.parse(req.body);

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || course.tenantId !== req.tenantId) {
    throw AppError.notFound('Course not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, course);
  }

  assertCoordinatorGradeScope(
    req,
    course.gradeId,
    'Grade coordinators can only modify courses in their assigned grade'
  );

  const section = await prisma.courseSection.create({
    data: {
      courseId,
      title: data.title,
      description: data.description,
      orderIndex: data.orderIndex,
    },
  });

  return sendSuccess(res, section, 201);
}

export async function addLesson(req: Request, res: Response): Promise<Response> {
  const { sectionId } = req.params;
  const data = createLessonSchema.parse(req.body);

  const section = await prisma.courseSection.findUnique({
    where: { id: sectionId },
    include: { course: true },
  });

  if (!section || section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Module/Section not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, section.course);
  }

  assertCoordinatorGradeScope(
    req,
    section.course.gradeId,
    'Grade coordinators can only add lessons to courses in their assigned grade'
  );

  if (data.videoAssetId) {
    const asset = await prisma.videoAsset.findFirst({
      where: { id: data.videoAssetId, tenantId: req.tenantId! },
      select: { id: true },
    });
    if (!asset) {
      throw AppError.badRequest('Video asset not found in this organization');
    }
  }

  const lesson = await prisma.lesson.create({
    data: {
      sectionId,
      title: data.title,
      slug: data.slug,
      description: data.description,
      type: data.type as LessonType,
      orderIndex: data.orderIndex,
      durationSec: data.durationSec,
      isPreview: data.isPreview,
      textContent: data.textContent,
      videoAssetId: data.videoAssetId,
    },
    include: {
      videoAsset: true,
      resources: true,
    },
  });

  await syncExternalVideoLink(
    lesson.id,
    lesson.title,
    data.type === 'VIDEO' ? data.externalVideoUrl : null
  );

  await syncLessonReferenceLinks(req.tenantId!, section.courseId, lesson.id, {
    linkedQuizId: data.linkedQuizId,
    linkedAssignmentId: data.linkedAssignmentId,
    linkedCodingExerciseId: data.linkedCodingExerciseId,
  });

  const savedResources = await prisma.lessonResource.findMany({
    where: { lessonId: lesson.id },
    orderBy: { createdAt: 'asc' },
  });

  return sendSuccess(res, {
    ...lesson,
    externalVideoUrl: extractExternalVideoUrl(savedResources),
    resources: serializeLessonDocuments(lesson.id, savedResources),
  }, 201);
}

export async function updateSection(req: Request, res: Response): Promise<Response> {
  const { sectionId } = req.params;
  const data = updateSectionSchema.parse(req.body);

  const section = await prisma.courseSection.findUnique({
    where: { id: sectionId },
    include: { course: true },
  });
  if (!section || section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Module/Section not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, section.course);
  }
  assertCoordinatorGradeScope(
    req,
    section.course.gradeId,
    'Grade coordinators can only modify courses in their assigned grade'
  );

  const updated = await prisma.courseSection.update({
    where: { id: sectionId },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
    },
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_SECTION_UPDATED',
    entityType: 'CourseSection',
    entityId: sectionId,
    metadata: { courseId: section.courseId, title: updated.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

export async function deleteSection(req: Request, res: Response): Promise<Response> {
  const { sectionId } = req.params;

  const section = await prisma.courseSection.findUnique({
    where: { id: sectionId },
    include: { course: true },
  });
  if (!section || section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Module/Section not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, section.course);
  }
  assertCoordinatorGradeScope(
    req,
    section.course.gradeId,
    'Grade coordinators can only modify courses in their assigned grade'
  );

  await prisma.courseSection.delete({ where: { id: sectionId } });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_SECTION_DELETED',
    entityType: 'CourseSection',
    entityId: sectionId,
    metadata: { courseId: section.courseId, title: section.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, { message: 'Section deleted successfully' });
}

export async function updateLesson(req: Request, res: Response): Promise<Response> {
  const { lessonId } = req.params;
  const data = updateLessonSchema.parse(req.body);

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson || lesson.section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Lesson not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, lesson.section.course);
  }
  assertCoordinatorGradeScope(
    req,
    lesson.section.course.gradeId,
    'Grade coordinators can only modify lessons in their assigned grade'
  );

  if (data.videoAssetId) {
    const asset = await prisma.videoAsset.findFirst({
      where: { id: data.videoAssetId, tenantId: req.tenantId! },
      select: { id: true },
    });
    if (!asset) {
      throw AppError.badRequest('Video asset not found in this organization');
    }
  }

  const updated = await prisma.lesson.update({
    where: { id: lessonId },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.slug !== undefined ? { slug: data.slug } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.type !== undefined ? { type: data.type as LessonType } : {}),
      ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
      ...(data.durationSec !== undefined ? { durationSec: data.durationSec } : {}),
      ...(data.isPreview !== undefined ? { isPreview: data.isPreview } : {}),
      ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
      ...(data.videoAssetId !== undefined ? { videoAssetId: data.videoAssetId } : {}),
    },
    include: {
      videoAsset: true,
      resources: { orderBy: { createdAt: 'asc' } },
    },
  });

  await syncExternalVideoLink(
    lessonId,
    updated.title,
    data.type && data.type !== 'VIDEO' ? null : data.externalVideoUrl
  );

  await syncLessonReferenceLinks(req.tenantId!, lesson.section.courseId, lessonId, {
    linkedQuizId: data.linkedQuizId,
    linkedAssignmentId: data.linkedAssignmentId,
    linkedCodingExerciseId: data.linkedCodingExerciseId,
  });

  const savedResources = await prisma.lessonResource.findMany({
    where: { lessonId },
    orderBy: { createdAt: 'asc' },
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_LESSON_UPDATED',
    entityType: 'Lesson',
    entityId: lessonId,
    metadata: { courseId: lesson.section.courseId, title: updated.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, {
    ...updated,
    externalVideoUrl: extractExternalVideoUrl(savedResources),
    resources: serializeLessonDocuments(lessonId, savedResources),
  });
}

export async function deleteLesson(req: Request, res: Response): Promise<Response> {
  const { lessonId } = req.params;

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson || lesson.section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Lesson not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, lesson.section.course);
  }
  assertCoordinatorGradeScope(
    req,
    lesson.section.course.gradeId,
    'Grade coordinators can only modify lessons in their assigned grade'
  );

  await prisma.lesson.delete({ where: { id: lessonId } });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'COURSE_LESSON_DELETED',
    entityType: 'Lesson',
    entityId: lessonId,
    metadata: { courseId: lesson.section.courseId, title: lesson.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, { message: 'Lesson deleted successfully' });
}

export async function requestVideoUploadUrl(req: Request, res: Response): Promise<Response> {
  const data = requestUploadUrlSchema.parse(req.body);

  if (data.courseId && req.tenantRole === TenantRole.TEACHER) {
    const course = await prisma.course.findUnique({ where: { id: data.courseId } });
    if (!course || course.tenantId !== req.tenantId) {
      throw AppError.notFound('Course not found');
    }
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, course);
  }

  await withTenantEntitlementLock(req.tenantId!, async (tx) => {
    const state = await getTenantBillingState(req.tenantId!, tx);
    const assetCount = await tx.videoAsset.count({ where: { tenantId: req.tenantId! } });
    assertWithinLimit(state, ENTITLEMENT_KEYS.MAX_VIDEO_ASSETS, assetCount);
    const dailyLimit = state.entitlements.numeric[ENTITLEMENT_KEYS.MAX_VIDEO_UPLOADS_PER_DAY];
    if (dailyLimit !== null && dailyLimit !== undefined) {
      const usedToday = await getUsageToday(req.tenantId!, USAGE_METRICS.VIDEO_UPLOADS, tx);
      if (usedToday >= dailyLimit) {
        throw AppError.quotaExceeded(
          'Daily video upload quota reached for this plan. Try again after 00:00 UTC.',
          {
            entitlement: ENTITLEMENT_KEYS.MAX_VIDEO_UPLOADS_PER_DAY,
            limit: dailyLimit,
            used: usedToday,
          }
        );
      }
    }
    await incrementUsage(req.tenantId!, USAGE_METRICS.VIDEO_UPLOADS, 1, tx);
  });

  const streamProvider = getStreamProvider();

  const result = await streamProvider.createDirectUpload({
    creatorTenantId: req.tenantId!,
    maxDurationSeconds: data.maxDurationSeconds,
    metadata: {
      tenantId: req.tenantId!,
      title: data.title,
      uploadedById: req.user!.id,
    },
  });

  const videoAsset = await prisma.videoAsset.create({
    data: {
      tenantId: req.tenantId!,
      courseId: data.courseId || null,
      uploadedById: req.user!.id,
      cloudflareUid: result.uid,
      title: data.title,
      status: VideoStatus.PENDING_UPLOAD,
      uploadUrl: result.uploadUrl,
      playbackUrl: `https://videodelivery.net/${result.uid}/manifest/video.m3u8`,
    },
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'VIDEO_UPLOAD_INITIATED',
    entityType: 'VideoAsset',
    entityId: videoAsset.id,
    metadata: { uid: result.uid, title: data.title },
    ipAddress: req.ip,
  });

  return sendSuccess(
    res,
    {
      videoAsset,
      uploadUrl: result.uploadUrl,
      uid: result.uid,
    },
    201
  );
}

export async function listMediaAssets(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  let where: Prisma.VideoAssetWhereInput = { tenantId };

  if (req.tenantRole === TenantRole.TEACHER) {
    const scope = await getTeacherAssignedScope(tenantId, req.user!.id);
    where = {
      tenantId,
      OR: [
        { uploadedById: req.user!.id },
        { course: buildTeacherCourseWhere(tenantId, req.user!.id, scope) },
      ],
    };
  }

  const assets = await prisma.videoAsset.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      uploadedBy: { select: { firstName: true, lastName: true, email: true } },
      course: { select: { title: true, id: true } },
    },
  });

  return sendSuccess(res, assets);
}

export async function getPlaybackToken(req: Request, res: Response): Promise<Response> {
  const { videoId } = req.params;

  const video = await prisma.videoAsset.findUnique({
    where: { id: videoId },
    include: {
      course: {
        select: {
          id: true,
          tenantId: true,
          authorId: true,
          gradeId: true,
          classId: true,
          subjectId: true,
          status: true,
        },
      },
    },
  });

  if (!video || video.tenantId !== req.tenantId) {
    throw AppError.notFound('Video asset not found');
  }

  if (req.tenantRole === TenantRole.TEACHER && video.course) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, video.course);
  }

  const isStaff =
    req.tenantRole === 'TENANT_OWNER' ||
    req.tenantRole === 'TENANT_ADMIN' ||
    req.tenantRole === 'TEACHER';
  if (!isStaff && video.course) {
    if (video.course.status === CourseStatus.DRAFT) {
      throw AppError.forbidden('Video belongs to an unpublished course');
    }
    if (video.course.gradeId && video.course.gradeId !== req.membership?.gradeId) {
      throw AppError.forbidden('Video is not accessible for your grade level');
    }
    await assertStudentCourseEnrollment(req.tenantId!, req.user!.id, video.course.id);
  }

  const streamProvider = getStreamProvider();
  const token = await streamProvider.generatePlaybackToken({
    videoUid: video.cloudflareUid,
    tenantId: req.tenantId!,
    userId: req.user!.id,
    expiresInSeconds: 3600,
  });

  return sendSuccess(res, {
    token,
    videoUid: video.cloudflareUid,
    playbackUrl: `https://videodelivery.net/${token}/manifest/video.m3u8`,
  });
}

// -------------------------------------------------------------
// COURSE-LEVEL TEACHER ASSIGNMENT & FILTERED BULK STUDENT ENROLLMENT
// -------------------------------------------------------------

export async function replaceCourseTeachers(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { courseId } = req.params;
  const data = replaceCourseTeachersSchema.parse(req.body);

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw AppError.notFound('Course not found');
  if (course.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');

  assertCoordinatorGradeScope(
    req,
    course.gradeId,
    'Grade coordinators can only assign teachers to courses in their assigned grade'
  );

  const uniqueTeacherIds = Array.from(new Set(data.teacherUserIds));
  if (uniqueTeacherIds.length > 0) {
    const memberships = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        userId: { in: uniqueTeacherIds },
        role: TenantRole.TEACHER,
        isActive: true,
      },
      select: { userId: true },
    });
    if (memberships.length !== uniqueTeacherIds.length) {
      throw AppError.badRequest(
        'One or more specified users are not active TEACHER members of this organization'
      );
    }
  }

  const assignments = await prisma.$transaction(async (tx) => {
    await tx.courseTeacher.deleteMany({
      where: { tenantId, courseId },
    });

    if (uniqueTeacherIds.length > 0) {
      await tx.courseTeacher.createMany({
        data: uniqueTeacherIds.map((teacherUserId) => ({
          tenantId,
          courseId,
          teacherUserId,
          assignedById: req.user!.id,
        })),
      });
    }

    if (data.syncClassSubject && course.classId && course.subjectId) {
      await tx.classSubjectTeacher.deleteMany({
        where: { tenantId, classId: course.classId, subjectId: course.subjectId },
      });
      if (uniqueTeacherIds.length > 0) {
        await tx.classSubjectTeacher.createMany({
          data: uniqueTeacherIds.map((teacherUserId) => ({
            tenantId,
            classId: course.classId!,
            subjectId: course.subjectId!,
            teacherUserId,
            assignedById: req.user!.id,
          })),
        });
      }
    }

    return tx.courseTeacher.findMany({
      where: { tenantId, courseId },
      include: {
        teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  });

  invalidateTeacherScopeCache(tenantId);

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'COURSE_TEACHERS_UPDATED',
    entityType: 'Course',
    entityId: courseId,
    metadata: { teacherUserIds: uniqueTeacherIds, teacherCount: uniqueTeacherIds.length },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    courseId,
    teachers: assignments.map((a) => a.teacher),
  });
}

export async function listCourseStudents(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { courseId } = req.params;
  const { classNumber, division } = req.query;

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

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw AppError.notFound('Course not found');
  if (course.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, course);
  } else {
    assertCoordinatorGradeScope(req, course.gradeId);
  }

  const enrollments = await prisma.enrollment.findMany({
    where: {
      tenantId,
      courseId,
      status: { not: EnrollmentStatus.CANCELLED },
    },
    orderBy: { enrolledAt: 'asc' },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
        },
      },
    },
  });

  const userIds = enrollments.map((e) => e.userId);
  const memberships =
    userIds.length > 0
      ? await prisma.tenantMembership.findMany({
          where: {
            tenantId,
            userId: { in: userIds },
          },
          select: {
            userId: true,
            classNumber: true,
            division: true,
            grade: { select: { id: true, name: true, code: true } },
          },
        })
      : [];

  const membershipByUserId = new Map(memberships.map((m) => [m.userId, m]));

  const students = enrollments
    .map((e) => {
      const m = membershipByUserId.get(e.userId);
      return {
        enrollmentId: e.id,
        studentUserId: e.userId,
        firstName: e.user.firstName,
        lastName: e.user.lastName,
        email: e.user.email,
        status: e.status,
        enrolledAt: e.enrolledAt,
        classNumber: m?.classNumber ?? null,
        division: m?.division ?? null,
        grade: m?.grade ?? null,
      };
    })
    .filter((s) => {
      if (parsedClassNumber !== undefined && s.classNumber !== parsedClassNumber) return false;
      if (parsedDivision !== undefined && s.division !== parsedDivision) return false;
      return true;
    });

  return sendSuccess(res, {
    courseId: course.id,
    courseTitle: course.title,
    classId: course.classId,
    gradeId: course.gradeId,
    students,
  });
}

export async function bulkEnrollCourseStudents(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { courseId } = req.params;
  const data = bulkEnrollCourseStudentsSchema.parse(req.body);
  const coordGradeId = getCoordinatorGradeId(req);

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw AppError.notFound('Course not found');
  if (course.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');

  assertCoordinatorGradeScope(
    req,
    course.gradeId,
    'Grade coordinators can only enroll students into courses in their assigned grade'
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

  if (course.gradeId) {
    const mismatched = targetStudents.some((s) => s.gradeId && s.gradeId !== course.gradeId);
    if (mismatched) {
      throw AppError.forbidden(
        'One or more selected students do not belong to the grade level required for this course'
      );
    }
  }

  const targetUserIds = targetStudents.map((s) => s.userId);
  const summary = await prisma.$transaction(
    async (tx) => {
      const existingRows = await tx.enrollment.findMany({
        where: {
          tenantId,
          courseId,
          userId: { in: targetUserIds },
        },
        select: { id: true, userId: true, status: true },
      });
      const existingMap = new Map(existingRows.map((r) => [r.userId, r]));

      const toCreateUserIds: string[] = [];
      const toReactivateIds: string[] = [];
      let alreadyEnrolledCount = 0;

      for (const userId of targetUserIds) {
        const existing = existingMap.get(userId);
        if (!existing) {
          toCreateUserIds.push(userId);
        } else if (existing.status === EnrollmentStatus.CANCELLED) {
          toReactivateIds.push(existing.id);
        } else {
          alreadyEnrolledCount++;
        }
      }

      if (toCreateUserIds.length > 0) {
        await tx.enrollment.createMany({
          data: toCreateUserIds.map((userId) => ({
            tenantId,
            courseId,
            userId,
            status: EnrollmentStatus.ACTIVE,
          })),
          skipDuplicates: true,
        });
      }

      if (toReactivateIds.length > 0) {
        await tx.enrollment.updateMany({
          where: { id: { in: toReactivateIds } },
          data: { status: EnrollmentStatus.ACTIVE },
        });
      }

      if (data.syncClassEnrollment && course.classId) {
        const existingClassRows = await tx.classEnrollment.findMany({
          where: {
            tenantId,
            classId: course.classId,
            studentUserId: { in: targetUserIds },
          },
          select: { id: true, studentUserId: true, status: true },
        });
        const existingClassMap = new Map(
          existingClassRows.map((r) => [r.studentUserId, r])
        );

        const classToCreate = targetUserIds.filter((uid) => !existingClassMap.has(uid));
        const classToReactivateIds = existingClassRows
          .filter((r) => r.status === EnrollmentStatus.CANCELLED)
          .map((r) => r.id);

        if (classToCreate.length > 0) {
          await tx.classEnrollment.createMany({
            data: classToCreate.map((studentUserId) => ({
              tenantId,
              classId: course.classId!,
              studentUserId,
              enrolledById: req.user!.id,
              enrollmentMethod: 'MANUAL',
              status: EnrollmentStatus.ACTIVE,
            })),
            skipDuplicates: true,
          });
        }

        if (classToReactivateIds.length > 0) {
          await tx.classEnrollment.updateMany({
            where: { id: { in: classToReactivateIds } },
            data: {
              status: EnrollmentStatus.ACTIVE,
              enrolledById: req.user!.id,
            },
          });
        }
      }

      return {
        enrolledCount: targetUserIds.length,
        newlyEnrolledCount: toCreateUserIds.length + toReactivateIds.length,
        alreadyEnrolledCount,
      };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'COURSE_STUDENTS_BULK_ENROLLED',
    entityType: 'Course',
    entityId: courseId,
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
      courseId,
      ...summary,
      studentUserIds: targetUserIds,
    },
    summary.newlyEnrolledCount > 0 ? 201 : 200
  );
}

export async function removeStudentFromCourse(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { courseId, studentUserId } = req.params;

  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw AppError.notFound('Course not found');
  if (course.tenantId !== tenantId) throw AppError.forbidden('Cross-tenant access denied');
  assertCoordinatorGradeScope(req, course.gradeId);

  const existing = await prisma.enrollment.findUnique({
    where: {
      tenantId_userId_courseId: {
        tenantId,
        userId: studentUserId,
        courseId,
      },
    },
  });

  if (!existing || existing.status === EnrollmentStatus.CANCELLED) {
    throw AppError.notFound('Student enrollment not found in this course');
  }

  await prisma.enrollment.update({
    where: { id: existing.id },
    data: { status: EnrollmentStatus.CANCELLED },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'COURSE_STUDENT_REMOVED',
    entityType: 'Enrollment',
    entityId: existing.id,
    metadata: { courseId, studentUserId },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { message: 'Student removed from course' });
}
