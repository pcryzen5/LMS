import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/index.js';
import {
  AiTutorGenerationInput,
  AiTutorProvider,
  setAiTutorProvider,
  UnconfiguredAiTutorProvider,
} from '../src/integrations/ai/aiTutorProvider.js';
import { processPendingOutboxJobs } from '../src/jobs/queueManager.js';
import { prisma } from '../src/utils/prisma.js';
import { createEphemeralSchoolFixture, EphemeralSchoolFixture } from './fixtures/ephemeralSchool.js';

const app = createApp();

describe('Phase 5: Portals, Guardian Privacy, Analytics, Notifications & AI Tutor', () => {
  let fixture: EphemeralSchoolFixture;
  let platformAdminCookie: string;
  let qmsAdminCookie: string;
  let qmsTeacherCookie: string;
  let qmsTeacherUserId: string;
  let student5Cookie: string;
  let student5UserId: string;
  let student6UserId: string;
  let student6Cookie: string;
  let seededGuardianCookie: string;

  let tempStudentCookie: string;
  let tempStudentUserId: string;
  let tempStudentEmail: string;

  let tempGuardianCookie: string;
  let tempGuardianUserId: string;
  let tempGuardianEmail: string;

  let otherTenantId: string;
  let otherAdminCookie: string;
  let otherAdminEmail: string;

  let qmsTenantId: string;
  let grade5Id: string;
  let class6CourseId: string;
  let class6LessonId: string;

  let formulaCourseId: string;
  let testCourseId: string;
  let testLessonId: string;
  let errorVideoAssetId: string;
  let testAssignmentId: string;
  let testSubmissionId: string;
  let unreleasedQuizId: string;
  let unreleasedAttemptId: string;
  let releasedQuizId: string;
  let guardianLinkId: string;
  let createdNotificationIds: string[] = [];

  beforeAll(async () => {
    setAiTutorProvider(new UnconfiguredAiTutorProvider());
    fixture = await createEphemeralSchoolFixture(app);

    platformAdminCookie = fixture.platformAdminCookie;
    qmsAdminCookie = fixture.adminCookie;
    qmsTeacherCookie = fixture.teacherCookie;
    qmsTeacherUserId = fixture.teacherUserId;
    student5Cookie = fixture.student5Cookie;
    student5UserId = fixture.student5UserId;
    student6Cookie = fixture.student6Cookie;
    student6UserId = fixture.student6UserId;
    seededGuardianCookie = fixture.guardianCookie;
    qmsTenantId = fixture.tenantId;
    grade5Id = fixture.grade5Id;
    class6CourseId = fixture.class6CourseId;
    class6LessonId = fixture.class6LessonId;

    // Ensure QMS settings have Phase 5 toggles active cleanly
    await prisma.tenantSettings.upsert({
      where: { tenantId: qmsTenantId },
      update: { enableGuardianPortal: true, enableAiTutor: true },
      create: {
        tenantId: qmsTenantId,
        enableGuardianPortal: true,
        enableAiTutor: true,
      },
    });

    // Create isolated Class 5 student & second Guardian in Queen Mary School
    const ts = Date.now();
    tempStudentEmail = `p5.student5.${ts}@queenmary.edu`;
    const createStudentRes = await request(app)
      .post(`/api/v1/tenants/${qmsTenantId}/members`)
      .set('Cookie', qmsAdminCookie)
      .send({
        email: tempStudentEmail,
        password: 'StudentTemp123!',
        firstName: '=TempFormula',
        lastName: 'Student5',
        role: 'STUDENT',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(createStudentRes.status).toBe(201);
    tempStudentUserId = createStudentRes.body.data.user.id;

    const tempStudentLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: tempStudentEmail, password: 'StudentTemp123!' });
    expect(tempStudentLogin.status).toBe(200);
    tempStudentCookie = tempStudentLogin.headers['set-cookie'][0];

    tempGuardianEmail = `p5.guardian.${ts}@queenmary.edu`;
    const createGuardianRes = await request(app)
      .post(`/api/v1/tenants/${qmsTenantId}/members`)
      .set('Cookie', qmsAdminCookie)
      .send({
        email: tempGuardianEmail,
        password: 'GuardianTemp123!',
        firstName: 'Second',
        lastName: 'Guardian',
        role: 'PARENT_GUARDIAN',
        mustChangePassword: false,
      });
    expect(createGuardianRes.status).toBe(201);
    tempGuardianUserId = createGuardianRes.body.data.user.id;

    const tempGuardianLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: tempGuardianEmail, password: 'GuardianTemp123!' });
    expect(tempGuardianLogin.status).toBe(200);
    tempGuardianCookie = tempGuardianLogin.headers['set-cookie'][0];

    // Create isolated second tenant & admin for cross-tenant tests
    const otherTenantRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({ name: `Isolated P5 School ${ts}`, slug: `isolated-p5-${ts}` });
    expect(otherTenantRes.status).toBe(201);
    otherTenantId = otherTenantRes.body.data.tenant.id;

    otherAdminEmail = `p5.other.${ts}@example.com`;
    const otherMemberRes = await request(app)
      .post(`/api/v1/tenants/${otherTenantId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: otherAdminEmail,
        password: 'OtherAdmin123!',
        firstName: 'Other',
        lastName: 'Admin',
        role: 'TENANT_ADMIN',
        mustChangePassword: false,
      });
    expect(otherMemberRes.status).toBe(201);

    const otherAdminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: otherAdminEmail, password: 'OtherAdmin123!' });
    expect(otherAdminLogin.status).toBe(200);
    otherAdminCookie = otherAdminLogin.headers['set-cookie'][0];

    // Teacher creates a primary Class 5 test course + section + lesson + error video fixture
    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Cookie', qmsTeacherCookie)
      .send({
        title: `Phase 5 Scratch Mastery ${ts}`,
        slug: `p5-scratch-${ts}`,
        summary: 'Phase 5 verification course for Class 5 learners',
        gradeId: grade5Id,
      });
    expect(courseRes.status).toBe(201);
    testCourseId = courseRes.body.data.id;

    await request(app)
      .patch(`/api/v1/courses/${testCourseId}`)
      .set('Cookie', qmsTeacherCookie)
      .send({ status: 'PUBLISHED' })
      .expect(200);

    const secRes = await request(app)
      .post(`/api/v1/courses/${testCourseId}/sections`)
      .set('Cookie', qmsTeacherCookie)
      .send({ title: 'Week 1: Events', orderIndex: 1 });
    expect(secRes.status).toBe(201);

    const lessonRes = await request(app)
      .post(`/api/v1/courses/sections/${secRes.body.data.id}/lessons`)
      .set('Cookie', qmsTeacherCookie)
      .send({
        title: 'Lesson 1: Green Flag Events',
        slug: `p5-green-flag-${ts}`,
        type: 'TEXT',
        textContent: 'When green flag is clicked, a Scratch sprite runs its attached blocks.',
        orderIndex: 1,
      });
    expect(lessonRes.status).toBe(201);
    testLessonId = lessonRes.body.data.id;

    // Course with CSV-formula-injection payload in title (for CSV export neutralization verification)
    const formulaRes = await request(app)
      .post('/api/v1/courses')
      .set('Cookie', qmsAdminCookie)
      .send({
        title: `=cmd|' /C calc'!A0-${ts}`,
        slug: `p5-formula-csv-${ts}`,
        gradeId: grade5Id,
      });
    expect(formulaRes.status).toBe(201);
    formulaCourseId = formulaRes.body.data.id;

    // VideoAsset with ERROR status for Teacher Portal verification
    const errVideo = await prisma.videoAsset.create({
      data: {
        tenantId: qmsTenantId,
        courseId: testCourseId,
        uploadedById: qmsTeacherUserId,
        cloudflareUid: `cf-err-${ts}`,
        title: 'Corrupted Sample Upload',
        status: 'ERROR',
        isReadyToStream: false,
        errorMessage: 'Codec unsupported during test fixture upload',
      },
    });
    errorVideoAssetId = errVideo.id;

    // Enroll tempStudent into testCourseId
    await request(app)
      .post(`/api/v1/courses/${testCourseId}/enroll`)
      .set('Cookie', qmsTeacherCookie)
      .send({ userId: tempStudentUserId })
      .expect(201);

    // Temp student completes testLessonId
    await request(app)
      .post(`/api/v1/tenants/${qmsTenantId}/lessons/${testLessonId}/progress`)
      .set('Cookie', tempStudentCookie)
      .send({
        lastPositionMs: 0,
        percentWatched: 100,
        clientTimestamp: Date.now(),
        status: 'COMPLETED',
      })
      .expect(200);

    // Create published assignment with future due date + tempStudent submission
    const assignRes = await request(app)
      .post('/api/v1/assignments')
      .set('Cookie', qmsTeacherCookie)
      .send({
        courseId: testCourseId,
        title: `Phase 5 Practical Poster ${ts}`,
        description: 'Build a safety notice poster',
        practicalType: 'DOCUMENT',
        maxScore: 50,
        passingScore: 30,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'PUBLISHED',
      });
    expect(assignRes.status).toBe(201);
    testAssignmentId = assignRes.body.data.id;

    const subRes = await request(app)
      .post(`/api/v1/assignments/${testAssignmentId}/submit`)
      .set('Cookie', tempStudentCookie)
      .send({
        textResponse: 'Submitted poster content with clear rules.',
        submissionNotes: 'Ready for teacher grading queue',
      });
    expect(subRes.status).toBe(201);
    testSubmissionId = subRes.body.data.submission.id;

    // Create an unreleased quiz & completed attempt for guardian withholding checks
    const quizRes = await request(app)
      .post('/api/v1/quizzes')
      .set('Cookie', qmsTeacherCookie)
      .send({
        courseId: testCourseId,
        title: `Phase 5 Hidden Answer Quiz ${ts}`,
        status: 'PUBLISHED',
        maxAttempts: 2,
        passingScorePercent: 50,
        releaseResultsImmediately: false,
        questions: [
          {
            type: 'SHORT_ANSWER',
            prompt: 'Which block starts most Scratch scripts?',
            points: 10,
            orderIndex: 1,
            correctAnswer: 'SECRET_ANSWER_KEY_GREEN_FLAG_UNIQUE',
          },
        ],
      });
    expect(quizRes.status).toBe(201);
    unreleasedQuizId = quizRes.body.data.id;

    const startRes = await request(app)
      .post(`/api/v1/quizzes/${unreleasedQuizId}/attempts`)
      .set('Cookie', tempStudentCookie);
    expect(startRes.status).toBe(201);
    unreleasedAttemptId = startRes.body.data.attempt.id;

    await request(app)
      .post(`/api/v1/quizzes/${unreleasedQuizId}/attempts/${unreleasedAttemptId}/submit`)
      .set('Cookie', tempStudentCookie)
      .send({
        answers: [
          {
            questionId: quizRes.body.data.questions[0].id,
            response: 'SECRET_ANSWER_KEY_GREEN_FLAG_UNIQUE',
          },
        ],
      })
      .expect(200);

    // Create a second quiz with releaseResultsImmediately: true
    const pubQuizRes = await request(app)
      .post('/api/v1/quizzes')
      .set('Cookie', qmsTeacherCookie)
      .send({
        courseId: testCourseId,
        title: `Phase 5 Released Quiz ${ts}`,
        status: 'PUBLISHED',
        maxAttempts: 2,
        passingScorePercent: 50,
        releaseResultsImmediately: true,
        questions: [
          {
            type: 'TRUE_FALSE',
            prompt: 'Motion blocks move sprites.',
            points: 10,
            orderIndex: 1,
            correctAnswer: 'TRUE',
          },
        ],
      });
    expect(pubQuizRes.status).toBe(201);
    releasedQuizId = pubQuizRes.body.data.id;

    const relStartRes = await request(app)
      .post(`/api/v1/quizzes/${releasedQuizId}/attempts`)
      .set('Cookie', tempStudentCookie);
    expect(relStartRes.status).toBe(201);

    await request(app)
      .post(
        `/api/v1/quizzes/${releasedQuizId}/attempts/${relStartRes.body.data.attempt.id}/submit`
      )
      .set('Cookie', tempStudentCookie)
      .send({
        answers: [{ questionId: pubQuizRes.body.data.questions[0].id, response: 'TRUE' }],
      })
      .expect(200);
  });

  afterAll(async () => {
    setAiTutorProvider(new UnconfiguredAiTutorProvider());

    if (qmsTenantId) {
      await prisma.tenantSettings
        .upsert({
          where: { tenantId: qmsTenantId },
          update: { enableGuardianPortal: true, enableAiTutor: true },
          create: {
            tenantId: qmsTenantId,
            enableGuardianPortal: true,
            enableAiTutor: true,
          },
        })
        .catch(() => null);
    }

    if (createdNotificationIds.length > 0) {
      await prisma.notification
        .deleteMany({ where: { id: { in: createdNotificationIds } } })
        .catch(() => null);
    }
    if (errorVideoAssetId) {
      await prisma.videoAsset.delete({ where: { id: errorVideoAssetId } }).catch(() => null);
    }
    if (testCourseId) {
      await prisma.course.delete({ where: { id: testCourseId } }).catch(() => null);
    }
    if (formulaCourseId) {
      await prisma.course.delete({ where: { id: formulaCourseId } }).catch(() => null);
    }
    if (guardianLinkId) {
      await prisma.guardianLink.delete({ where: { id: guardianLinkId } }).catch(() => null);
    }
    if (otherTenantId) {
      await prisma.tenant.delete({ where: { id: otherTenantId } }).catch(() => null);
    }
    const tempEmails = [tempStudentEmail, tempGuardianEmail, otherAdminEmail].filter(Boolean);
    if (tempEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: tempEmails } } }).catch(() => null);
    }
    if (fixture) {
      await fixture.cleanup();
    }
    await prisma.$disconnect();
  });

  describe('1. Strict Tenancy & Client tenantId Spoofing Rejection', () => {
    it('rejects mismatched x-tenant-id headers and client tenantId overrides with 403', async () => {
      const endpoints = [
        { method: 'get' as const, url: '/api/v1/portals/teacher/overview', cookie: qmsTeacherCookie },
        { method: 'get' as const, url: '/api/v1/analytics/overview', cookie: qmsAdminCookie },
        { method: 'get' as const, url: '/api/v1/notifications', cookie: tempStudentCookie },
        { method: 'get' as const, url: '/api/v1/ai-tutor/status', cookie: tempStudentCookie },
        { method: 'get' as const, url: '/api/v1/portals/guardian/students', cookie: seededGuardianCookie },
      ];

      for (const ep of endpoints) {
        const headerMismatch = await request(app)
          [ep.method](ep.url)
          .set('Cookie', ep.cookie)
          .set('X-Tenant-Id', otherTenantId);
        expect(headerMismatch.status).toBe(403);
      }

      const bodySpoof = await request(app)
        .post('/api/v1/ai-tutor/chat')
        .set('Cookie', tempStudentCookie)
        .send({ message: 'Test spoof', tenantId: otherTenantId });
      expect(bodySpoof.status).toBe(403);
    });
  });

  describe('2. Teacher Portal (/api/v1/portals/teacher/overview)', () => {
    it('denies STUDENT and PARENT_GUARDIAN with 403', async () => {
      const sRes = await request(app)
        .get('/api/v1/portals/teacher/overview')
        .set('Cookie', tempStudentCookie);
      expect(sRes.status).toBe(403);

      const gRes = await request(app)
        .get('/api/v1/portals/teacher/overview')
        .set('Cookie', seededGuardianCookie);
      expect(gRes.status).toBe(403);
    });

    it('returns real courses, pending grading queue, student progress, deadlines, and video errors', async () => {
      const res = await request(app)
        .get('/api/v1/portals/teacher/overview?mineOnly=true&limit=20')
        .set('Cookie', qmsTeacherCookie);

      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(Array.isArray(data.courses)).toBe(true);
      expect(data.courses.some((c: { id: string }) => c.id === testCourseId)).toBe(true);
      expect(
        data.gradingQueue.items.some(
          (i: { submissionId: string }) => i.submissionId === testSubmissionId
        )
      ).toBe(true);
      expect(
        data.studentProgress.items.some(
          (p: { userId: string; courseId: string; progressPercent: number }) =>
            p.userId === tempStudentUserId &&
            p.courseId === testCourseId &&
            p.progressPercent === 100
        )
      ).toBe(true);
      expect(
        data.upcomingDeadlines.some((d: { id: string }) => d.id === testAssignmentId)
      ).toBe(true);
      expect(data.videoErrorsCount).toBeGreaterThanOrEqual(1);
      expect(
        data.recentVideos.some((v: { id: string; status: string }) => v.id === errorVideoAssetId && v.status === 'ERROR')
      ).toBe(true);
    });
  });

  describe('3. Tenant Admin Analytics & CSV Formula-Injection Protection', () => {
    it('denies TEACHER, STUDENT, and PARENT_GUARDIAN with 403', async () => {
      for (const cookie of [qmsTeacherCookie, tempStudentCookie, seededGuardianCookie]) {
        const ov = await request(app).get('/api/v1/analytics/overview').set('Cookie', cookie);
        expect(ov.status).toBe(403);
        const csv = await request(app)
          .get('/api/v1/analytics/export.csv?type=courses')
          .set('Cookie', cookie);
        expect(csv.status).toBe(403);
      }
    });

    it('returns tenant-isolated overview, paginated courses/students, and neutralizes CSV formula cells', async () => {
      const ovRes = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Cookie', qmsAdminCookie);
      expect(ovRes.status).toBe(200);
      expect(ovRes.body.data.tenantId).toBe(qmsTenantId);
      expect(ovRes.body.data.membersSummary.active).toBeGreaterThanOrEqual(4);
      expect(ovRes.body.data.assessmentsSummary.publishedQuizzes).toBeGreaterThanOrEqual(2);

      // Foreign tenant admin only sees foreign tenant data
      const otherCoursesRes = await request(app)
        .get('/api/v1/analytics/courses')
        .set('Cookie', otherAdminCookie);
      expect(otherCoursesRes.status).toBe(200);
      expect(otherCoursesRes.body.data.items).toHaveLength(0);

      // Search & grade filtering on students
      const studentSearch = await request(app)
        .get(`/api/v1/analytics/students?gradeId=${grade5Id}&search=${encodeURIComponent(tempStudentEmail)}`)
        .set('Cookie', qmsAdminCookie);
      expect(studentSearch.status).toBe(200);
      expect(studentSearch.body.data.items).toHaveLength(1);
      expect(studentSearch.body.data.items[0].completedLessons).toBeGreaterThanOrEqual(1);

      // CSV export prefixes leading '=', '+', '-', '@' with single quote to block formula injection
      const courseCsv = await request(app)
        .get('/api/v1/analytics/export.csv?type=courses')
        .set('Cookie', qmsAdminCookie);
      expect(courseCsv.status).toBe(200);
      expect(courseCsv.headers['content-type']).toContain('text/csv');
      expect(courseCsv.text).toContain("'=cmd|");

      const studentCsv = await request(app)
        .get('/api/v1/analytics/export.csv?type=students')
        .set('Cookie', qmsAdminCookie);
      expect(studentCsv.status).toBe(200);
      expect(studentCsv.text).toContain("'=TempFormula Student5");
    });
  });

  describe('4. Guardian Portal Privacy, Consent & Strict Boundary Enforcement', () => {
    it('blocks PARENT_GUARDIAN from learner courses, quizzes, assignments, coding labs, and certificates', async () => {
      const blockedGets = [
        `/api/v1/tenants/${qmsTenantId}/courses`,
        `/api/v1/courses/${testCourseId}`,
        `/api/v1/quizzes/${releasedQuizId}`,
        `/api/v1/assignments/${testAssignmentId}`,
        '/api/v1/coding-labs',
        '/api/v1/certificates/my',
        '/api/v1/ai-tutor/status',
      ];
      for (const url of blockedGets) {
        const res = await request(app).get(url).set('Cookie', seededGuardianCookie);
        expect(res.status).toBe(403);
      }
    });

    it('allows seeded verified guardian to view linked student5 and rejects unlinked/cross-tenant students', async () => {
      const listRes = await request(app)
        .get('/api/v1/portals/guardian/students')
        .set('Cookie', seededGuardianCookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.some((s: { studentId: string }) => s.studentId === student5UserId)).toBe(
        true
      );

      // Seeded guardian cannot inspect student6 or tempStudent5 (no link)
      const unlinkedRes = await request(app)
        .get(`/api/v1/portals/guardian/students/${student6UserId}`)
        .set('Cookie', seededGuardianCookie);
      expect(unlinkedRes.status).toBe(403);

      const summaryRes = await request(app)
        .get(`/api/v1/portals/guardian/students/${student5UserId}`)
        .set('Cookie', seededGuardianCookie);
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.student.id).toBe(student5UserId);
    });

    it('enforces consent, verification, unreleased quiz withholding, revocation, and portal toggle', async () => {
      // Create PENDING link without consent
      const createLink = await request(app)
        .post('/api/v1/portals/guardian/links')
        .set('Cookie', qmsAdminCookie)
        .send({
          guardianUserId: tempGuardianUserId,
          studentUserId: tempStudentUserId,
          relationship: 'FATHER',
          consentGranted: false,
          verifyImmediately: false,
        });
      expect(createLink.status).toBe(201);
      guardianLinkId = createLink.body.data.id;
      expect(createLink.body.data.status).toBe('PENDING');

      // Trying to verify without consent fails with 400
      const invalidVerify = await request(app)
        .patch(`/api/v1/portals/guardian/links/${guardianLinkId}`)
        .set('Cookie', qmsAdminCookie)
        .send({ status: 'VERIFIED' });
      expect(invalidVerify.status).toBe(400);

      // Pending/unconsented guardian gets 403
      const blockedPending = await request(app)
        .get(`/api/v1/portals/guardian/students/${tempStudentUserId}`)
        .set('Cookie', tempGuardianCookie);
      expect(blockedPending.status).toBe(403);

      // Admin records consent and verifies link
      const verifyLink = await request(app)
        .patch(`/api/v1/portals/guardian/links/${guardianLinkId}`)
        .set('Cookie', qmsAdminCookie)
        .send({ status: 'VERIFIED', consentGranted: true });
      expect(verifyLink.status).toBe(200);

      // Verified guardian sees released quiz ONLY, never unreleased quiz score
      const summary = await request(app)
        .get(`/api/v1/portals/guardian/students/${tempStudentUserId}`)
        .set('Cookie', tempGuardianCookie);
      expect(summary.status).toBe(200);
      expect(
        summary.body.data.releasedQuizResults.some((q: { quizTitle: string }) =>
          q.quizTitle.includes('Released Quiz')
        )
      ).toBe(true);
      expect(
        summary.body.data.releasedQuizResults.some((q: { quizTitle: string }) =>
          q.quizTitle.includes('Hidden Answer Quiz')
        )
      ).toBe(false);

      // Verify GUARDIAN_STUDENT_VIEWED audit event created
      const audit = await prisma.auditEvent.findFirst({
        where: {
          tenantId: qmsTenantId,
          userId: tempGuardianUserId,
          action: 'GUARDIAN_STUDENT_VIEWED',
        },
      });
      expect(audit).not.toBeNull();

      // Disable portal setting -> immediate 403
      await prisma.tenantSettings.update({
        where: { tenantId: qmsTenantId },
        data: { enableGuardianPortal: false },
      });
      const disabledRes = await request(app)
        .get('/api/v1/portals/guardian/students')
        .set('Cookie', tempGuardianCookie);
      expect(disabledRes.status).toBe(403);

      // Restore portal toggle, then revoke link -> still 403 for tempGuardian
      await prisma.tenantSettings.update({
        where: { tenantId: qmsTenantId },
        data: { enableGuardianPortal: true },
      });
      await request(app)
        .patch(`/api/v1/portals/guardian/links/${guardianLinkId}`)
        .set('Cookie', qmsAdminCookie)
        .send({ status: 'REVOKED' })
        .expect(200);

      const revokedRes = await request(app)
        .get(`/api/v1/portals/guardian/students/${tempStudentUserId}`)
        .set('Cookie', tempGuardianCookie);
      expect(revokedRes.status).toBe(403);
    });
  });

  describe('5. Platform Admin Least-Privilege & Audited Controls', () => {
    it('blocks non-platform-admins with 403', async () => {
      for (const cookie of [qmsAdminCookie, qmsTeacherCookie, tempStudentCookie, seededGuardianCookie]) {
        const res = await request(app).get('/api/v1/platform/overview').set('Cookie', cookie);
        expect(res.status).toBe(403);
      }
    });

    it('returns aggregate platform stats and audits tenant status toggles cleanly', async () => {
      const ov = await request(app)
        .get('/api/v1/platform/overview')
        .set('Cookie', platformAdminCookie);
      expect(ov.status).toBe(200);
      expect(ov.body.data.totalTenants).toBeGreaterThanOrEqual(2);

      const tenants = await request(app)
        .get('/api/v1/platform/tenants?page=1&limit=10')
        .set('Cookie', platformAdminCookie);
      expect(tenants.status).toBe(200);
      expect(tenants.body.data.tenants.length).toBeGreaterThanOrEqual(1);

      // Empty reason fails Zod validation (400)
      const invalidReason = await request(app)
        .patch(`/api/v1/platform/tenants/${otherTenantId}/status`)
        .set('Cookie', platformAdminCookie)
        .send({ isActive: false, reason: 'x' });
      expect(invalidReason.status).toBe(400);

      // Valid suspend & reactivate audited
      const suspendRes = await request(app)
        .patch(`/api/v1/platform/tenants/${otherTenantId}/status`)
        .set('Cookie', platformAdminCookie)
        .send({ isActive: false, reason: 'Phase 5 automated test suspension' });
      expect(suspendRes.status).toBe(200);
      expect(suspendRes.body.data.isActive).toBe(false);

      const auditLog = await prisma.auditEvent.findFirst({
        where: {
          tenantId: otherTenantId,
          action: 'PLATFORM_TENANT_STATUS_UPDATED',
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(auditLog).not.toBeNull();

      await request(app)
        .patch(`/api/v1/platform/tenants/${otherTenantId}/status`)
        .set('Cookie', platformAdminCookie)
        .send({ isActive: true, reason: 'Phase 5 test restoration' })
        .expect(200);
    });
  });

  describe('6. Notifications, Idempotency, Outbox Hooks & Preferences', () => {
    it('delivers assignment grade notification via outbox, enforces preferences & idempotency', async () => {
      // Grade assignment -> outbox job -> processPendingOutboxJobs
      await request(app)
        .patch(`/api/v1/assignments/${testAssignmentId}/submissions/${testSubmissionId}/grade`)
        .set('Cookie', qmsTeacherCookie)
        .send({
          score: 48,
          feedback: 'Well-structured safety rules poster.',
          status: 'GRADED',
        })
        .expect(200);

      await processPendingOutboxJobs({ tenantId: qmsTenantId, ignoreSchedule: true });

      const studentNotifsRes = await request(app)
        .get('/api/v1/notifications')
        .set('Cookie', tempStudentCookie);
      expect(studentNotifsRes.status).toBe(200);
      const gradedNotif = studentNotifsRes.body.data.notifications.find(
        (n: { dedupeKey: string | null }) =>
          Boolean(n.dedupeKey?.startsWith(`assign-notif-assignment-graded-${testSubmissionId}-`))
      );
      expect(gradedNotif).toBeDefined();
      expect(gradedNotif.emailDeliveryStatus).toBe('LOGGED_LOCAL');
      createdNotificationIds.push(gradedNotif.id);

      // Unreleased quiz must NOT generate a student notification before release
      const leakedUnreleasedNotif = studentNotifsRes.body.data.notifications.find(
        (n: { linkUrl: string | null }) => n.linkUrl === `/quizzes/${unreleasedQuizId}`
      );
      expect(leakedUnreleasedNotif).toBeUndefined();

      // Releasing quiz with resultsReleased=true creates quiz graded notification cleanly
      await request(app)
        .patch(`/api/v1/quizzes/${unreleasedQuizId}/attempts/${unreleasedAttemptId}/grade`)
        .set('Cookie', qmsTeacherCookie)
        .send({ teacherFeedback: 'Now released', resultsReleased: true })
        .expect(200);

      await processPendingOutboxJobs({ tenantId: qmsTenantId, ignoreSchedule: true });

      const afterQuizNotifsRes = await request(app)
        .get('/api/v1/notifications')
        .set('Cookie', tempStudentCookie);
      const quizNotif = afterQuizNotifsRes.body.data.notifications.find(
        (n: { linkUrl: string | null; dedupeKey: string | null }) =>
          n.linkUrl === `/quizzes/${unreleasedQuizId}` &&
          Boolean(n.dedupeKey?.startsWith('quiz-notif-'))
      );
      expect(quizNotif).toBeDefined();
      createdNotificationIds.push(quizNotif.id);

      // Mark notification read & enforce cross-user 403
      const peerAttemptRead = await request(app)
        .patch(`/api/v1/notifications/${gradedNotif.id}/read`)
        .set('Cookie', student5Cookie);
      expect(peerAttemptRead.status).toBe(403);

      const markRead = await request(app)
        .patch(`/api/v1/notifications/${gradedNotif.id}/read`)
        .set('Cookie', tempStudentCookie);
      expect(markRead.status).toBe(200);
      expect(markRead.body.data.isRead).toBe(true);

      // Opt out of assessment alerts & verify preference persistence + suppression
      const prefRes = await request(app)
        .patch('/api/v1/notifications/preferences')
        .set('Cookie', tempStudentCookie)
        .send({ assessmentAlerts: false });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.data.assessmentAlerts).toBe(false);

      const suppressedKey = `suppressed-pref-${Date.now()}`;
      const { createTenantNotification } = await import('../src/services/notificationService.js');
      const suppressedRes = await createTenantNotification({
        tenantId: qmsTenantId,
        userId: tempStudentUserId,
        type: 'ASSESSMENT_GRADED',
        title: 'Should Be Suppressed',
        message: 'Student opted out of assessment alerts',
        dedupeKey: suppressedKey,
      });
      expect(suppressedRes.skippedByPreference).toBe(true);
      expect(suppressedRes.notification).toBeNull();

      // Teacher sends deduplicated announcement on BOTH channels (logs locally, not fake SENT)
      const dedupeKey = `p5-announce-${Date.now()}`;
      const ann1 = await request(app)
        .post('/api/v1/notifications/announcements')
        .set('Cookie', qmsTeacherCookie)
        .send({
          title: 'Lab Prep Notice',
          message: 'Bring notebooks for Class 5 lab.',
          channel: 'BOTH',
          courseId: testCourseId,
          dedupeKey,
        });
      expect(ann1.status).toBe(201);
      expect(ann1.body.data.createdCount).toBe(1);

      // Repeat with same dedupeKey skips duplicates
      const ann2 = await request(app)
        .post('/api/v1/notifications/announcements')
        .set('Cookie', qmsTeacherCookie)
        .send({
          title: 'Lab Prep Notice',
          message: 'Bring notebooks for Class 5 lab.',
          channel: 'BOTH',
          courseId: testCourseId,
          dedupeKey,
        });
      expect(ann2.status).toBe(201);
      expect(ann2.body.data.createdCount).toBe(0);
      expect(ann2.body.data.skippedDuplicates).toBe(1);

      const annRow = await prisma.notification.findFirst({
        where: { tenantId: qmsTenantId, userId: tempStudentUserId, dedupeKey },
      });
      expect(annRow).not.toBeNull();
      expect(annRow!.emailDeliveryStatus).toBe('LOGGED_LOCAL');
      createdNotificationIds.push(annRow!.id);

      const markAll = await request(app)
        .post('/api/v1/notifications/read-all')
        .set('Cookie', tempStudentCookie);
      expect(markAll.status).toBe(200);
    });
  });

  describe('7. AI Tutor Authorization, Unconfigured Default, Quotas & Adapter Isolation', () => {
    it('returns explicit 503 AI_PROVIDER_UNCONFIGURED without fake answers or synthetic tokens when unconfigured', async () => {
      setAiTutorProvider(new UnconfiguredAiTutorProvider());

      const statusRes = await request(app)
        .get('/api/v1/ai-tutor/status')
        .set('Cookie', tempStudentCookie);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.configured).toBe(false);
      expect(statusRes.body.data.provider).toBe('unconfigured');

      const chatRes = await request(app)
        .post('/api/v1/ai-tutor/chat')
        .set('Cookie', tempStudentCookie)
        .send({
          message: 'How do Scratch events work?',
          courseId: testCourseId,
          lessonId: testLessonId,
        });
      expect(chatRes.status).toBe(503);
      expect(chatRes.body.error.code).toBe('AI_PROVIDER_UNCONFIGURED');

      const usage = await prisma.aiUsageRecord.findFirst({
        where: { tenantId: qmsTenantId, userId: tempStudentUserId, status: 'UNCONFIGURED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(usage).not.toBeNull();
      expect(usage!.totalTokens).toBeNull();

      // Zero fabricated assistant messages stored
      const convCount = await prisma.aiConversation.count({
        where: { tenantId: qmsTenantId, userId: tempStudentUserId },
      });
      expect(convCount).toBe(0);
    });

    it('enforces grade/course gating, disables answer-key leakage, tracks tokens, handles timeouts & quotas', async () => {
      // Cross-grade (Class 5 learner -> Class 6 lesson, and Class 6 learner -> Class 5 course) return 403
      const crossGradeRes = await request(app)
        .post('/api/v1/ai-tutor/chat')
        .set('Cookie', tempStudentCookie)
        .send({
          message: 'Teach me Class 6 Python',
          courseId: class6CourseId,
          lessonId: class6LessonId,
        });
      expect(crossGradeRes.status).toBe(403);

      const reverseCrossGrade = await request(app)
        .post('/api/v1/ai-tutor/chat')
        .set('Cookie', student6Cookie)
        .send({
          message: 'Teach me Class 5 Scratch',
          courseId: testCourseId,
          lessonId: testLessonId,
        });
      expect(reverseCrossGrade.status).toBe(403);

      // Tenant toggle disabled returns 403
      await prisma.tenantSettings.update({
        where: { tenantId: qmsTenantId },
        data: { enableAiTutor: false },
      });
      const disabledAi = await request(app)
        .post('/api/v1/ai-tutor/chat')
        .set('Cookie', tempStudentCookie)
        .send({ message: 'Hi', courseId: testCourseId });
      expect(disabledAi.status).toBe(403);

      await prisma.tenantSettings.update({
        where: { tenantId: qmsTenantId },
        data: { enableAiTutor: true },
      });

      // Install controlled test AI adapter and verify prompt sanitization + persistence
      let capturedInput: AiTutorGenerationInput | null = null;
      const mockSuccessProvider: AiTutorProvider = {
        getStatus: () => ({
          configured: true,
          provider: 'test_ai_adapter',
          model: 'test-model-1',
          statusMessage: 'Test adapter active',
        }),
        generateLessonResponse: async (input) => {
          capturedInput = input;
          return {
            configured: true,
            provider: 'test_ai_adapter',
            model: 'test-model-1',
            reply: 'Think of Green Flag as the starting switch for your Scratch blocks.',
            usage: { promptTokens: 15, completionTokens: 25, totalTokens: 40 },
            latencyMs: 42,
            status: 'COMPLETED',
          };
        },
      };
      setAiTutorProvider(mockSuccessProvider);

      try {
        const chatOk = await request(app)
          .post('/api/v1/ai-tutor/chat')
          .set('Cookie', tempStudentCookie)
          .send({
            message: 'Explain Green Flag blocks please',
            courseId: testCourseId,
            lessonId: testLessonId,
          });
        expect(chatOk.status).toBe(200);
        expect(chatOk.body.data.aiGenerated).toBe(true);
        expect(chatOk.body.data.usage.totalTokens).toBe(40);
        const convId = chatOk.body.data.conversationId;

        // Verify lessonContext contains lesson text and NEVER includes quiz correctAnswer
        expect(capturedInput).not.toBeNull();
        expect(capturedInput!.lessonContext || '').toContain('Scratch sprite');
        expect(capturedInput!.lessonContext || '').not.toContain(
          'SECRET_ANSWER_KEY_GREEN_FLAG_UNIQUE'
        );

        // Cross-user / cross-tenant conversation read/delete returns 403
        const peerConv = await request(app)
          .get(`/api/v1/ai-tutor/conversations/${convId}`)
          .set('Cookie', student5Cookie);
        expect(peerConv.status).toBe(403);

        const foreignDelete = await request(app)
          .delete(`/api/v1/ai-tutor/conversations/${convId}`)
          .set('Cookie', otherAdminCookie);
        expect(foreignDelete.status).toBe(403);

        // Timeout simulation logs TIMEOUT and returns 503
        setAiTutorProvider({
          getStatus: () => ({
            configured: true,
            provider: 'test_ai_adapter',
            model: 'test-model-1',
            statusMessage: 'Test adapter active',
          }),
          generateLessonResponse: async () => ({
            configured: true,
            provider: 'test_ai_adapter',
            model: 'test-model-1',
            reply: null,
            usage: null,
            latencyMs: 15001,
            status: 'TIMEOUT',
            errorMessage: 'Upstream timeout exceeded',
          }),
        });

        const timeoutRes = await request(app)
          .post('/api/v1/ai-tutor/chat')
          .set('Cookie', tempStudentCookie)
          .send({ message: 'Retry message', conversationId: convId });
        expect(timeoutRes.status).toBe(503);

        const timeoutLog = await prisma.aiUsageRecord.findFirst({
          where: { tenantId: qmsTenantId, userId: tempStudentUserId, status: 'TIMEOUT' },
        });
        expect(timeoutLog).not.toBeNull();

        // Exhaust daily user quota and verify 429 RATE_LIMITED + QUOTA_EXCEEDED record
        const existingUsed = await prisma.aiUsageRecord.count({
          where: {
            tenantId: qmsTenantId,
            userId: tempStudentUserId,
            status: { in: ['COMPLETED', 'UNCONFIGURED', 'ERROR', 'TIMEOUT'] },
          },
        });
        const remaining = Math.max(0, config.AI_DAILY_USER_LIMIT - existingUsed);
        if (remaining > 0) {
          await prisma.aiUsageRecord.createMany({
            data: Array.from({ length: remaining }, () => ({
              tenantId: qmsTenantId,
              userId: tempStudentUserId,
              provider: 'test_ai_adapter',
              model: 'test-model-1',
              status: 'COMPLETED' as const,
            })),
          });
        }

        const quotaRes = await request(app)
          .post('/api/v1/ai-tutor/chat')
          .set('Cookie', tempStudentCookie)
          .send({ message: 'Over quota question', conversationId: convId });
        expect(quotaRes.status).toBe(429);
        expect(quotaRes.body.error.code).toBe('RATE_LIMITED');

        const quotaLog = await prisma.aiUsageRecord.findFirst({
          where: {
            tenantId: qmsTenantId,
            userId: tempStudentUserId,
            status: 'QUOTA_EXCEEDED',
          },
        });
        expect(quotaLog).not.toBeNull();

        // Clean up tempStudent conversation via owner DELETE endpoint
        await request(app)
          .delete(`/api/v1/ai-tutor/conversations/${convId}`)
          .set('Cookie', tempStudentCookie)
          .expect(200);
      } finally {
        setAiTutorProvider(new UnconfiguredAiTutorProvider());
      }
    });
  });
});
