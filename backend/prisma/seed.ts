import { CourseStatus, EnrollmentStatus, LessonType, PrismaClient, TenantRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { provisionClass5CurriculumForCourse } from '../src/modules/class5/class5Provisioner.js';

const prisma = new PrismaClient();

async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(12);
  return bcrypt.hash(password, salt);
}

async function main() {
  console.log('--- Seeding Database for LearnSphere (Idempotent Multi-Tenant School Simulation) ---');

  // 1. Default billing plans & entitlements
  type SeedEntitlement = { key: string; limitValue?: number | null; enabled?: boolean };
  const planDefinitions: Array<{
    slug: string;
    name: string;
    description: string;
    maxStudents: number;
    maxTeachers: number;
    maxCourses: number;
    entitlements: SeedEntitlement[];
  }> = [
    {
      slug: 'trial',
      name: 'Trial',
      description: 'Default trial plan assigned to newly created organizations.',
      maxStudents: 50,
      maxTeachers: 5,
      maxCourses: 10,
      entitlements: [
        { key: 'max_students', limitValue: 50 },
        { key: 'max_teachers', limitValue: 5 },
        { key: 'max_courses', limitValue: 10 },
        { key: 'max_video_assets', limitValue: 25 },
        { key: 'max_video_uploads_per_day', limitValue: 10 },
        { key: 'feature_ai_tutor', enabled: true },
        { key: 'feature_coding_labs', enabled: true },
      ],
    },
    {
      slug: 'enterprise-starter',
      name: 'Academy Starter Plan',
      description: 'Full-featured school plan with multi-subject classrooms and labs',
      maxStudents: 500,
      maxTeachers: 25,
      maxCourses: 50,
      entitlements: [
        { key: 'max_students', limitValue: 500 },
        { key: 'max_teachers', limitValue: 25 },
        { key: 'max_courses', limitValue: 50 },
        { key: 'max_video_assets', limitValue: 500 },
        { key: 'max_video_uploads_per_day', limitValue: 100 },
        { key: 'feature_ai_tutor', enabled: true },
        { key: 'feature_coding_labs', enabled: true },
      ],
    },
  ];

  let starterPlanId = '';
  for (const def of planDefinitions) {
    const plan = await prisma.plan.upsert({
      where: { slug: def.slug },
      update: { isActive: true },
      create: {
        slug: def.slug,
        name: def.name,
        description: def.description,
        maxStudents: def.maxStudents,
        maxTeachers: def.maxTeachers,
        maxCourses: def.maxCourses,
        isActive: true,
      },
    });
    if (def.slug === 'enterprise-starter') {
      starterPlanId = plan.id;
    }
    for (const e of def.entitlements) {
      await prisma.planEntitlement.upsert({
        where: { planId_key: { planId: plan.id, key: e.key } },
        update: { limitValue: e.limitValue ?? null, enabled: e.enabled ?? true },
        create: {
          planId: plan.id,
          key: e.key,
          limitValue: e.limitValue ?? null,
          enabled: e.enabled ?? true,
        },
      });
    }
  }

  // 2. Role 1 (Platform Level): Platform Administrator (admin@gmail.com / Admin1234!)
  const adminPasswordHash = await hashPassword('Admin1234!');
  const platformAdmin = await prisma.user.upsert({
    where: { email: 'admin@gmail.com' },
    update: {
      passwordHash: adminPasswordHash,
      firstName: 'Chief',
      lastName: 'Administrator',
      isEmailVerified: true,
      isPlatformAdmin: true,
      isActive: true,
      mustChangePassword: false,
    },
    create: {
      email: 'admin@gmail.com',
      passwordHash: adminPasswordHash,
      firstName: 'Chief',
      lastName: 'Administrator',
      isEmailVerified: true,
      isPlatformAdmin: true,
      isActive: true,
      mustChangePassword: false,
    },
  });

  // 3. Upsert Demo School Tenant: Greenwood International School (DEV/SIMULATION DATA)
  const school = await prisma.tenant.upsert({
    where: { slug: 'greenwood-international' },
    update: {
      name: 'Greenwood International School (Demo)',
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
    create: {
      name: 'Greenwood International School (Demo)',
      slug: 'greenwood-international',
      timezone: 'Asia/Kolkata',
      locale: 'en',
      isActive: true,
    },
  });

  await prisma.tenantSettings.upsert({
    where: { tenantId: school.id },
    update: {
      allowSelfEnrollment: true,
      allowTeacherRosterManagement: false,
      enableAiTutor: true,
      enableGuardianPortal: true,
    },
    create: {
      tenantId: school.id,
      primaryColor: '#2563eb',
      allowSelfEnrollment: true,
      allowTeacherRosterManagement: false,
      enableAiTutor: true,
      enableGuardianPortal: true,
    },
  });

  await prisma.tenantSubscription.upsert({
    where: { tenantId: school.id },
    update: {
      planId: starterPlanId,
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
    create: {
      tenantId: school.id,
      planId: starterPlanId,
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      provider: 'manual',
    },
  });

  // 4. Upsert Grades 1 to 10
  const gradesByNumber = new Map<number, { id: string; name: string }>();
  for (let i = 1; i <= 10; i++) {
    const name = `Grade ${i}`;
    const code = `G${i}`;
    const grade = await prisma.gradeLevel.upsert({
      where: { tenantId_name: { tenantId: school.id, name } },
      update: { code, orderIndex: i, isActive: true },
      create: {
        tenantId: school.id,
        name,
        code,
        description: `School Grade ${i}`,
        orderIndex: i,
        isActive: true,
      },
    });
    gradesByNumber.set(i, { id: grade.id, name: grade.name });
  }

  // 5. Upsert 5 Core Subjects
  const subjectDefs = [
    { name: 'Mathematics', code: 'MATH', description: 'Arithmetic, algebra, geometry, and problem solving' },
    { name: 'Science', code: 'SCI', description: 'Physics, chemistry, biology, and scientific inquiry' },
    { name: 'English', code: 'ENG', description: 'Reading comprehension, grammar, writing, and literature' },
    { name: 'Social Studies', code: 'SST', description: 'History, geography, civics, and global awareness' },
    { name: 'Computer & IT', code: 'CS-IT', description: 'Programming, digital literacy, and information technology' },
  ];
  const subjectsByCode = new Map<string, { id: string; name: string; code: string }>();
  for (const s of subjectDefs) {
    const subject = await prisma.subject.upsert({
      where: { tenantId_code: { tenantId: school.id, code: s.code } },
      update: { name: s.name, description: s.description, isActive: true },
      create: {
        tenantId: school.id,
        name: s.name,
        code: s.code,
        description: s.description,
        isActive: true,
      },
    });
    subjectsByCode.set(s.code, { id: subject.id, name: subject.name, code: subject.code });
  }

  // 6. Upsert the 5 Organization Roles in Greenwood International School
  const [ownerHash, schoolAdminHash, teacherHash, studentHash, parentHash] = await Promise.all([
    hashPassword('Owner1234!'),
    hashPassword('SchoolAdmin1234!'),
    hashPassword('Teacher1234!'),
    hashPassword('Student1234!'),
    hashPassword('Parent1234!'),
  ]);

  const upsertDemoUser = (
    email: string,
    passwordHash: string,
    firstName: string,
    lastName: string
  ) =>
    prisma.user.upsert({
      where: { email },
      update: { passwordHash, firstName, lastName, isEmailVerified: true, isActive: true, mustChangePassword: false },
      create: {
        email,
        passwordHash,
        firstName,
        lastName,
        isEmailVerified: true,
        isPlatformAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });

  const [
    ownerUser,
    schoolAdminUser,
    mathLeadTeacher,
    mathCoTeacher,
    humanitiesTeacher,
    studentAaravG5,
    studentDiyaG5,
    studentMeeraG5A,
    studentKabirG5B,
    studentIshaG5B,
    studentRohanG8,
    studentAnanyaG8A,
    parentPatel,
  ] = await Promise.all([
    upsertDemoUser('owner@greenwood.edu', ownerHash, 'Rajesh', 'Verma'),
    upsertDemoUser('schooladmin@greenwood.edu', schoolAdminHash, 'Anita', 'Desai'),
    upsertDemoUser('math.lead@greenwood.edu', teacherHash, 'Priya', 'Nair'),
    upsertDemoUser('math.coteacher@greenwood.edu', teacherHash, 'Arjun', 'Mehta'),
    upsertDemoUser('humanities.teacher@greenwood.edu', teacherHash, 'Kavita', 'Sharma'),
    upsertDemoUser('aarav.g5@greenwood.edu', studentHash, 'Aarav', 'Patel'),
    upsertDemoUser('diya.g5@greenwood.edu', studentHash, 'Diya', 'Rao'),
    upsertDemoUser('meera.g5a@greenwood.edu', studentHash, 'Meera', 'Iyer'),
    upsertDemoUser('kabir.g5b@greenwood.edu', studentHash, 'Kabir', 'Singh'),
    upsertDemoUser('isha.g5b@greenwood.edu', studentHash, 'Isha', 'Kapoor'),
    upsertDemoUser('rohan.g8@greenwood.edu', studentHash, 'Rohan', 'Gupta'),
    upsertDemoUser('ananya.g8a@greenwood.edu', studentHash, 'Ananya', 'Joshi'),
    upsertDemoUser('parent.patel@greenwood.edu', parentHash, 'Suresh', 'Patel'),
  ]);

  const grade5 = gradesByNumber.get(5)!;
  const grade8 = gradesByNumber.get(8)!;

  const membershipsToSeed: Array<{
    userId: string;
    role: TenantRole;
    gradeId?: string | null;
    classNumber?: number | null;
    division?: string | null;
  }> = [
    { userId: ownerUser.id, role: TenantRole.TENANT_OWNER, gradeId: null },
    { userId: schoolAdminUser.id, role: TenantRole.TENANT_ADMIN, gradeId: null },
    { userId: mathLeadTeacher.id, role: TenantRole.TEACHER, gradeId: null },
    { userId: mathCoTeacher.id, role: TenantRole.TEACHER, gradeId: null },
    { userId: humanitiesTeacher.id, role: TenantRole.TEACHER, gradeId: null },
    {
      userId: studentAaravG5.id,
      role: TenantRole.STUDENT,
      gradeId: grade5.id,
      classNumber: 5,
      division: 'A',
    },
    {
      userId: studentDiyaG5.id,
      role: TenantRole.STUDENT,
      gradeId: grade5.id,
      classNumber: 5,
      division: 'A',
    },
    {
      userId: studentMeeraG5A.id,
      role: TenantRole.STUDENT,
      gradeId: grade5.id,
      classNumber: 5,
      division: 'A',
    },
    {
      userId: studentKabirG5B.id,
      role: TenantRole.STUDENT,
      gradeId: grade5.id,
      classNumber: 5,
      division: 'B',
    },
    {
      userId: studentIshaG5B.id,
      role: TenantRole.STUDENT,
      gradeId: grade5.id,
      classNumber: 5,
      division: 'B',
    },
    {
      userId: studentRohanG8.id,
      role: TenantRole.STUDENT,
      gradeId: grade8.id,
      classNumber: 8,
      division: 'A',
    },
    {
      userId: studentAnanyaG8A.id,
      role: TenantRole.STUDENT,
      gradeId: grade8.id,
      classNumber: 8,
      division: 'A',
    },
    { userId: parentPatel.id, role: TenantRole.PARENT_GUARDIAN, gradeId: null },
  ];

  for (const m of membershipsToSeed) {
    await prisma.tenantMembership.upsert({
      where: { tenantId_userId: { tenantId: school.id, userId: m.userId } },
      update: {
        role: m.role,
        gradeId: m.gradeId ?? null,
        classNumber: m.classNumber ?? null,
        division: m.division ?? null,
        isActive: true,
      },
      create: {
        tenantId: school.id,
        userId: m.userId,
        role: m.role,
        gradeId: m.gradeId ?? null,
        classNumber: m.classNumber ?? null,
        division: m.division ?? null,
        isActive: true,
      },
    });
  }

  // Verified & consented guardian link: parent.patel -> aarav.g5
  await prisma.guardianLink.upsert({
    where: {
      tenantId_guardianUserId_studentUserId: {
        tenantId: school.id,
        guardianUserId: parentPatel.id,
        studentUserId: studentAaravG5.id,
      },
    },
    update: {
      status: 'VERIFIED',
      consentGranted: true,
      consentGrantedAt: new Date(),
      verifiedByUserId: schoolAdminUser.id,
      verifiedAt: new Date(),
    },
    create: {
      tenantId: school.id,
      guardianUserId: parentPatel.id,
      studentUserId: studentAaravG5.id,
      relationship: 'FATHER',
      status: 'VERIFIED',
      consentGranted: true,
      consentGrantedAt: new Date(),
      verifiedByUserId: schoolAdminUser.id,
      verifiedAt: new Date(),
      canViewProgress: true,
      canViewReleasedGrades: true,
      canViewCertificates: true,
    },
  });

  // 7. Upsert Google Classroom-style Classes
  const class5A = await prisma.schoolClass.upsert({
    where: { tenantId_classCode: { tenantId: school.id, classCode: 'GW-G5-SEC-A' } },
    update: {
      name: 'Grade 5 - Section A',
      section: 'A',
      gradeId: grade5.id,
      academicYear: '2026-2027',
      isActive: true,
    },
    create: {
      tenantId: school.id,
      gradeId: grade5.id,
      name: 'Grade 5 - Section A',
      section: 'A',
      classCode: 'GW-G5-SEC-A',
      academicYear: '2026-2027',
      description: 'Grade 5 Section A — 5-Subject Classroom',
      createdById: schoolAdminUser.id,
      isActive: true,
    },
  });

  const class5B = await prisma.schoolClass.upsert({
    where: { tenantId_classCode: { tenantId: school.id, classCode: 'GW-G5-SEC-B' } },
    update: {
      name: 'Grade 5 - Section B',
      section: 'B',
      gradeId: grade5.id,
      academicYear: '2026-2027',
      isActive: true,
    },
    create: {
      tenantId: school.id,
      gradeId: grade5.id,
      name: 'Grade 5 - Section B',
      section: 'B',
      classCode: 'GW-G5-SEC-B',
      academicYear: '2026-2027',
      description: 'Grade 5 Section B — Segregated Division B Classroom',
      createdById: schoolAdminUser.id,
      isActive: true,
    },
  });

  const class8A = await prisma.schoolClass.upsert({
    where: { tenantId_classCode: { tenantId: school.id, classCode: 'GW-G8-SEC-A' } },
    update: {
      name: 'Grade 8 - Section A',
      section: 'A',
      gradeId: grade8.id,
      academicYear: '2026-2027',
      isActive: true,
    },
    create: {
      tenantId: school.id,
      gradeId: grade8.id,
      name: 'Grade 8 - Section A',
      section: 'A',
      classCode: 'GW-G8-SEC-A',
      academicYear: '2026-2027',
      description: 'Grade 8 Section A — Middle School Classroom',
      createdById: schoolAdminUser.id,
      isActive: true,
    },
  });

  // 8. Subject-Teacher Assignments (demonstrating MULTIPLE teachers per subject on Grade 5A Math)
  const subjectTeacherLinks: Array<{ classId: string; subjectCode: string; teacherUserId: string }> = [
    // Grade 5A: Math taught by TWO teachers (Priya Nair + Arjun Mehta)
    { classId: class5A.id, subjectCode: 'MATH', teacherUserId: mathLeadTeacher.id },
    { classId: class5A.id, subjectCode: 'MATH', teacherUserId: mathCoTeacher.id },
    { classId: class5A.id, subjectCode: 'SCI', teacherUserId: mathLeadTeacher.id },
    { classId: class5A.id, subjectCode: 'ENG', teacherUserId: humanitiesTeacher.id },
    { classId: class5A.id, subjectCode: 'SST', teacherUserId: humanitiesTeacher.id },
    { classId: class5A.id, subjectCode: 'CS-IT', teacherUserId: mathCoTeacher.id },
    // Grade 5B Science
    { classId: class5B.id, subjectCode: 'SCI', teacherUserId: mathLeadTeacher.id },
    // Grade 8A: Priya Nair is NOT assigned here (proving strict teacher isolation)
    { classId: class8A.id, subjectCode: 'MATH', teacherUserId: mathCoTeacher.id },
    { classId: class8A.id, subjectCode: 'ENG', teacherUserId: humanitiesTeacher.id },
  ];

  for (const link of subjectTeacherLinks) {
    const subj = subjectsByCode.get(link.subjectCode)!;
    await prisma.classSubjectTeacher.upsert({
      where: {
        tenantId_classId_subjectId_teacherUserId: {
          tenantId: school.id,
          classId: link.classId,
          subjectId: subj.id,
          teacherUserId: link.teacherUserId,
        },
      },
      update: { assignedById: schoolAdminUser.id },
      create: {
        tenantId: school.id,
        classId: link.classId,
        subjectId: subj.id,
        teacherUserId: link.teacherUserId,
        assignedById: schoolAdminUser.id,
      },
    });
  }

  // 9. Upsert Classroom Subject Courses & Sample Lessons
  const mathSubj = subjectsByCode.get('MATH')!;
  const sciSubj = subjectsByCode.get('SCI')!;
  const engSubj = subjectsByCode.get('ENG')!;
  const csSubj = subjectsByCode.get('CS-IT')!;

  const g5MathCourse = await prisma.course.upsert({
    where: { tenantId_slug: { tenantId: school.id, slug: 'g5a-mathematics' } },
    update: {
      classId: class5A.id,
      subjectId: mathSubj.id,
      gradeId: grade5.id,
      status: CourseStatus.PUBLISHED,
    },
    create: {
      tenantId: school.id,
      authorId: mathLeadTeacher.id,
      gradeId: grade5.id,
      classId: class5A.id,
      subjectId: mathSubj.id,
      title: 'Grade 5A — Mathematics (Fractions & Geometry)',
      slug: 'g5a-mathematics',
      summary: 'Co-taught Grade 5 Section A Mathematics classroom stream (Demo Seed)',
      category: 'Mathematics',
      targetGrade: 'Grade 5',
      status: CourseStatus.PUBLISHED,
      publishedAt: new Date(),
    },
  });

  const existingSection = await prisma.courseSection.findFirst({
    where: { courseId: g5MathCourse.id, title: 'Unit 1: Fractions & Decimals' },
  });
  const g5MathSection =
    existingSection ??
    (await prisma.courseSection.create({
      data: {
        courseId: g5MathCourse.id,
        title: 'Unit 1: Fractions & Decimals',
        orderIndex: 1,
      },
    }));

  await prisma.lesson.upsert({
    where: { sectionId_slug: { sectionId: g5MathSection.id, slug: 'equivalent-fractions' } },
    update: { title: 'Lesson 1: Equivalent Fractions' },
    create: {
      sectionId: g5MathSection.id,
      title: 'Lesson 1: Equivalent Fractions',
      slug: 'equivalent-fractions',
      type: LessonType.TEXT,
      textContent: 'Equivalent fractions represent the same part of a whole, such as 1/2 and 2/4.',
      orderIndex: 1,
    },
  });

  const g5CsCourse = await prisma.course.upsert({
    where: { tenantId_slug: { tenantId: school.id, slug: 'g5a-computer-it' } },
    update: {
      classId: class5A.id,
      subjectId: csSubj.id,
      gradeId: grade5.id,
      title: 'Grade 5A — Computer & IT (My Digital World)',
      summary:
        'Interactive Class 5 Information Technology quest with textbook PDF, video lectures, chapter quizzes, and mock tests.',
      description:
        'Master all 9 chapters of My Digital World (Class 5 Information Technology) with chapter-synced textbook reading, video lectures, Duolingo-style quizzes, and full mock tests.',
      category: 'Computer & IT',
      targetGrade: 'Grade 5',
      status: CourseStatus.PUBLISHED,
    },
    create: {
      tenantId: school.id,
      authorId: mathCoTeacher.id,
      gradeId: grade5.id,
      classId: class5A.id,
      subjectId: csSubj.id,
      title: 'Grade 5A — Computer & IT (My Digital World)',
      slug: 'g5a-computer-it',
      summary:
        'Interactive Class 5 Information Technology quest with textbook PDF, video lectures, chapter quizzes, and mock tests.',
      description:
        'Master all 9 chapters of My Digital World (Class 5 Information Technology) with chapter-synced textbook reading, video lectures, Duolingo-style quizzes, and full mock tests.',
      category: 'Computer & IT',
      targetGrade: 'Grade 5',
      status: CourseStatus.PUBLISHED,
      publishedAt: new Date(),
    },
  });

  // 9b. Idempotently seed Class 5 IT Sections, Textbook Lessons, Video Lessons, Quizzes & Mock Tests
  await provisionClass5CurriculumForCourse(prisma, {
    tenantId: school.id,
    courseId: g5CsCourse.id,
    authorId: mathCoTeacher.id,
    gradeId: grade5.id,
  });

  // Also provision Class 5 curriculum/quizzes/mock tests on any existing Grade 5 Computer & IT courses across tenants
  const otherClass5ItCourses = await prisma.course.findMany({
    where: {
      id: { not: g5CsCourse.id },
      AND: [
        {
          OR: [
            { grade: { code: 'G5' } },
            { grade: { name: { in: ['Grade 5', 'Class 5'] } } },
            { targetGrade: { in: ['Grade 5', 'Class 5'] } },
          ],
        },
        {
          OR: [
            { subject: { code: 'CS-IT' } },
            { category: { contains: 'Computer', mode: 'insensitive' } },
            { slug: { contains: 'computer-it', mode: 'insensitive' } },
          ],
        },
      ],
    },
    select: { id: true, tenantId: true, authorId: true, gradeId: true, title: true },
  });
  for (const existingC5Course of otherClass5ItCourses) {
    await provisionClass5CurriculumForCourse(prisma, {
      tenantId: existingC5Course.tenantId,
      courseId: existingC5Course.id,
      authorId: existingC5Course.authorId,
      gradeId: existingC5Course.gradeId,
    });
    console.log(`Provisioned Class 5 quizzes & mock tests for existing course: ${existingC5Course.title} (${existingC5Course.id})`);
  }

  const g5EngCourse = await prisma.course.upsert({
    where: { tenantId_slug: { tenantId: school.id, slug: 'g5a-english' } },
    update: {
      classId: class5A.id,
      subjectId: engSubj.id,
      gradeId: grade5.id,
      status: CourseStatus.PUBLISHED,
    },
    create: {
      tenantId: school.id,
      authorId: humanitiesTeacher.id,
      gradeId: grade5.id,
      classId: class5A.id,
      subjectId: engSubj.id,
      title: 'Grade 5A — English Literature & Grammar',
      slug: 'g5a-english',
      summary: 'Grade 5 Section A English stream (Demo Seed)',
      category: 'English',
      targetGrade: 'Grade 5',
      status: CourseStatus.PUBLISHED,
      publishedAt: new Date(),
    },
  });

  const g5bSciCourse = await prisma.course.upsert({
    where: { tenantId_slug: { tenantId: school.id, slug: 'g5b-science' } },
    update: {
      classId: class5B.id,
      subjectId: sciSubj.id,
      gradeId: grade5.id,
      status: CourseStatus.PUBLISHED,
    },
    create: {
      tenantId: school.id,
      authorId: mathLeadTeacher.id,
      gradeId: grade5.id,
      classId: class5B.id,
      subjectId: sciSubj.id,
      title: 'Grade 5B — Science Exploration',
      slug: 'g5b-science',
      summary: 'Segregated Grade 5 Division B Science stream (Demo Seed)',
      category: 'Science',
      targetGrade: 'Grade 5',
      status: CourseStatus.PUBLISHED,
      publishedAt: new Date(),
    },
  });

  const g8MathCourse = await prisma.course.upsert({
    where: { tenantId_slug: { tenantId: school.id, slug: 'g8a-mathematics' } },
    update: {
      classId: class8A.id,
      subjectId: mathSubj.id,
      gradeId: grade8.id,
      status: CourseStatus.PUBLISHED,
    },
    create: {
      tenantId: school.id,
      authorId: mathCoTeacher.id,
      gradeId: grade8.id,
      classId: class8A.id,
      subjectId: mathSubj.id,
      title: 'Grade 8A — Linear Equations & Algebra',
      slug: 'g8a-mathematics',
      summary: 'Grade 8 Section A Mathematics stream (Demo Seed)',
      category: 'Mathematics',
      targetGrade: 'Grade 8',
      status: CourseStatus.PUBLISHED,
      publishedAt: new Date(),
    },
  });

  // Ensure CourseTeacher links exist idempotently for seeded courses
  const courseTeacherLinks: Array<{ courseId: string; teacherUserId: string }> = [
    { courseId: g5MathCourse.id, teacherUserId: mathLeadTeacher.id },
    { courseId: g5MathCourse.id, teacherUserId: mathCoTeacher.id },
    { courseId: g5CsCourse.id, teacherUserId: mathCoTeacher.id },
    { courseId: g5EngCourse.id, teacherUserId: humanitiesTeacher.id },
    { courseId: g5bSciCourse.id, teacherUserId: mathLeadTeacher.id },
    { courseId: g8MathCourse.id, teacherUserId: mathCoTeacher.id },
  ];

  for (const ctl of courseTeacherLinks) {
    await prisma.courseTeacher.upsert({
      where: {
        tenantId_courseId_teacherUserId: {
          tenantId: school.id,
          courseId: ctl.courseId,
          teacherUserId: ctl.teacherUserId,
        },
      },
      update: { assignedById: schoolAdminUser.id },
      create: {
        tenantId: school.id,
        courseId: ctl.courseId,
        teacherUserId: ctl.teacherUserId,
        assignedById: schoolAdminUser.id,
      },
    });
  }

  // 10. Upsert Student Class Enrollments & Course Enrollments
  const classEnrollmentsToSeed = [
    {
      classId: class5A.id,
      studentUserId: studentAaravG5.id,
      courses: [g5MathCourse.id, g5CsCourse.id, g5EngCourse.id],
    },
    {
      classId: class5A.id,
      studentUserId: studentDiyaG5.id,
      courses: [g5MathCourse.id, g5CsCourse.id],
    },
    {
      classId: class5A.id,
      studentUserId: studentMeeraG5A.id,
      courses: [g5MathCourse.id, g5CsCourse.id],
    },
    {
      classId: class5B.id,
      studentUserId: studentKabirG5B.id,
      courses: [g5bSciCourse.id],
    },
    {
      classId: class5B.id,
      studentUserId: studentIshaG5B.id,
      courses: [g5bSciCourse.id],
    },
    {
      classId: class8A.id,
      studentUserId: studentRohanG8.id,
      courses: [g8MathCourse.id],
    },
    {
      classId: class8A.id,
      studentUserId: studentAnanyaG8A.id,
      courses: [g8MathCourse.id],
    },
  ];

  for (const ce of classEnrollmentsToSeed) {
    await prisma.classEnrollment.upsert({
      where: {
        tenantId_classId_studentUserId: {
          tenantId: school.id,
          classId: ce.classId,
          studentUserId: ce.studentUserId,
        },
      },
      update: { status: EnrollmentStatus.ACTIVE, enrolledById: schoolAdminUser.id },
      create: {
        tenantId: school.id,
        classId: ce.classId,
        studentUserId: ce.studentUserId,
        enrolledById: schoolAdminUser.id,
        enrollmentMethod: 'MANUAL',
        status: EnrollmentStatus.ACTIVE,
      },
    });

    for (const courseId of ce.courses) {
      await prisma.enrollment.upsert({
        where: {
          tenantId_userId_courseId: {
            tenantId: school.id,
            userId: ce.studentUserId,
            courseId,
          },
        },
        update: { status: EnrollmentStatus.ACTIVE },
        create: {
          tenantId: school.id,
          userId: ce.studentUserId,
          courseId,
          status: EnrollmentStatus.ACTIVE,
        },
      });
    }
  }

  console.log(`Platform Admin ready: ${platformAdmin.email} / Admin1234!`);
  console.log(
    `Demo School "${school.name}" seeded idempotently with Grades 1–10, 5 Subjects, 2 Classes, multi-teacher Math assignment, and enrolled students.`
  );
  console.log('--- Seeding completed successfully ---');
}

main()
  .catch((e) => {
    console.error('Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
