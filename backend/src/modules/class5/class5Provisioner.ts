import {
  AssessmentStatus,
  LessonType,
  Prisma,
  PrismaClient,
  QuestionType,
} from '@prisma/client';
import {
  CLASS5_CHAPTERS,
  CLASS5_CHAPTER_QUIZZES,
  CLASS5_MOCK_TESTS,
} from './class5Curriculum.js';
import { detectTextbookPdf, detectVideoLectures } from './mediaResolver.js';

export interface ProvisionClass5Input {
  tenantId: string;
  courseId: string;
  authorId: string;
  gradeId?: string | null;
}

export interface ProvisionClass5Summary {
  courseId: string;
  sectionsCount: number;
  chapterQuizzesCount: number;
  mockTestsCount: number;
  totalQuestionsCount: number;
}

async function upsertLessonResource(
  prismaClient: PrismaClient,
  lessonId: string,
  title: string,
  fileUrl: string,
  fileType: string,
  fileSizeBytes: number | null
): Promise<void> {
  const existingRes = await prismaClient.lessonResource.findFirst({
    where: { lessonId, title },
  });
  if (existingRes) {
    await prismaClient.lessonResource.update({
      where: { id: existingRes.id },
      data: { fileUrl, fileType, fileSizeBytes },
    });
  } else {
    await prismaClient.lessonResource.create({
      data: { lessonId, title, fileUrl, fileType, fileSizeBytes },
    });
  }
}

export async function provisionClass5CurriculumForCourse(
  prismaClient: PrismaClient,
  input: ProvisionClass5Input
): Promise<ProvisionClass5Summary> {
  const { tenantId, courseId, authorId, gradeId = null } = input;

  const [textbookInfo, videoSlots] = await Promise.all([
    detectTextbookPdf(),
    detectVideoLectures(
      courseId,
      CLASS5_CHAPTERS.filter((c) => c.chapterNumber <= 9).map((c) => ({
        chapterNumber: c.chapterNumber,
        videoTitle: c.videoTitle,
      }))
    ),
  ]);

  const videoSlotMap = new Map(videoSlots.map((v) => [v.chapterNumber, v]));
  const chapterLessonIdMap = new Map<number, string>();

  for (const ch of CLASS5_CHAPTERS) {
    const existingSec = await prismaClient.courseSection.findFirst({
      where: { courseId, title: ch.title },
    });
    const section = existingSec
      ? await prismaClient.courseSection.update({
          where: { id: existingSec.id },
          data: {
            description: `${ch.theme} • Pages ${ch.startPage}–${ch.endPage}`,
            orderIndex: ch.chapterNumber,
          },
        })
      : await prismaClient.courseSection.create({
          data: {
            courseId,
            title: ch.title,
            description: `${ch.theme} • Pages ${ch.startPage}–${ch.endPage}`,
            orderIndex: ch.chapterNumber,
          },
        });

    const textbookSlug = ch.chapterNumber === 10 ? 'rev-guide' : `ch${ch.chapterNumber}-textbook`;
    const textbookTitle =
      ch.chapterNumber === 10
        ? 'Revision, Answer Guide & Glossary (Pages 31–34)'
        : `Chapter ${ch.chapterNumber} Textbook Reading (Pages ${ch.startPage}–${ch.endPage})`;
    const subtopicBullets = ch.subtopics.map((s) => `• ${s.title} (p. ${s.page})`).join('\n');

    const textbookLesson = await prismaClient.lesson.upsert({
      where: { sectionId_slug: { sectionId: section.id, slug: textbookSlug } },
      update: {
        title: textbookTitle,
        description: ch.summary,
        type: LessonType.DOCUMENT,
        orderIndex: 1,
        textContent: `${ch.summary}\n\nTopics covered:\n${subtopicBullets}`,
      },
      create: {
        sectionId: section.id,
        title: textbookTitle,
        slug: textbookSlug,
        description: ch.summary,
        type: LessonType.DOCUMENT,
        orderIndex: 1,
        durationSec: 420,
        textContent: `${ch.summary}\n\nTopics covered:\n${subtopicBullets}`,
      },
    });
    chapterLessonIdMap.set(ch.chapterNumber, textbookLesson.id);

    const pdfResourceName =
      textbookInfo.filename ?? 'Grade_5_Information_Technology_Textbook.pdf';
    await upsertLessonResource(
      prismaClient,
      textbookLesson.id,
      `Textbook PDF — ${ch.title}`,
      `/api/v1/class5/courses/${courseId}/media/textbook#page=${ch.startPage}`,
      'pdf',
      textbookInfo.sizeBytes
    );

    if (ch.chapterNumber <= 9) {
      const slotInfo = videoSlotMap.get(ch.chapterNumber);
      const videoSlug = `ch${ch.chapterNumber}-video`;
      const videoDesc = slotInfo?.available
        ? `Video lecture from media _content_5 (${slotInfo.filename})`
        : 'Video lecture slot ready — upload video to media _content_5 or read the interactive textbook chapter.';

      const videoLesson = await prismaClient.lesson.upsert({
        where: { sectionId_slug: { sectionId: section.id, slug: videoSlug } },
        update: {
          title: ch.videoTitle,
          description: videoDesc,
          type: LessonType.VIDEO,
          orderIndex: 2,
          textContent: `${ch.videoTitle}\nSource folder: media _content_5 (${slotInfo?.filename ?? `slot ${ch.chapterNumber} pending`}) | Textbook reference: ${pdfResourceName} p.${ch.startPage}`,
        },
        create: {
          sectionId: section.id,
          title: ch.videoTitle,
          slug: videoSlug,
          description: videoDesc,
          type: LessonType.VIDEO,
          orderIndex: 2,
          durationSec: 360,
          textContent: `${ch.videoTitle}\nSource folder: media _content_5 (${slotInfo?.filename ?? `slot ${ch.chapterNumber} pending`}) | Textbook reference: ${pdfResourceName} p.${ch.startPage}`,
        },
      });

      await upsertLessonResource(
        prismaClient,
        videoLesson.id,
        `Video Slot ${ch.chapterNumber}${slotInfo?.filename ? ` (${slotInfo.filename})` : ' (Coming Soon)'}`,
        `/api/v1/class5/courses/${courseId}/media/videos/${ch.chapterNumber}`,
        slotInfo?.mimeType ?? 'video/mp4',
        slotInfo?.sizeBytes ?? null
      );
    }
  }

  let totalQuestionsCount = 0;

  for (const quizSeed of [...CLASS5_CHAPTER_QUIZZES, ...CLASS5_MOCK_TESTS]) {
    const linkedLessonId =
      quizSeed.chapterNumber !== null ? chapterLessonIdMap.get(quizSeed.chapterNumber) ?? null : null;

    const existingQuiz = await prismaClient.quiz.findFirst({
      where: {
        tenantId,
        courseId,
        title: quizSeed.title,
      },
    });

    const quizRecord = existingQuiz
      ? await prismaClient.quiz.update({
          where: { id: existingQuiz.id },
          data: {
            lessonId: linkedLessonId,
            gradeId,
            description: quizSeed.description,
            instructions: quizSeed.instructions,
            status: AssessmentStatus.PUBLISHED,
            timeLimitMinutes: quizSeed.timeLimitMinutes,
            maxAttempts: quizSeed.maxAttempts,
            passingScorePercent: quizSeed.passingScorePercent,
            releaseResultsImmediately: true,
          },
        })
      : await prismaClient.quiz.create({
          data: {
            tenantId,
            courseId,
            lessonId: linkedLessonId,
            gradeId,
            authorId,
            title: quizSeed.title,
            description: quizSeed.description,
            instructions: quizSeed.instructions,
            status: AssessmentStatus.PUBLISHED,
            timeLimitMinutes: quizSeed.timeLimitMinutes,
            maxAttempts: quizSeed.maxAttempts,
            passingScorePercent: quizSeed.passingScorePercent,
            releaseResultsImmediately: true,
          },
        });

    const existingQuestions = await prismaClient.question.findMany({
      where: { tenantId, quizId: quizRecord.id },
      orderBy: { orderIndex: 'asc' },
    });
    const byOrder = new Map(existingQuestions.map((q) => [q.orderIndex, q]));

    for (const q of quizSeed.questions) {
      totalQuestionsCount++;
      const existingQ = byOrder.get(q.orderIndex);
      if (existingQ) {
        await prismaClient.question.update({
          where: { id: existingQ.id },
          data: {
            type: q.type as QuestionType,
            prompt: q.prompt,
            explanation: q.explanation,
            points: q.points,
            options: q.options as unknown as Prisma.InputJsonValue,
            correctAnswer: q.correctAnswer,
          },
        });
      } else {
        await prismaClient.question.create({
          data: {
            tenantId,
            quizId: quizRecord.id,
            type: q.type as QuestionType,
            prompt: q.prompt,
            explanation: q.explanation,
            points: q.points,
            orderIndex: q.orderIndex,
            options: q.options as unknown as Prisma.InputJsonValue,
            correctAnswer: q.correctAnswer,
          },
        });
      }
    }
  }

  return {
    courseId,
    sectionsCount: CLASS5_CHAPTERS.length,
    chapterQuizzesCount: CLASS5_CHAPTER_QUIZZES.length,
    mockTestsCount: CLASS5_MOCK_TESTS.length,
    totalQuestionsCount,
  };
}
