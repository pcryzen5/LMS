import { AssessmentStatus, CourseStatus, EnrollmentStatus, LessonProgressStatus, Prisma, TenantRole } from '@prisma/client';
import { createReadStream } from 'fs';
import fs from 'fs/promises';
import { Readable } from 'stream';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import {
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  awardGamificationEvents,
  getOrCreateGamification,
} from '../../services/gamificationService.js';
import { buildTeacherCourseWhere, getTeacherAssignedScope } from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';
import {
  CLASS5_CHAPTERS,
  CLASS5_TEXTBOOK_TOTAL_PAGES,
} from './class5Curriculum.js';
import { provisionClass5CurriculumForCourse } from './class5Provisioner.js';
import {
  detectTextbookPdf,
  detectVideoLectures,
  resolveVideoFileBySlot,
} from './mediaResolver.js';

const saveReadingProgressSchema = z.object({
  currentPage: z.coerce.number().int().min(1).max(500),
  totalPages: z.coerce.number().int().min(1).max(500).optional(),
  lastTopicSlug: z.string().max(120).optional().nullable(),
  markChapterCompleted: z.coerce.number().int().min(1).max(20).optional(),
});

function parseNumberArray(raw: Prisma.JsonValue | null | undefined): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1)
    )
  ).sort((a, b) => a - b);
}

function classifyQuizForClass5(title: string): {
  kind: 'CHAPTER_QUIZ' | 'SECTIONAL_MOCK' | 'FULL_MOCK';
  chapterNumber: number | null;
} {
  const lower = title.toLowerCase();
  if (lower.includes('full class 5') || (lower.includes('full') && lower.includes('mock'))) {
    return { kind: 'FULL_MOCK', chapterNumber: null };
  }
  if (lower.includes('sectional') || lower.includes('mock test')) {
    return { kind: 'SECTIONAL_MOCK', chapterNumber: null };
  }
  const chMatch = title.match(/chapter\s+(\d+)/i);
  const chapterNumber = chMatch ? Number.parseInt(chMatch[1], 10) : null;
  return { kind: 'CHAPTER_QUIZ', chapterNumber };
}

function streamLocalFileWithRange(
  req: Request,
  res: Response,
  filePath: string,
  sizeBytes: number,
  mimeType: string,
  downloadName: string
): Response | void {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `inline; filename="${downloadName.replace(/"/g, '')}"`);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'private, max-age=300');

  const rangeHeader = req.headers.range;
  if (!rangeHeader) {
    res.setHeader('Content-Length', String(sizeBytes));
    res.status(200);
    createReadStream(filePath).pipe(res);
    return;
  }

  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) {
    res.status(416).setHeader('Content-Range', `bytes */${sizeBytes}`).end();
    return;
  }

  const start = match[1] ? Number.parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(Number.parseInt(match[2], 10), sizeBytes - 1) : sizeBytes - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= sizeBytes) {
    res.status(416).setHeader('Content-Range', `bytes */${sizeBytes}`).end();
    return;
  }

  const chunkSize = end - start + 1;
  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${sizeBytes}`);
  res.setHeader('Content-Length', String(chunkSize));
  createReadStream(filePath, { start, end }).pipe(res);
}

async function streamRemoteGitHubFileWithRange(
  req: Request,
  res: Response,
  remoteUrl: string,
  mimeType: string,
  downloadName: string
): Promise<Response | void> {
  const headers: Record<string, string> = {};
  if (req.headers.range) {
    headers.Range = req.headers.range;
  }
  if (config.CLASS5_MEDIA_GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${config.CLASS5_MEDIA_GITHUB_TOKEN}`;
  }

  const upstream = await fetch(remoteUrl, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15000),
  });

  if (!upstream.ok && upstream.status !== 206) {
    throw AppError.notFound('Class 5 media file could not be fetched from GitHub.');
  }

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  res.setHeader('Content-Disposition', `inline; filename="${downloadName.replace(/"/g, '')}"`);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'private, max-age=300');

  const contentRange = upstream.headers.get('content-range');
  if (contentRange) {
    res.setHeader('Content-Range', contentRange);
  }
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) {
    res.setHeader('Content-Length', contentLength);
  }

  res.status(upstream.status);
  if (!upstream.body) {
    return res.end();
  }

  Readable.fromWeb(upstream.body as unknown as WebReadableStream).pipe(res);
}

export async function getClass5CourseHub(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const course = await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  const [
    fullCourse,
    readingProgressRecord,
    gamification,
    textbookInfo,
    videoSlots,
    quizzes,
  ] = await Promise.all([
    prisma.course.findUniqueOrThrow({
      where: { id: course.id },
      include: {
        grade: { select: { id: true, name: true, code: true } },
        schoolClass: { select: { id: true, name: true, section: true, classCode: true } },
        subject: { select: { id: true, name: true, code: true } },
        sections: {
          orderBy: { orderIndex: 'asc' },
          include: {
            lessons: {
              orderBy: { orderIndex: 'asc' },
              select: {
                id: true,
                slug: true,
                title: true,
                type: true,
                durationSec: true,
                orderIndex: true,
              },
            },
          },
        },
      },
    }),
    prisma.textbookReadingProgress.findUnique({
      where: { tenantId_userId_courseId: { tenantId, userId, courseId: course.id } },
    }),
    getOrCreateGamification(tenantId, userId),
    detectTextbookPdf(),
    detectVideoLectures(
      course.id,
      CLASS5_CHAPTERS.filter((c) => c.chapterNumber <= 9).map((c) => ({
        chapterNumber: c.chapterNumber,
        videoTitle: c.videoTitle,
      }))
    ),
    prisma.quiz.findMany({
      where: {
        tenantId,
        courseId: course.id,
        status: AssessmentStatus.PUBLISHED,
      },
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { questions: true } },
        attempts: {
          where: { tenantId, userId },
          orderBy: { attemptNumber: 'desc' },
          select: {
            id: true,
            attemptNumber: true,
            status: true,
            scorePercent: true,
            passed: true,
            resultsReleased: true,
          },
        },
      },
    }),
  ]);

  const allLessons = fullCourse.sections.flatMap((s) => s.lessons);
  const lessonIds = allLessons.map((l) => l.id);
  const progressRows =
    lessonIds.length > 0
      ? await prisma.lessonProgress.findMany({
          where: { tenantId, userId, lessonId: { in: lessonIds } },
        })
      : [];
  const progressByLessonId = new Map(progressRows.map((p) => [p.lessonId, p]));

  const videoLessonBySlot = new Map<number, (typeof allLessons)[number]>();
  const textbookLessonByChapter = new Map<number, (typeof allLessons)[number]>();

  for (const lesson of allLessons) {
    const vidMatch = lesson.slug.match(/^ch(\d+)-video$/i);
    if (vidMatch) {
      videoLessonBySlot.set(Number.parseInt(vidMatch[1], 10), lesson);
    }
    const docMatch = lesson.slug.match(/^ch(\d+)-textbook$/i);
    if (docMatch) {
      textbookLessonByChapter.set(Number.parseInt(docMatch[1], 10), lesson);
    }
    if (lesson.slug === 'rev-guide') {
      textbookLessonByChapter.set(10, lesson);
    }
  }

  const enrichedVideos = videoSlots.map((slot) => {
    const linkedLesson = videoLessonBySlot.get(slot.slot) ?? null;
    const lp = linkedLesson ? progressByLessonId.get(linkedLesson.id) : undefined;
    return {
      ...slot,
      lessonId: linkedLesson?.id ?? null,
      lessonProgressStatus: lp?.status ?? LessonProgressStatus.NOT_STARTED,
      lastPositionMs: lp?.lastPositionMs ?? 0,
    };
  });

  const formattedQuizzes = quizzes.map((q) => {
    const meta = classifyQuizForClass5(q.title);
    const myAttempts = q.attempts;
    const releasedScores = myAttempts
      .filter((a) => a.resultsReleased && a.scorePercent !== null)
      .map((a) => a.scorePercent as number);
    const bestScorePercent = releasedScores.length > 0 ? Math.max(...releasedScores) : null;
    const passed = myAttempts.some((a) => a.resultsReleased && a.passed === true);
    const inProgressAttempt = myAttempts.find((a) => a.status === 'IN_PROGRESS');

    return {
      id: q.id,
      title: q.title,
      description: q.description,
      kind: meta.kind,
      chapterNumber: meta.chapterNumber,
      questionCount: q._count.questions,
      timeLimitMinutes: q.timeLimitMinutes,
      maxAttempts: q.maxAttempts,
      passingScorePercent: q.passingScorePercent,
      myAttemptCount: myAttempts.length,
      bestScorePercent,
      passed,
      inProgressAttemptId: inProgressAttempt?.id ?? null,
    };
  });

  const visitedPages = parseNumberArray(readingProgressRecord?.visitedPages);
  const completedChapters = parseNumberArray(readingProgressRecord?.completedChapters);
  const totalPages = readingProgressRecord?.totalPages ?? CLASS5_TEXTBOOK_TOTAL_PAGES;

  return sendSuccess(res, {
    course: {
      id: fullCourse.id,
      title: fullCourse.title,
      slug: fullCourse.slug,
      summary: fullCourse.summary,
      grade: fullCourse.grade,
      schoolClass: fullCourse.schoolClass,
      subject: fullCourse.subject,
    },
    textbook: {
      available: textbookInfo.available,
      filename: textbookInfo.filename,
      sizeBytes: textbookInfo.sizeBytes,
      folderName: textbookInfo.folderName,
      totalPages,
      streamUrl: textbookInfo.available
        ? `/api/v1/class5/courses/${encodeURIComponent(fullCourse.id)}/media/textbook`
        : null,
      chapters: CLASS5_CHAPTERS.map((ch) => ({
        ...ch,
        textbookLessonId: textbookLessonByChapter.get(ch.chapterNumber)?.id ?? null,
        completed: completedChapters.includes(ch.chapterNumber),
      })),
    },
    readingProgress: {
      currentPage: readingProgressRecord?.currentPage ?? 1,
      furthestPage: readingProgressRecord?.furthestPage ?? 1,
      totalPages,
      visitedPages,
      completedChapters,
      lastTopicSlug: readingProgressRecord?.lastTopicSlug ?? null,
      percentRead:
        totalPages > 0 ? Math.min(100, Math.round((visitedPages.length / totalPages) * 100)) : 0,
    },
    videoLectures: enrichedVideos,
    chapterQuizzes: formattedQuizzes.filter((q) => q.kind === 'CHAPTER_QUIZ'),
    mockTests: formattedQuizzes.filter((q) => q.kind !== 'CHAPTER_QUIZ'),
    gamification,
  });
}

export async function saveClass5ReadingProgress(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = saveReadingProgressSchema.parse(req.body);

  const course = await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  const existing = await prisma.textbookReadingProgress.findUnique({
    where: { tenantId_userId_courseId: { tenantId, userId, courseId: course.id } },
  });

  const totalPages = Math.max(
    data.totalPages ?? existing?.totalPages ?? CLASS5_TEXTBOOK_TOTAL_PAGES,
    data.currentPage
  );
  const currentPage = Math.min(data.currentPage, totalPages);

  const visitedSet = new Set(parseNumberArray(existing?.visitedPages));
  const newlyVisitedPages: number[] = [];
  if (!visitedSet.has(currentPage)) {
    visitedSet.add(currentPage);
    newlyVisitedPages.push(currentPage);
  }

  const completedSet = new Set(parseNumberArray(existing?.completedChapters));
  const newlyCompletedChapters: number[] = [];

  if (data.markChapterCompleted) {
    const chDef = CLASS5_CHAPTERS.find((c) => c.chapterNumber === data.markChapterCompleted);
    if (chDef) {
      for (let p = chDef.startPage; p <= chDef.endPage; p++) {
        visitedSet.add(p);
      }
      if (!completedSet.has(chDef.chapterNumber)) {
        completedSet.add(chDef.chapterNumber);
        newlyCompletedChapters.push(chDef.chapterNumber);
      }
    }
  }

  for (const ch of CLASS5_CHAPTERS) {
    if (completedSet.has(ch.chapterNumber)) continue;
    let allVisited = true;
    for (let p = ch.startPage; p <= ch.endPage; p++) {
      if (!visitedSet.has(p)) {
        allVisited = false;
        break;
      }
    }
    if (allVisited) {
      completedSet.add(ch.chapterNumber);
      newlyCompletedChapters.push(ch.chapterNumber);
    }
  }

  const visitedPages = Array.from(visitedSet).sort((a, b) => a - b);
  const completedChapters = Array.from(completedSet).sort((a, b) => a - b);
  const furthestPage = Math.max(existing?.furthestPage ?? 1, currentPage);

  const updated = await prisma.textbookReadingProgress.upsert({
    where: { tenantId_userId_courseId: { tenantId, userId, courseId: course.id } },
    update: {
      currentPage,
      furthestPage,
      totalPages,
      visitedPages,
      completedChapters,
      lastTopicSlug:
        data.lastTopicSlug !== undefined ? data.lastTopicSlug : existing?.lastTopicSlug ?? null,
    },
    create: {
      tenantId,
      userId,
      courseId: course.id,
      currentPage,
      furthestPage,
      totalPages,
      visitedPages,
      completedChapters,
      lastTopicSlug: data.lastTopicSlug ?? null,
    },
  });

  // Sync newly completed chapters into seeded textbook LessonProgress records
  if (newlyCompletedChapters.length > 0) {
    const targetSlugs = newlyCompletedChapters.map((chNum) =>
      chNum === 10 ? 'rev-guide' : `ch${chNum}-textbook`
    );
    const lessons = await prisma.lesson.findMany({
      where: {
        section: { courseId: course.id },
        slug: { in: targetSlugs },
      },
      select: { id: true },
    });
    const now = new Date();
    for (const lesson of lessons) {
      await prisma.lessonProgress.upsert({
        where: { tenantId_userId_lessonId: { tenantId, userId, lessonId: lesson.id } },
        update: {
          status: LessonProgressStatus.COMPLETED,
          percentWatched: 100,
          lastClientTimestamp: now,
          completedAt: now,
        },
        create: {
          tenantId,
          userId,
          lessonId: lesson.id,
          status: LessonProgressStatus.COMPLETED,
          lastPositionMs: 0,
          percentWatched: 100,
          lastClientTimestamp: now,
          completedAt: now,
        },
      });
    }
  }

  const xpEvents: Array<{ key: string; xp: number }> = [
    ...newlyVisitedPages.map((p) => ({
      key: `pdf-page:${course.id}:${p}`,
      xp: 5,
    })),
    ...completedChapters.map((chNum) => ({
      key: `chapter-read:${course.id}:${chNum}`,
      xp: 25,
    })),
  ];

  const candidateBadges = completedChapters
    .map((chNum) => CLASS5_CHAPTERS.find((c) => c.chapterNumber === chNum)?.badgeCode)
    .filter((code): code is string => Boolean(code));

  const gamificationResult = await awardGamificationEvents(
    tenantId,
    userId,
    xpEvents,
    candidateBadges
  );

  return sendSuccess(res, {
    readingProgress: {
      currentPage: updated.currentPage,
      furthestPage: updated.furthestPage,
      totalPages: updated.totalPages,
      visitedPages,
      completedChapters,
      lastTopicSlug: updated.lastTopicSlug,
      percentRead:
        updated.totalPages > 0
          ? Math.min(100, Math.round((visitedPages.length / updated.totalPages) * 100))
          : 0,
    },
    gamification: gamificationResult.gamification,
    xpEarnedDelta: gamificationResult.xpEarnedDelta,
    newlyUnlockedBadges: gamificationResult.newlyUnlockedBadges,
  });
}

export async function streamClass5Textbook(req: Request, res: Response): Promise<Response | void> {
  const { courseId } = req.params;
  await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  const pdfInfo = await detectTextbookPdf();
  if (!pdfInfo.available || !pdfInfo.filename || pdfInfo.sizeBytes === null) {
    throw new AppError(
      'Class 5 textbook PDF is not available in media _content_5.',
      404,
      'MEDIA_NOT_AVAILABLE'
    );
  }

  if (pdfInfo.source === 'github' && pdfInfo.remoteUrl) {
    return streamRemoteGitHubFileWithRange(
      req,
      res,
      pdfInfo.remoteUrl,
      pdfInfo.mimeType,
      pdfInfo.filename
    );
  }

  if (!pdfInfo.absolutePath) {
    throw new AppError('Class 5 textbook PDF path unavailable.', 404, 'MEDIA_NOT_AVAILABLE');
  }

  const stat = await fs.stat(pdfInfo.absolutePath);
  return streamLocalFileWithRange(
    req,
    res,
    pdfInfo.absolutePath,
    stat.size,
    pdfInfo.mimeType,
    pdfInfo.filename
  );
}

export async function streamClass5Video(req: Request, res: Response): Promise<Response | void> {
  const { courseId, slot } = req.params;
  await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  if (!/^\d{1,2}$/.test(slot)) {
    throw AppError.badRequest('Invalid video lecture slot parameter');
  }

  const video = await resolveVideoFileBySlot(slot);
  if (!video) {
    throw new AppError(
      `Video lecture slot ${slot} is not uploaded yet in media _content_5.`,
      404,
      'MEDIA_NOT_AVAILABLE'
    );
  }

  if (video.source === 'github' && video.remoteUrl) {
    return streamRemoteGitHubFileWithRange(
      req,
      res,
      video.remoteUrl,
      video.mimeType,
      video.filename
    );
  }

  if (!video.absolutePath) {
    throw new AppError('Video lecture local path unavailable.', 404, 'MEDIA_NOT_AVAILABLE');
  }

  const stat = await fs.stat(video.absolutePath);
  return streamLocalFileWithRange(
    req,
    res,
    video.absolutePath,
    stat.size,
    video.mimeType,
    video.filename
  );
}

export async function getMyClass5Gamification(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const isStaff = isStaffRole(req.tenantRole);

  const gamification = await getOrCreateGamification(tenantId, userId);

  let courseWhere: Prisma.CourseWhereInput = {
    tenantId,
    OR: [
      { slug: { contains: 'computer-it', mode: 'insensitive' } },
      { subject: { code: 'CS-IT' } },
    ],
    grade: { code: 'G5' },
  };

  if (req.tenantRole === TenantRole.TEACHER) {
    const scope = await getTeacherAssignedScope(tenantId, userId);
    courseWhere = {
      AND: [courseWhere, buildTeacherCourseWhere(tenantId, userId, scope)],
    };
  } else if (!isStaff) {
    const studentGradeId = req.membership?.gradeId;
    courseWhere = {
      AND: [
        courseWhere,
        { status: CourseStatus.PUBLISHED },
        ...(studentGradeId ? [{ gradeId: studentGradeId }] : []),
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

  const class5Course = await prisma.course.findFirst({
    where: courseWhere,
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      title: true,
      slug: true,
    },
  });

  return sendSuccess(res, {
    gamification,
    class5Course,
  });
}

export async function provisionClass5CourseCurriculum(
  req: Request,
  res: Response
): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;

  if (!isStaffRole(req.tenantRole)) {
    throw AppError.forbidden('Only teachers and school administrators can provision quizzes');
  }

  const course = await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });
  const summary = await provisionClass5CurriculumForCourse(prisma, {
    tenantId,
    courseId: course.id,
    authorId: req.user!.id,
    gradeId: course.gradeId,
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CLASS5_CURRICULUM_PROVISIONED',
    entityType: 'Course',
    entityId: course.id,
    metadata: summary as unknown as Prisma.InputJsonValue,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, summary);
}
