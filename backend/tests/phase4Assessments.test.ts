import fs from 'fs/promises';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/index.js';
import { processPendingOutboxJobs } from '../src/jobs/queueManager.js';
import { prisma } from '../src/utils/prisma.js';
import { createEphemeralSchoolFixture, EphemeralSchoolFixture } from './fixtures/ephemeralSchool.js';

const app = createApp();

describe('Phase 4: Quizzes, Assignments, Coding Labs, Certificates & Tenant/Grade Isolation', () => {
  let fixture: EphemeralSchoolFixture;
  let adminCookie: string;
  let teacherCookie: string;
  let student5Cookie: string;
  let peerStudent5Cookie: string;
  let student6Cookie: string;
  let otherAdminCookie: string;

  let qmsTenantId: string;
  let grade5Id: string;
  let student5UserId: string;
  let peerStudent5Email: string;
  let otherTenantId: string;
  let otherUserEmail: string;

  let testCourseId: string;
  let testLessonId: string;
  let primaryQuizId: string;
  let raceQuizId: string;
  let assignmentId: string;
  let codingExerciseId: string;
  let issuedCertificateId: string;
  let issuedVerificationCode: string;

  beforeAll(async () => {
    fixture = await createEphemeralSchoolFixture(app);
    adminCookie = fixture.adminCookie;
    teacherCookie = fixture.teacherCookie;
    student5Cookie = fixture.student5Cookie;
    student5UserId = fixture.student5UserId;
    student6Cookie = fixture.student6Cookie;
    qmsTenantId = fixture.tenantId;
    grade5Id = fixture.grade5Id;

    // Create a second Class 5 student in Queen Mary School for peer-attachment isolation checks
    peerStudent5Email = `peer.class5.${Date.now()}@queenmary.edu`;
    const peerCreateRes = await request(app)
      .post(`/api/v1/tenants/${qmsTenantId}/members`)
      .set('Cookie', adminCookie)
      .send({
        email: peerStudent5Email,
        password: 'PeerPassword123!',
        firstName: 'Peer',
        lastName: 'Class5',
        role: 'STUDENT',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(peerCreateRes.status).toBe(201);

    const peerLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: peerStudent5Email, password: 'PeerPassword123!' });
    expect(peerLoginRes.status).toBe(200);
    peerStudent5Cookie = peerLoginRes.headers['set-cookie'][0];

    // Create an isolated second school with its own admin
    const platformAdminCookie = fixture.platformAdminCookie;

    const createTenantRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({ name: 'Isolated Test Academy', slug: `isolated-p4-${Date.now()}` });
    expect(createTenantRes.status).toBe(201);
    otherTenantId = createTenantRes.body.data.tenant.id;

    otherUserEmail = `other.p4.${Date.now()}@example.com`;
    const addOtherAdmin = await request(app)
      .post(`/api/v1/tenants/${otherTenantId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: otherUserEmail,
        password: 'OtherPassword123!',
        firstName: 'Other',
        lastName: 'Admin',
        role: 'TENANT_ADMIN',
        mustChangePassword: false,
      });
    expect(addOtherAdmin.status).toBe(201);

    const otherLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: otherUserEmail, password: 'OtherPassword123!' });
    expect(otherLogin.status).toBe(200);
    otherAdminCookie = otherLogin.headers['set-cookie'][0];

    // Teacher creates a dedicated Class 5 course + section + lesson for Phase 4 tests
    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Cookie', teacherCookie)
      .send({
        title: `Phase 4 Test Course ${Date.now()}`,
        slug: `phase4-test-course-${Date.now()}`,
        summary: 'Isolated test course for Phase 4 verification',
        gradeId: grade5Id,
      });
    expect(courseRes.status).toBe(201);
    testCourseId = courseRes.body.data.id;

    const pubRes = await request(app)
      .patch(`/api/v1/courses/${testCourseId}`)
      .set('Cookie', teacherCookie)
      .send({ status: 'PUBLISHED' });
    expect(pubRes.status).toBe(200);

    const secRes = await request(app)
      .post(`/api/v1/courses/${testCourseId}/sections`)
      .set('Cookie', teacherCookie)
      .send({ title: 'Module 1', orderIndex: 1 });
    expect(secRes.status).toBe(201);
    const sectionId = secRes.body.data.id;

    const lessonRes = await request(app)
      .post(`/api/v1/courses/sections/${sectionId}/lessons`)
      .set('Cookie', teacherCookie)
      .send({
        title: 'Lesson 1: Safe Computing',
        slug: `safe-computing-${Date.now()}`,
        type: 'TEXT',
        textContent: 'Always lock your computer and protect passwords.',
        orderIndex: 1,
      });
    expect(lessonRes.status).toBe(201);
    testLessonId = lessonRes.body.data.id;

    // Enroll Class 5 student via teacher assignment
    const enrollRes = await request(app)
      .post(`/api/v1/courses/${testCourseId}/enroll`)
      .set('Cookie', teacherCookie)
      .send({ userId: student5UserId });
    expect(enrollRes.status).toBe(201);
  });

  afterAll(async () => {
    if (assignmentId && qmsTenantId) {
      const storageRoot = path.isAbsolute(config.PRIVATE_STORAGE_DIR)
        ? path.resolve(config.PRIVATE_STORAGE_DIR)
        : path.resolve(process.cwd(), config.PRIVATE_STORAGE_DIR);
      await fs
        .rm(path.join(storageRoot, qmsTenantId, assignmentId), { recursive: true, force: true })
        .catch(() => null);
    }
    if (testCourseId) {
      await prisma.course.delete({ where: { id: testCourseId } }).catch(() => null);
    }
    if (otherTenantId) {
      await prisma.tenant.delete({ where: { id: otherTenantId } }).catch(() => null);
    }
    if (fixture) {
      await fixture.cleanup();
    }
    const emailsToDelete = [peerStudent5Email, otherUserEmail].filter(Boolean);
    if (emailsToDelete.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: emailsToDelete } } }).catch(() => null);
    }
  });

  describe('Quizzes: Authoring, Server-Side Grading, Timers & Attempt Limits', () => {
    let q1Id: string;
    let q2Id: string;
    let q3Id: string;

    it('teacher creates & publishes a Class 5 quiz and hides correctAnswer from students', async () => {
      const createRes = await request(app)
        .post('/api/v1/quizzes')
        .set('Cookie', teacherCookie)
        .send({
          courseId: testCourseId,
          title: 'Phase 4 Automated Grading Quiz',
          status: 'PUBLISHED',
          timeLimitMinutes: 10,
          maxAttempts: 2,
          passingScorePercent: 60,
          releaseResultsImmediately: true,
          questions: [
            {
              type: 'MULTIPLE_CHOICE',
              prompt: 'Which device is an output device?',
              points: 2,
              orderIndex: 1,
              options: [
                { id: 'a', text: 'Keyboard' },
                { id: 'b', text: 'Printer' },
              ],
              correctAnswer: 'b',
            },
            {
              type: 'TRUE_FALSE',
              prompt: 'You should share passwords with classmates.',
              points: 1,
              orderIndex: 2,
              options: [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ],
              correctAnswer: 'false',
            },
            {
              type: 'SHORT_ANSWER',
              prompt: 'What do we call fixing errors in code?',
              points: 2,
              orderIndex: 3,
              correctAnswer: 'debugging',
            },
          ],
        });

      expect(createRes.status).toBe(201);
      primaryQuizId = createRes.body.data.id;
      expect(createRes.body.data.questions).toHaveLength(3);
      q1Id = createRes.body.data.questions[0].id;
      q2Id = createRes.body.data.questions[1].id;
      q3Id = createRes.body.data.questions[2].id;

      // Student fetches quiz and must NOT receive correctAnswer
      const studentFetch = await request(app)
        .get(`/api/v1/quizzes/${primaryQuizId}`)
        .set('Cookie', student5Cookie);

      expect(studentFetch.status).toBe(200);
      for (const q of studentFetch.body.data.questions) {
        expect(q.correctAnswer).toBeUndefined();
        expect(q.explanation).toBeUndefined();
      }
    });

    it('grades strictly on the server (ignoring spoofed client score/passed) and enforces maxAttempts', async () => {
      // Attempt 1: wrong answers + spoofed client score
      const start1 = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(start1.status).toBe(201);
      const attempt1Id = start1.body.data.attempt.id;

      // Calling start again while IN_PROGRESS resumes rather than burning attempt 2
      const resumeRes = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.data.resumed).toBe(true);
      expect(resumeRes.body.data.attempt.id).toBe(attempt1Id);

      const submit1 = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts/${attempt1Id}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          scoreEarned: 999,
          scorePercent: 100,
          passed: true,
          answers: [
            { questionId: q1Id, response: 'a' },
            { questionId: q2Id, response: 'true' },
            { questionId: q3Id, response: 'guessing' },
          ],
        });

      expect(submit1.status).toBe(200);
      expect(submit1.body.data.attempt.scoreEarned).toBe(0);
      expect(submit1.body.data.attempt.scorePercent).toBe(0);
      expect(submit1.body.data.attempt.passed).toBe(false);

      // Attempt 2: correct answers (case-insensitive & trimmed short answer)
      const start2 = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(start2.status).toBe(201);
      const attempt2Id = start2.body.data.attempt.id;

      const submit2 = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts/${attempt2Id}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          answers: [
            { questionId: q1Id, response: 'b' },
            { questionId: q2Id, response: 'false' },
            { questionId: q3Id, response: '  DeBuGgInG  ' },
          ],
        });

      expect(submit2.status).toBe(200);
      expect(submit2.body.data.attempt.scoreEarned).toBe(5);
      expect(submit2.body.data.attempt.maxScore).toBe(5);
      expect(submit2.body.data.attempt.scorePercent).toBe(100);
      expect(submit2.body.data.attempt.passed).toBe(true);

      // Attempt 3: must be blocked by maxAttempts (2)
      const start3 = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(start3.status).toBe(400);
      expect(start3.body.error.message).toContain('Maximum number of quiz attempts reached');
    });

    it('rejects submissions after the server-enforced timer expires', async () => {
      const timedQuizRes = await request(app)
        .post('/api/v1/quizzes')
        .set('Cookie', teacherCookie)
        .send({
          courseId: testCourseId,
          title: 'Timed Expiry Quiz',
          status: 'PUBLISHED',
          timeLimitMinutes: 5,
          maxAttempts: 1,
          questions: [
            {
              type: 'TRUE_FALSE',
              prompt: 'Computers follow instructions.',
              points: 1,
              orderIndex: 1,
              correctAnswer: 'true',
            },
          ],
        });
      expect(timedQuizRes.status).toBe(201);
      const timedQuizId = timedQuizRes.body.data.id;
      const timedQId = timedQuizRes.body.data.questions[0].id;

      const startRes = await request(app)
        .post(`/api/v1/quizzes/${timedQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(startRes.status).toBe(201);
      const timedAttemptId = startRes.body.data.attempt.id;

      // Simulate time limit elapsing in PostgreSQL
      await prisma.quizAttempt.update({
        where: { id: timedAttemptId },
        data: { expiresAt: new Date(Date.now() - 10_000) },
      });

      const expiredSubmit = await request(app)
        .post(`/api/v1/quizzes/${timedQuizId}/attempts/${timedAttemptId}/submit`)
        .set('Cookie', student5Cookie)
        .send({ answers: [{ questionId: timedQId, response: 'true' }] });

      expect(expiredSubmit.status).toBe(400);
      expect(expiredSubmit.body.error.message).toContain('Time limit expired');

      const stored = await prisma.quizAttempt.findUniqueOrThrow({
        where: { id: timedAttemptId },
      });
      expect(stored.status).toBe('EXPIRED');

      // Clean up extra quiz so certificate eligibility evaluates only primaryQuizId
      await prisma.quiz.delete({ where: { id: timedQuizId } });
    });

    it('prevents concurrent duplicate quiz submission race conditions and supports idempotencyKey', async () => {
      const raceQuizRes = await request(app)
        .post('/api/v1/quizzes')
        .set('Cookie', teacherCookie)
        .send({
          courseId: testCourseId,
          title: 'Concurrency Race Quiz',
          status: 'PUBLISHED',
          maxAttempts: 2,
          passingScorePercent: 50,
          questions: [
            {
              type: 'TRUE_FALSE',
              prompt: 'Locks prevent race conditions.',
              points: 1,
              orderIndex: 1,
              correctAnswer: 'true',
            },
          ],
        });
      expect(raceQuizRes.status).toBe(201);
      raceQuizId = raceQuizRes.body.data.id;
      const raceQId = raceQuizRes.body.data.questions[0].id;

      const attempt1Res = await request(app)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(attempt1Res.status).toBe(201);
      const attempt1Id = attempt1Res.body.data.attempt.id;

      // Fire two concurrent submissions without matching idempotencyKey
      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/v1/quizzes/${raceQuizId}/attempts/${attempt1Id}/submit`)
          .set('Cookie', student5Cookie)
          .send({ answers: [{ questionId: raceQId, response: 'true' }] }),
        request(app)
          .post(`/api/v1/quizzes/${raceQuizId}/attempts/${attempt1Id}/submit`)
          .set('Cookie', student5Cookie)
          .send({ answers: [{ questionId: raceQId, response: 'true' }] }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      // Start attempt 2 and verify idempotent replay with identical idempotencyKey
      const attempt2Res = await request(app)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts`)
        .set('Cookie', student5Cookie);
      expect(attempt2Res.status).toBe(201);
      const attempt2Id = attempt2Res.body.data.attempt.id;

      const idemSubmit1 = await request(app)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts/${attempt2Id}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          idempotencyKey: 'quiz-idem-2',
          answers: [{ questionId: raceQId, response: 'true' }],
        });
      expect(idemSubmit1.status).toBe(200);
      expect(idemSubmit1.body.data.idempotentReplay).toBe(false);

      const idemSubmit2 = await request(app)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts/${attempt2Id}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          idempotencyKey: 'quiz-idem-2',
          answers: [{ questionId: raceQId, response: 'true' }],
        });
      expect(idemSubmit2.status).toBe(200);
      expect(idemSubmit2.body.data.idempotentReplay).toBe(true);
    });
  });

  describe('Practical Assignments & Private Attachment Isolation', () => {
    let submissionId: string;

    it('rejects disallowed executable extensions and path traversal filenames', async () => {
      const assignRes = await request(app)
        .post('/api/v1/assignments')
        .set('Cookie', teacherCookie)
        .send({
          courseId: testCourseId,
          title: 'Practical Document Lab',
          description: 'Submit safety rules document.',
          practicalType: 'DOCUMENT',
          maxScore: 100,
          passingScore: 50,
          status: 'PUBLISHED',
        });
      expect(assignRes.status).toBe(201);
      assignmentId = assignRes.body.data.id;

      const exeReject = await request(app)
        .post(`/api/v1/assignments/${assignmentId}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          textResponse: 'Attached file',
          attachment: {
            fileName: 'malware.exe',
            mimeType: 'application/octet-stream',
            contentBase64: Buffer.from('MZfake').toString('base64'),
          },
        });
      expect(exeReject.status).toBe(400);

      const traversalReject = await request(app)
        .post(`/api/v1/assignments/${assignmentId}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          textResponse: 'Attached file',
          attachment: {
            fileName: '../../etc/passwd.txt',
            mimeType: 'text/plain',
            contentBase64: Buffer.from('hello').toString('base64'),
          },
        });
      expect(traversalReject.status).toBe(400);
    });

    it('stores private attachments outside public directories and restricts downloads strictly', async () => {
      const fileContent = 'Stay Safe Around Computers: 1. Keep food away from keyboards.';
      const submitRes = await request(app)
        .post(`/api/v1/assignments/${assignmentId}/submit`)
        .set('Cookie', student5Cookie)
        .send({
          textResponse: 'Completed safety notice lab.',
          attachment: {
            fileName: 'Safety_Notice.txt',
            mimeType: 'text/plain',
            contentBase64: Buffer.from(fileContent).toString('base64'),
          },
        });

      expect(submitRes.status).toBe(201);
      submissionId = submitRes.body.data.submission.id;
      expect(submitRes.body.data.submission.hasAttachment).toBe(true);
      expect(submitRes.body.data.submission.attachmentStorageKey).toBeUndefined();

      // Owner student can download
      const studentDownload = await request(app)
        .get(`/api/v1/assignments/submissions/${submissionId}/attachment`)
        .set('Cookie', student5Cookie);
      expect(studentDownload.status).toBe(200);
      expect(studentDownload.text).toBe(fileContent);
      expect(studentDownload.headers['x-content-type-options']).toBe('nosniff');

      // Teacher in same tenant can download
      const teacherDownload = await request(app)
        .get(`/api/v1/assignments/submissions/${submissionId}/attachment`)
        .set('Cookie', teacherCookie);
      expect(teacherDownload.status).toBe(200);

      // Another Class 5 student in the SAME school MUST receive 403 Forbidden
      const peerDownload = await request(app)
        .get(`/api/v1/assignments/submissions/${submissionId}/attachment`)
        .set('Cookie', peerStudent5Cookie);
      expect(peerDownload.status).toBe(403);

      // Cross-tenant admin MUST receive 403 Forbidden
      const crossTenantDownload = await request(app)
        .get(`/api/v1/assignments/submissions/${submissionId}/attachment`)
        .set('Cookie', otherAdminCookie);
      expect(crossTenantDownload.status).toBe(403);
    });

    it('allows teacher to grade and give feedback on the assignment submission', async () => {
      const gradeRes = await request(app)
        .patch(`/api/v1/assignments/${assignmentId}/submissions/${submissionId}/grade`)
        .set('Cookie', teacherCookie)
        .send({
          score: 88,
          feedback: 'Well formatted safety document.',
          status: 'GRADED',
        });

      expect(gradeRes.status).toBe(200);
      expect(gradeRes.body.data.status).toBe('GRADED');
      expect(gradeRes.body.data.score).toBe(88);
      expect(gradeRes.body.data.feedback).toBe('Well formatted safety document.');
    });
  });

  describe('Coding Labs: Safely Disabled Execution by Default', () => {
    it('reports execution disabled, rejects /run with 503, and records submission safely', async () => {
      const createRes = await request(app)
        .post('/api/v1/coding-labs')
        .set('Cookie', teacherCookie)
        .send({
          courseId: testCourseId,
          title: 'Python Greeting Lab',
          description: 'Print a greeting.',
          language: 'python',
          starterCode: 'print("Hello")',
          testCases: [{ id: 'tc1', input: '', expectedOutput: 'Hello', isHidden: false, points: 100 }],
          status: 'PUBLISHED',
        });
      expect(createRes.status).toBe(201);
      codingExerciseId = createRes.body.data.id;

      const statusRes = await request(app)
        .get('/api/v1/coding-labs/status')
        .set('Cookie', student5Cookie);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.executionEnabled).toBe(false);
      expect(statusRes.body.data.provider).toBe('disabled');

      const runRes = await request(app)
        .post(`/api/v1/coding-labs/${codingExerciseId}/run`)
        .set('Cookie', student5Cookie)
        .send({ language: 'python', sourceCode: 'print("Hello")' });
      expect(runRes.status).toBe(503);
      expect(runRes.body.error.code).toBe('CODE_EXECUTION_DISABLED');

      const submitRes = await request(app)
        .post(`/api/v1/coding-labs/${codingExerciseId}/submit`)
        .set('Cookie', student5Cookie)
        .send({ language: 'python', sourceCode: 'print("Hello Class 5")' });
      expect(submitRes.status).toBe(201);
      expect(submitRes.body.data.submission.status).toBe('RECORDED_DISABLED');
      expect(submitRes.body.data.submission.stdout).toBeNull();
      expect(submitRes.body.data.submission.score).toBeNull();
      expect(submitRes.body.data.submission.statusReason.toLowerCase()).toContain('disabled');
    });
  });

  describe('Multi-Tenant & Grade Isolation (403 Forbidden)', () => {
    it('blocks Class 6 student from Class 5 quiz, assignment, and coding lab with 403 Forbidden', async () => {
      const quizGet = await request(app)
        .get(`/api/v1/quizzes/${primaryQuizId}`)
        .set('Cookie', student6Cookie);
      expect(quizGet.status).toBe(403);

      const quizAttempt = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', student6Cookie);
      expect(quizAttempt.status).toBe(403);

      const assignGet = await request(app)
        .get(`/api/v1/assignments/${assignmentId}`)
        .set('Cookie', student6Cookie);
      expect(assignGet.status).toBe(403);

      const assignSubmit = await request(app)
        .post(`/api/v1/assignments/${assignmentId}/submit`)
        .set('Cookie', student6Cookie)
        .send({ textResponse: 'Unauthorized grade attempt' });
      expect(assignSubmit.status).toBe(403);

      const codingGet = await request(app)
        .get(`/api/v1/coding-labs/${codingExerciseId}`)
        .set('Cookie', student6Cookie);
      expect(codingGet.status).toBe(403);

      const codingSubmit = await request(app)
        .post(`/api/v1/coding-labs/${codingExerciseId}/submit`)
        .set('Cookie', student6Cookie)
        .send({ sourceCode: 'print(1)' });
      expect(codingSubmit.status).toBe(403);
    });

    it('blocks cross-tenant user and spoofed tenantId headers/bodies with 403 Forbidden', async () => {
      const quizCross = await request(app)
        .get(`/api/v1/quizzes/${primaryQuizId}`)
        .set('Cookie', otherAdminCookie);
      expect(quizCross.status).toBe(403);

      const assignCross = await request(app)
        .get(`/api/v1/assignments/${assignmentId}`)
        .set('Cookie', otherAdminCookie);
      expect(assignCross.status).toBe(403);

      const codingCross = await request(app)
        .get(`/api/v1/coding-labs/${codingExerciseId}`)
        .set('Cookie', otherAdminCookie);
      expect(codingCross.status).toBe(403);

      // Spoofing X-Tenant-Id header to Queen Mary School while signed into isolated tenant
      const headerSpoof = await request(app)
        .get('/api/v1/quizzes')
        .set('Cookie', otherAdminCookie)
        .set('X-Tenant-Id', qmsTenantId);
      expect(headerSpoof.status).toBe(403);

      // Spoofing body tenantId
      const bodySpoof = await request(app)
        .post(`/api/v1/quizzes/${primaryQuizId}/attempts`)
        .set('Cookie', otherAdminCookie)
        .send({ tenantId: qmsTenantId });
      expect(bodySpoof.status).toBe(403);
    });
  });

  describe('Certificates: Server-Side Completion, Outbox Processing & Public Verification', () => {
    it('blocks certificate issuance before all course requirements are complete', async () => {
      const beforeRes = await request(app)
        .post(`/api/v1/certificates/courses/${testCourseId}/issue`)
        .set('Cookie', student5Cookie);

      expect(beforeRes.status).toBe(400);
      expect(beforeRes.body.error.message).toContain('completion requirements have not been met');
    });

    it('issues certificate idempotently once lessons, quizzes, and assignments are passed, processes outbox, and verifies publicly', async () => {
      // Complete the course lesson
      const lessonProgRes = await request(app)
        .post(`/api/v1/lessons/${testLessonId}/progress`)
        .set('Cookie', student5Cookie)
        .send({
          lastPositionMs: 0,
          percentWatched: 100,
          clientTimestamp: Date.now(),
          status: 'COMPLETED',
        });
      expect(lessonProgRes.status).toBe(200);
      expect(lessonProgRes.body.data.status).toBe('COMPLETED');

      const issueRes = await request(app)
        .post(`/api/v1/certificates/courses/${testCourseId}/issue`)
        .set('Cookie', student5Cookie);

      expect(issueRes.status).toBe(201);
      expect(issueRes.body.data.idempotentReplay).toBe(false);
      issuedCertificateId = issueRes.body.data.certificate.id;
      issuedVerificationCode = issueRes.body.data.certificate.verificationCode;
      expect(issuedVerificationCode).toMatch(/^CERT-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);

      // Drain outbox and confirm CERTIFICATE_ISSUED job processed
      await processPendingOutboxJobs({ tenantId: qmsTenantId, ignoreSchedule: true });
      const outbox = await prisma.outboxJob.findUnique({
        where: {
          tenantId_idempotencyKey: {
            tenantId: qmsTenantId,
            idempotencyKey: `cert-issued-${issuedCertificateId}`,
          },
        },
      });
      expect(outbox).not.toBeNull();
      expect(outbox!.status).toBe('PROCESSED');

      // Idempotent second call returns 200 with same certificate
      const secondIssue = await request(app)
        .post(`/api/v1/certificates/courses/${testCourseId}/issue`)
        .set('Cookie', student5Cookie);
      expect(secondIssue.status).toBe(200);
      expect(secondIssue.body.data.idempotentReplay).toBe(true);
      expect(secondIssue.body.data.certificate.id).toBe(issuedCertificateId);

      // Unauthenticated public verification reveals minimal approved fields only
      const verifyRes = await request(app)
        .get(`/api/v1/certificates/verify/${issuedVerificationCode}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.valid).toBe(true);
      expect(verifyRes.body.data.status).toBe('ISSUED');
      expect(verifyRes.body.data.organizationName).toBe('Queen Mary School');
      expect(verifyRes.body.data.userId).toBeUndefined();
      expect(verifyRes.body.data.tenantId).toBeUndefined();
      expect(verifyRes.body.data.email).toBeUndefined();

      // Cross-tenant admin cannot revoke Queen Mary School certificate
      const crossRevoke = await request(app)
        .patch(`/api/v1/certificates/${issuedCertificateId}/revoke`)
        .set('Cookie', otherAdminCookie)
        .send({ reason: 'Unauthorized attempt' });
      expect(crossRevoke.status).toBe(403);

      // School admin revokes certificate and public verify reflects REVOKED
      const revokeRes = await request(app)
        .patch(`/api/v1/certificates/${issuedCertificateId}/revoke`)
        .set('Cookie', adminCookie)
        .send({ reason: 'Test revocation' });
      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.data.status).toBe('REVOKED');

      const verifyAfterRevoke = await request(app)
        .get(`/api/v1/certificates/verify/${issuedVerificationCode}`);
      expect(verifyAfterRevoke.status).toBe(200);
      expect(verifyAfterRevoke.body.data.valid).toBe(false);
      expect(verifyAfterRevoke.body.data.status).toBe('REVOKED');
    });
  });
});
