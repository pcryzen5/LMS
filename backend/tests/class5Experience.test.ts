import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';
import { createEphemeralSchoolFixture, EphemeralSchoolFixture } from './fixtures/ephemeralSchool.js';

const app = createApp();

describe('Class 5 Interactive Learning Experience, media _content_5 & Tenant/Grade/Division Isolation', () => {
  let fixture: EphemeralSchoolFixture;
  let greenwoodCourseId: string;

  let aarav5ACookie: string;
  let kabir5BCookie: string;
  let rohan8ACookie: string;
  let assignedTeacherCookie: string;
  let unassignedTeacherCookie: string;
  let guardianCookie: string;

  const loginSeedUser = async (email: string, password: string): Promise<string> => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'][0] as string;
  };

  beforeAll(async () => {
    fixture = await createEphemeralSchoolFixture(app);

    const greenwood = await prisma.tenant.findUnique({
      where: { slug: 'greenwood-international' },
      select: { id: true },
    });
    expect(greenwood).not.toBeNull();

    const g5Course = await prisma.course.findUnique({
      where: {
        tenantId_slug: { tenantId: greenwood!.id, slug: 'g5a-computer-it' },
      },
      select: { id: true },
    });
    expect(g5Course).not.toBeNull();
    greenwoodCourseId = g5Course!.id;

    [
      aarav5ACookie,
      kabir5BCookie,
      rohan8ACookie,
      assignedTeacherCookie,
      unassignedTeacherCookie,
      guardianCookie,
    ] = await Promise.all([
      loginSeedUser('aarav.g5@greenwood.edu', 'Student1234!'),
      loginSeedUser('kabir.g5b@greenwood.edu', 'Student1234!'),
      loginSeedUser('rohan.g8@greenwood.edu', 'Student1234!'),
      loginSeedUser('math.coteacher@greenwood.edu', 'Teacher1234!'),
      loginSeedUser('humanities.teacher@greenwood.edu', 'Teacher1234!'),
      loginSeedUser('parent.patel@greenwood.edu', 'Parent1234!'),
    ]);
  });

  afterAll(async () => {
    if (fixture) {
      await fixture.cleanup();
    }
  });

  describe('Seeded Class 5 Hub, Textbook PDF & Video Lecture Streaming (media _content_5)', () => {
    it('loads Class 5 hub with 10 chapters, 2 available videos + 7 coming-soon slots, 9 quizzes, and 3 mock tests', async () => {
      const res = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
        .set('Cookie', aarav5ACookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const hub = res.body.data;

      expect(hub.textbook.available).toBe(true);
      expect(hub.textbook.filename).toBe('Grade_5_Information_Technology_Textbook.pdf');
      expect(hub.textbook.chapters).toHaveLength(10);
      expect(hub.textbook.chapters[0].startPage).toBe(3);

      expect(hub.videoLectures.length).toBeGreaterThanOrEqual(9);
      expect(hub.videoLectures[0].available).toBe(true);
      expect(hub.videoLectures[0].status).toBe('AVAILABLE');
      expect(hub.videoLectures[1].available).toBe(true);
      expect(hub.videoLectures[1].status).toBe('AVAILABLE');
      expect(hub.videoLectures[2].available).toBe(false);
      expect(hub.videoLectures[2].status).toBe('COMING_SOON');
      expect(hub.videoLectures[2].fallbackMessage).toContain('coming soon');

      expect(hub.chapterQuizzes).toHaveLength(9);
      expect(hub.mockTests).toHaveLength(3);
    });

    it('streams the textbook PDF from media _content_5 with valid PDF header', async () => {
      const res = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/textbook`)
        .set('Cookie', aarav5ACookie)
        .buffer(true)
        .parse((resStream, cb) => {
          const chunks: Buffer[] = [];
          resStream.on('data', (chunk: Buffer) => chunks.push(chunk));
          resStream.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      const buf = res.body as Buffer;
      expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    });

    it('streams available video lectures with HTTP Range support and handles missing slots gracefully', async () => {
      const fullRes = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/videos/1`)
        .set('Cookie', aarav5ACookie);
      expect(fullRes.status).toBe(200);
      expect(fullRes.headers['accept-ranges']).toBe('bytes');

      const rangeRes = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/videos/2`)
        .set('Cookie', aarav5ACookie)
        .set('Range', 'bytes=0-1023');
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-1023\/\d+$/);

      const missingSlotRes = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/videos/5`)
        .set('Cookie', aarav5ACookie);
      expect(missingSlotRes.status).toBe(404);
      expect(missingSlotRes.body.error.code).toBe('MEDIA_NOT_AVAILABLE');

      const traversalRes = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/videos/..`)
        .set('Cookie', aarav5ACookie);
      expect(traversalRes.status).toBe(400);
    });

    it('returns Class 5 gamification & linked course on /gamification/me for enrolled student', async () => {
      const res = await request(app)
        .get('/api/v1/class5/gamification/me')
        .set('Cookie', aarav5ACookie);
      expect(res.status).toBe(200);
      expect(res.body.data.class5Course?.id).toBe(greenwoodCourseId);
      expect(res.body.data.gamification.level).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Strict Multi-Tenant, Role, Grade & Class/Division Isolation (403 Forbidden)', () => {
    it('rejects unauthenticated access with 401', async () => {
      const res = await request(app).get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`);
      expect(res.status).toBe(401);
    });

    it('blocks cross-tenant users from Greenwood Class 5 hub, PDF, and video (403 Forbidden)', async () => {
      const [hubRes, pdfRes, vidRes] = await Promise.all([
        request(app)
          .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
          .set('Cookie', fixture.student5Cookie),
        request(app)
          .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/textbook`)
          .set('Cookie', fixture.adminCookie),
        request(app)
          .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/videos/1`)
          .set('Cookie', fixture.student5Cookie),
      ]);

      expect(hubRes.status).toBe(403);
      expect(pdfRes.status).toBe(403);
      expect(vidRes.status).toBe(403);
    });

    it('blocks Class 5B student (different division), Grade 8 student (wrong grade), unassigned teacher, and guardian (403 Forbidden)', async () => {
      const [divBRes, grade8Res, unassignedTeacherRes, guardianHubRes, guardianMeRes] =
        await Promise.all([
          request(app)
            .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
            .set('Cookie', kabir5BCookie),
          request(app)
            .get(`/api/v1/class5/courses/${greenwoodCourseId}/media/textbook`)
            .set('Cookie', rohan8ACookie),
          request(app)
            .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
            .set('Cookie', unassignedTeacherCookie),
          request(app)
            .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
            .set('Cookie', guardianCookie),
          request(app).get('/api/v1/class5/gamification/me').set('Cookie', guardianCookie),
        ]);

      expect(divBRes.status).toBe(403);
      expect(grade8Res.status).toBe(403);
      expect(unassignedTeacherRes.status).toBe(403);
      expect(guardianHubRes.status).toBe(403);
      expect(guardianMeRes.status).toBe(403);
    });

    it('allows assigned teacher to view Class 5 hub & textbook', async () => {
      const res = await request(app)
        .get(`/api/v1/class5/courses/${greenwoodCourseId}/hub`)
        .set('Cookie', assignedTeacherCookie);
      expect(res.status).toBe(200);
    });
  });

  describe('PostgreSQL Reading Progress, Idempotent XP, Badges & Post-Submission Quiz Explanations', () => {
    it('persists PDF reading progress, prevents duplicate XP farming, and unlocks chapter badges', async () => {
      const firstRead = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/reading-progress`)
        .set('Cookie', fixture.student5Cookie)
        .send({ currentPage: 3, totalPages: 34, lastTopicSlug: '1-1-what-is-a-computer' });

      expect(firstRead.status).toBe(200);
      expect(firstRead.body.data.xpEarnedDelta).toBe(5);
      expect(firstRead.body.data.gamification.totalXp).toBe(5);
      expect(firstRead.body.data.gamification.currentStreak).toBe(1);
      expect(firstRead.body.data.readingProgress.visitedPages).toContain(3);

      // Re-visiting the exact same page awards 0 duplicate XP
      const repeatRead = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/reading-progress`)
        .set('Cookie', fixture.student5Cookie)
        .send({ currentPage: 3, totalPages: 34, lastTopicSlug: '1-1-what-is-a-computer' });

      expect(repeatRead.status).toBe(200);
      expect(repeatRead.body.data.xpEarnedDelta).toBe(0);
      expect(repeatRead.body.data.gamification.totalXp).toBe(5);

      // Marking Chapter 1 complete awards chapter XP + CH_1_EXPLORER badge
      const chComplete = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/reading-progress`)
        .set('Cookie', fixture.student5Cookie)
        .send({
          currentPage: 5,
          totalPages: 34,
          lastTopicSlug: '1-8-ch1-review',
          markChapterCompleted: 1,
        });

      expect(chComplete.status).toBe(200);
      expect(chComplete.body.data.readingProgress.completedChapters).toContain(1);
      expect(chComplete.body.data.xpEarnedDelta).toBeGreaterThanOrEqual(25);
      const unlockedCodes = chComplete.body.data.newlyUnlockedBadges.map(
        (b: { code: string }) => b.code
      );
      expect(unlockedCodes).toContain('CH_1_EXPLORER');
    });

    it('hides quiz answer key & explanation before submit, then reveals explanation & awards XP after submit', async () => {
      const quizCreate = await request(app)
        .post('/api/v1/quizzes')
        .set('Cookie', fixture.teacherCookie)
        .send({
          courseId: fixture.class5CourseId,
          title: 'Chapter 1 Mini Check',
          status: 'PUBLISHED',
          maxAttempts: 3,
          passingScorePercent: 60,
          releaseResultsImmediately: true,
          questions: [
            {
              type: 'MULTIPLE_CHOICE',
              prompt: 'What does IPO stand for?',
              options: [
                { id: 'a', text: 'Input, Process, Output' },
                { id: 'b', text: 'Internet, Print, Open' },
              ],
              correctAnswer: 'a',
              explanation: 'Computers take Input, Process data, and produce Output.',
              points: 2,
              orderIndex: 1,
            },
          ],
        });

      expect(quizCreate.status).toBe(201);
      const quizId = quizCreate.body.data.id;
      const questionId = quizCreate.body.data.questions[0].id;

      // Student fetch must hide answer key & explanation
      const preFetch = await request(app)
        .get(`/api/v1/quizzes/${quizId}`)
        .set('Cookie', fixture.student5Cookie);
      expect(preFetch.status).toBe(200);
      expect(preFetch.body.data.questions[0].correctAnswer).toBeUndefined();
      expect(preFetch.body.data.questions[0].explanation).toBeUndefined();

      const startRes = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts`)
        .set('Cookie', fixture.student5Cookie);
      expect(startRes.status).toBe(201);
      const attemptId = startRes.body.data.attempt.id;

      const submitRes = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/submit`)
        .set('Cookie', fixture.student5Cookie)
        .send({
          answers: [{ questionId, response: 'a' }],
          idempotencyKey: `c5-test-${attemptId}`,
        });

      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.attempt.passed).toBe(true);
      expect(submitRes.body.data.attempt.scorePercent).toBe(100);
      expect(submitRes.body.data.attempt.answers[0].explanation).toBe(
        'Computers take Input, Process data, and produce Output.'
      );
      expect(submitRes.body.data.attempt.answers[0].correctAnswer).toBe('a');
      expect(submitRes.body.data.gamificationUpdate.xpEarnedDelta).toBeGreaterThanOrEqual(60);
    });
  });

  describe('Staff Class 5 Curriculum & Quiz Provisioning Endpoint', () => {
    it('enforces staff-only & tenant-scoped access (403 for student & cross-tenant) and provisions idempotently', async () => {
      const studentDenied = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/provision-curriculum`)
        .set('Cookie', fixture.student5Cookie);
      expect(studentDenied.status).toBe(403);

      const crossTenantDenied = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/provision-curriculum`)
        .set('Cookie', assignedTeacherCookie);
      expect(crossTenantDenied.status).toBe(403);

      const firstRun = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/provision-curriculum`)
        .set('Cookie', fixture.teacherCookie);
      expect(firstRun.status).toBe(200);
      expect(firstRun.body.data.chapterQuizzesCount).toBe(9);
      expect(firstRun.body.data.mockTestsCount).toBe(3);

      const hubAfterFirst = await request(app)
        .get(`/api/v1/class5/courses/${fixture.class5CourseId}/hub`)
        .set('Cookie', fixture.student5Cookie);
      expect(hubAfterFirst.status).toBe(200);
      const firstQuizCount = hubAfterFirst.body.data.chapterQuizzes.length;
      expect(firstQuizCount).toBeGreaterThanOrEqual(9);
      expect(hubAfterFirst.body.data.mockTests).toHaveLength(3);

      // Idempotent second run creates no duplicates
      const secondRun = await request(app)
        .post(`/api/v1/class5/courses/${fixture.class5CourseId}/provision-curriculum`)
        .set('Cookie', fixture.teacherCookie);
      expect(secondRun.status).toBe(200);

      const hubAfterSecond = await request(app)
        .get(`/api/v1/class5/courses/${fixture.class5CourseId}/hub`)
        .set('Cookie', fixture.student5Cookie);
      expect(hubAfterSecond.status).toBe(200);
      expect(hubAfterSecond.body.data.chapterQuizzes).toHaveLength(firstQuizCount);
      expect(hubAfterSecond.body.data.mockTests).toHaveLength(3);
    });
  });

  describe('Duolingo-Style Instant Per-Question Check Endpoint (/check-answer)', () => {
    it('grades per-question server-side, locks first checked answer, and blocks other users (403)', async () => {
      const quizCreate = await request(app)
        .post('/api/v1/quizzes')
        .set('Cookie', fixture.teacherCookie)
        .send({
          courseId: fixture.class5CourseId,
          title: 'Duolingo Instant Check Test Quiz',
          status: 'PUBLISHED',
          maxAttempts: 2,
          passingScorePercent: 50,
          releaseResultsImmediately: true,
          questions: [
            {
              type: 'MULTIPLE_CHOICE',
              prompt: 'Which key starts a new paragraph?',
              options: [
                { id: 'a', text: 'Enter' },
                { id: 'b', text: 'Escape' },
              ],
              correctAnswer: 'a',
              explanation: 'Press Enter to start a new paragraph.',
              points: 2,
              orderIndex: 1,
            },
            {
              type: 'TRUE_FALSE',
              prompt: 'Spreadsheets organize data in rows and columns.',
              options: [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ],
              correctAnswer: 'true',
              explanation: 'Rows and columns form cells in a spreadsheet.',
              points: 2,
              orderIndex: 2,
            },
          ],
        });

      expect(quizCreate.status).toBe(201);
      const quizId = quizCreate.body.data.id;
      const q1Id = quizCreate.body.data.questions[0].id;
      const q2Id = quizCreate.body.data.questions[1].id;

      const startRes = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts`)
        .set('Cookie', fixture.student5Cookie);
      expect(startRes.status).toBe(201);
      const attemptId = startRes.body.data.attempt.id;

      // Cross-student / wrong-grade / cross-tenant caller gets 403
      const forbiddenCheck = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/check-answer`)
        .set('Cookie', fixture.student6Cookie)
        .send({ questionId: q1Id, response: 'a' });
      expect(forbiddenCheck.status).toBe(403);

      // Q1 checked with wrong answer 'b' -> returns false + explanation, locks 0 pts
      const checkQ1Wrong = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/check-answer`)
        .set('Cookie', fixture.student5Cookie)
        .send({ questionId: q1Id, response: 'b' });
      expect(checkQ1Wrong.status).toBe(200);
      expect(checkQ1Wrong.body.data.isCorrect).toBe(false);
      expect(checkQ1Wrong.body.data.correctAnswer).toBe('a');
      expect(checkQ1Wrong.body.data.explanation).toBe('Press Enter to start a new paragraph.');
      expect(checkQ1Wrong.body.data.alreadyChecked).toBe(false);

      // Attempting to re-check Q1 with 'a' remains locked to 'b' (0 pts)
      const recheckQ1 = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/check-answer`)
        .set('Cookie', fixture.student5Cookie)
        .send({ questionId: q1Id, response: 'a' });
      expect(recheckQ1.status).toBe(200);
      expect(recheckQ1.body.data.alreadyChecked).toBe(true);
      expect(recheckQ1.body.data.isCorrect).toBe(false);
      expect(recheckQ1.body.data.response).toBe('b');

      // Q2 checked with right answer 'true'
      const checkQ2Right = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/check-answer`)
        .set('Cookie', fixture.student5Cookie)
        .send({ questionId: q2Id, response: 'true' });
      expect(checkQ2Right.status).toBe(200);
      expect(checkQ2Right.body.data.isCorrect).toBe(true);

      // Final submit respects locked Q1 (0 pts) + Q2 (2 pts) = 50%, cannot spoof Q1='a'
      const submitRes = await request(app)
        .post(`/api/v1/quizzes/${quizId}/attempts/${attemptId}/submit`)
        .set('Cookie', fixture.student5Cookie)
        .send({
          answers: [
            { questionId: q1Id, response: 'a' },
            { questionId: q2Id, response: 'true' },
          ],
        });
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.attempt.scoreEarned).toBe(2);
      expect(submitRes.body.data.attempt.maxScore).toBe(4);
      expect(submitRes.body.data.attempt.scorePercent).toBe(50);
      expect(submitRes.body.data.attempt.passed).toBe(true);
    });
  });
});
