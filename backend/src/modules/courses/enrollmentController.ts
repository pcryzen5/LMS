import { CourseStatus, EnrollmentStatus, LessonProgressStatus, Prisma, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
  assertStudentCourseEnrollment,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { getCoordinatorGradeId } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import { recordLessonCompletionGamification } from '../../services/gamificationService.js';
import {
  assertTeacherCanAccessCourse,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';
import {
  extractExternalVideoUrl,
  serializeLessonDocuments,
} from './lessonResourceController.js';

const enrollBodySchema = z
  .object({
    userId: z.string().uuid().optional(),
  })
  .optional();

const saveProgressSchema = z.object({
  lastPositionMs: z.number().min(0).max(86_400_000).default(0),
  percentWatched: z.number().min(0).max(100).default(0),
  clientTimestamp: z.union([z.number(), z.string()]).optional(),
  status: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED']).default('IN_PROGRESS'),
});

export async function listTenantCoursesForLearner(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const isStaff = isStaffRole(req.tenantRole);
  const studentGradeId = req.membership?.gradeId;
  const coordGradeId = getCoordinatorGradeId(req);

  let where: Prisma.CourseWhereInput = {
    tenantId,
    ...(coordGradeId ? { gradeId: coordGradeId } : {}),
  };
  if (req.tenantRole === TenantRole.TEACHER) {
    const scope = await getTeacherAssignedScope(tenantId, userId);
    where = buildTeacherCourseWhere(tenantId, userId, scope);
  } else if (!isStaff) {
    where = {
      tenantId,
      status: CourseStatus.PUBLISHED,
      AND: [
        {
          OR: [{ gradeId: null }, ...(studentGradeId ? [{ gradeId: studentGradeId }] : [])],
        },
        {
          enrollments: {
            some: {
              tenantId,
              userId,
              status: { not: EnrollmentStatus.CANCELLED },
            },
          },
        },
      ],
    };
  }

  const courses = await prisma.course.findMany({
    where,
    orderBy: { orderIndex: 'asc' },
    include: {
      grade: { select: { id: true, name: true, code: true } },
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
      subject: { select: { id: true, name: true, code: true } },
      courseTeachers: {
        include: {
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      sections: {
        include: {
          lessons: {
            select: { id: true },
          },
        },
      },
      enrollments: {
        where: { tenantId, userId },
        select: { id: true, status: true, enrolledAt: true, completedAt: true },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
        },
      },
    },
  });

  const allLessonIds = courses.flatMap((c) =>
    c.sections.flatMap((s) => s.lessons.map((l) => l.id))
  );

  const progressRows =
    allLessonIds.length > 0
      ? await prisma.lessonProgress.findMany({
          where: {
            tenantId,
            userId,
            lessonId: { in: allLessonIds },
          },
        })
      : [];

  const progressByLessonId = new Map(progressRows.map((p) => [p.lessonId, p]));

  const payload = courses.map((course) => {
    const lessonIds = course.sections.flatMap((s) => s.lessons.map((l) => l.id));
    const totalLessons = lessonIds.length;
    const completedLessons = lessonIds.filter(
      (id) => progressByLessonId.get(id)?.status === LessonProgressStatus.COMPLETED
    ).length;
    const enrollment = course.enrollments[0] || null;
    const percentWatched =
      totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

    const teacherMap = new Map<
      string,
      { id: string; firstName: string; lastName: string; email: string }
    >();
    for (const ct of course.courseTeachers) {
      teacherMap.set(ct.teacher.id, ct.teacher);
    }
    if (course.schoolClass && course.subjectId) {
      for (const st of course.schoolClass.subjectTeachers) {
        if (st.subjectId === course.subjectId) {
          teacherMap.set(st.teacher.id, st.teacher);
        }
      }
    }

    return {
      id: course.id,
      tenantId: course.tenantId,
      slug: course.slug,
      title: course.title,
      summary: course.summary,
      description: course.description || course.summary || '',
      category: course.category,
      skillLevel: course.skillLevel,
      targetGrade: course.targetGrade,
      gradeId: course.gradeId,
      grade: course.grade,
      classId: course.classId,
      schoolClass: course.schoolClass
        ? {
            id: course.schoolClass.id,
            name: course.schoolClass.name,
            section: course.schoolClass.section,
            classCode: course.schoolClass.classCode,
          }
        : null,
      subjectId: course.subjectId,
      subject: course.subject,
      teachers: Array.from(teacherMap.values()),
      enrolledCount: course._count.enrollments,
      status: course.status,
      enrolled: Boolean(enrollment && enrollment.status !== EnrollmentStatus.CANCELLED),
      enrollmentStatus: enrollment?.status ?? null,
      progress: {
        completedLessons,
        totalLessons,
        percentWatched,
        completed:
          enrollment?.status === EnrollmentStatus.COMPLETED ||
          (totalLessons > 0 && completedLessons === totalLessons),
      },
    };
  });

  return sendSuccess(res, payload);
}

export async function enrollInCourse(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const isStaff = isStaffRole(req.tenantRole);
  const body = enrollBodySchema.parse(req.body);

  const course = await assertCourseAndGradeAccess(courseId, req, {
    allowDraftForStaff: true,
    requireStudentEnrollment: false,
  });

  let targetUserId = req.user!.id;
  if (body?.userId && body.userId !== req.user!.id) {
    if (!isStaff) {
      throw AppError.forbidden('Students can only enroll themselves');
    }
    const targetMembership = await prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId,
          userId: body.userId,
        },
      },
    });
    if (!targetMembership || !targetMembership.isActive) {
      throw AppError.badRequest('Target user is not an active member of this organization');
    }
    if (course.gradeId && targetMembership.role === 'STUDENT' && targetMembership.gradeId !== course.gradeId) {
      throw AppError.forbidden('Target student is not in the grade required for this course');
    }
    targetUserId = body.userId;
  }

  if (!isStaff && targetUserId === req.user!.id) {
    const settings = await prisma.tenantSettings.findUnique({
      where: { tenantId },
    });
    const existing = await prisma.enrollment.findUnique({
      where: {
        tenantId_userId_courseId: {
          tenantId,
          userId: targetUserId,
          courseId,
        },
      },
    });
    if (existing && existing.status !== EnrollmentStatus.CANCELLED) {
      return sendSuccess(res, existing);
    }
    if (settings && !settings.allowSelfEnrollment) {
      throw AppError.forbidden(
        'Self-enrollment is disabled for this organization; contact your teacher or school admin'
      );
    }
  }

  const existing = await prisma.enrollment.findUnique({
    where: {
      tenantId_userId_courseId: {
        tenantId,
        userId: targetUserId,
        courseId,
      },
    },
  });

  const enrollment = existing
    ? await prisma.enrollment.update({
        where: { id: existing.id },
        data: {
          status:
            existing.status === EnrollmentStatus.COMPLETED
              ? EnrollmentStatus.COMPLETED
              : EnrollmentStatus.ACTIVE,
        },
      })
    : await prisma.enrollment.create({
        data: {
          tenantId,
          userId: targetUserId,
          courseId,
          status: EnrollmentStatus.ACTIVE,
        },
      });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId,
    action: 'COURSE_ENROLLED',
    entityType: 'Enrollment',
    entityId: enrollment.id,
    metadata: { courseId, targetUserId },
    ipAddress: req.ip,
  });

  return sendSuccess(res, enrollment, existing ? 200 : 201);
}

export async function getLessonDetail(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const { lessonId } = req.params;
  const tenantId = req.tenantId!;

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      videoAsset: true,
      resources: { orderBy: { createdAt: 'asc' } },
      quizzes: { select: { id: true, title: true, status: true, maxAttempts: true } },
      assignments: { select: { id: true, title: true, status: true, practicalType: true, maxScore: true } },
      codingExercises: { select: { id: true, title: true, status: true, language: true } },
      section: {
        include: {
          course: {
            select: {
              id: true,
              tenantId: true,
              authorId: true,
              title: true,
              status: true,
              gradeId: true,
              classId: true,
              subjectId: true,
            },
          },
        },
      },
    },
  });

  if (!lesson) {
    throw AppError.notFound('Lesson not found');
  }

  const course = lesson.section.course;
  if (course.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, course);
  }

  const isStaff = isStaffRole(req.tenantRole);
  if (!isStaff) {
    if (course.status !== CourseStatus.PUBLISHED) {
      throw AppError.forbidden('This course is not published');
    }
    if (course.gradeId && course.gradeId !== req.membership?.gradeId) {
      throw AppError.forbidden('This lesson is not available for your grade level');
    }
    await assertStudentCourseEnrollment(tenantId, req.user!.id, course.id);
  }

  return sendSuccess(res, {
    id: lesson.id,
    courseId: course.id,
    courseTitle: course.title,
    sectionId: lesson.sectionId,
    sectionTitle: lesson.section.title,
    title: lesson.title,
    description: lesson.description,
    type: lesson.type,
    content: lesson.textContent ?? lesson.description ?? '',
    textContent: lesson.textContent,
    durationSec: lesson.durationSec,
    videoUid: lesson.videoAsset?.isReadyToStream ? lesson.videoAsset.cloudflareUid : undefined,
    externalVideoUrl: extractExternalVideoUrl(lesson.resources),
    videoAsset: lesson.videoAsset,
    resources: serializeLessonDocuments(lesson.id, lesson.resources),
    linkedQuizzes: isStaff
      ? lesson.quizzes
      : lesson.quizzes.filter((q) => q.status === 'PUBLISHED'),
    linkedAssignments: isStaff
      ? lesson.assignments
      : lesson.assignments.filter((a) => a.status === 'PUBLISHED'),
    linkedCodingExercises: isStaff
      ? lesson.codingExercises
      : lesson.codingExercises.filter((e) => e.status === 'PUBLISHED'),
  });
}

export async function getLessonProgress(req: Request, res: Response): Promise<Response> {
  const { lessonId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      section: {
        include: {
          course: {
            select: { id: true, tenantId: true, status: true, gradeId: true },
          },
        },
      },
    },
  });

  if (!lesson) {
    throw AppError.notFound('Lesson not found');
  }

  await assertCourseAndGradeAccess(lesson.section.course.id, req, { allowDraftForStaff: true });

  const progress = await prisma.lessonProgress.findUnique({
    where: {
      tenantId_userId_lessonId: {
        tenantId,
        userId,
        lessonId,
      },
    },
  });

  return sendSuccess(
    res,
    progress ?? {
      lessonId,
      status: LessonProgressStatus.NOT_STARTED,
      lastPositionMs: 0,
      percentWatched: 0,
      lastClientTimestamp: null,
      completedAt: null,
    }
  );
}

export async function saveLessonProgress(req: Request, res: Response): Promise<Response> {
  const { lessonId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = saveProgressSchema.parse(req.body);

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      section: {
        include: {
          course: {
            select: { id: true, tenantId: true, status: true, gradeId: true },
          },
        },
      },
    },
  });

  if (!lesson) {
    throw AppError.notFound('Lesson not found');
  }

  const course = await assertCourseAndGradeAccess(lesson.section.course.id, req, {
    allowDraftForStaff: true,
  });

  const isStaff = isStaffRole(req.tenantRole);
  if (!isStaff) {
    const enrollment = await prisma.enrollment.findUnique({
      where: {
        tenantId_userId_courseId: {
          tenantId,
          userId,
          courseId: course.id,
        },
      },
    });
    if (!enrollment || enrollment.status === EnrollmentStatus.CANCELLED) {
      const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
      if (settings && !settings.allowSelfEnrollment) {
        throw AppError.forbidden('You must be enrolled in this course to record progress');
      }
      await prisma.enrollment.upsert({
        where: {
          tenantId_userId_courseId: { tenantId, userId, courseId: course.id },
        },
        update: { status: EnrollmentStatus.ACTIVE },
        create: { tenantId, userId, courseId: course.id, status: EnrollmentStatus.ACTIVE },
      });
    }
  }

  const clientTs = data.clientTimestamp ? new Date(data.clientTimestamp) : new Date();
  const existing = await prisma.lessonProgress.findUnique({
    where: {
      tenantId_userId_lessonId: {
        tenantId,
        userId,
        lessonId,
      },
    },
  });

  // Prevent stale browser updates from overwriting newer server progress
  if (
    existing?.lastClientTimestamp &&
    !Number.isNaN(clientTs.getTime()) &&
    clientTs.getTime() < existing.lastClientTimestamp.getTime()
  ) {
    return sendSuccess(res, existing);
  }

  // Never un-complete an already completed lesson via stale checkpoint
  const nextStatus =
    existing?.status === LessonProgressStatus.COMPLETED
      ? LessonProgressStatus.COMPLETED
      : (data.status as LessonProgressStatus);

  const completedAt =
    nextStatus === LessonProgressStatus.COMPLETED
      ? existing?.completedAt ?? new Date()
      : existing?.completedAt ?? null;

  const updated = await prisma.lessonProgress.upsert({
    where: {
      tenantId_userId_lessonId: {
        tenantId,
        userId,
        lessonId,
      },
    },
    update: {
      status: nextStatus,
      lastPositionMs: Math.round(data.lastPositionMs),
      percentWatched: nextStatus === LessonProgressStatus.COMPLETED ? 100 : data.percentWatched,
      lastClientTimestamp: Number.isNaN(clientTs.getTime()) ? new Date() : clientTs,
      completedAt,
    },
    create: {
      tenantId,
      userId,
      lessonId,
      status: nextStatus,
      lastPositionMs: Math.round(data.lastPositionMs),
      percentWatched: nextStatus === LessonProgressStatus.COMPLETED ? 100 : data.percentWatched,
      lastClientTimestamp: Number.isNaN(clientTs.getTime()) ? new Date() : clientTs,
      completedAt,
    },
  });

  if (
    nextStatus === LessonProgressStatus.COMPLETED &&
    existing?.status !== LessonProgressStatus.COMPLETED
  ) {
    await recordLessonCompletionGamification(tenantId, userId, lessonId, lesson.type).catch(
      () => null
    );
  }

  return sendSuccess(res, updated);
}

export async function getCourseProgressSummary(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  const [enrollment, sections] = await Promise.all([
    prisma.enrollment.findUnique({
      where: {
        tenantId_userId_courseId: { tenantId, userId, courseId },
      },
    }),
    prisma.courseSection.findMany({
      where: { courseId },
      orderBy: { orderIndex: 'asc' },
      include: {
        lessons: {
          orderBy: { orderIndex: 'asc' },
          select: { id: true, title: true },
        },
      },
    }),
  ]);

  const orderedLessons = sections.flatMap((s) => s.lessons);
  const lessonIds = orderedLessons.map((l) => l.id);

  const progressRows =
    lessonIds.length > 0
      ? await prisma.lessonProgress.findMany({
          where: {
            tenantId,
            userId,
            lessonId: { in: lessonIds },
          },
        })
      : [];

  const completedIds = new Set(
    progressRows
      .filter((p) => p.status === LessonProgressStatus.COMPLETED)
      .map((p) => p.lessonId)
  );

  const nextLesson = orderedLessons.find((l) => !completedIds.has(l.id)) || orderedLessons[0] || null;
  const totalLessons = orderedLessons.length;
  const completedLessons = completedIds.size;
  const percentWatched =
    totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

  return sendSuccess(res, {
    courseId,
    enrolled: Boolean(enrollment && enrollment.status !== EnrollmentStatus.CANCELLED),
    enrollmentStatus: enrollment?.status ?? null,
    totalLessons,
    completedLessons,
    percentWatched,
    completed:
      enrollment?.status === EnrollmentStatus.COMPLETED ||
      (totalLessons > 0 && completedLessons === totalLessons),
    nextLessonId: nextLesson?.id ?? null,
    completedLessonIds: Array.from(completedIds),
  });
}
