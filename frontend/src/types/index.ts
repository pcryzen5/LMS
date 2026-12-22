export type TenantRole = 'TENANT_OWNER' | 'TENANT_ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT_GUARDIAN';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string | null;
  isEmailVerified: boolean;
  isPlatformAdmin: boolean;
}

export interface TenantSettings {
  id: string;
  tenantId: string;
  primaryColor?: string | null;
  allowSelfEnrollment: boolean;
  allowTeacherRosterManagement?: boolean;
  enableAiTutor: boolean;
  enableGuardianPortal: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  timezone?: string;
  locale?: string;
  role: TenantRole;
  gradeId?: string | null;
  classNumber?: number | null;
  division?: string | null;
  settings?: TenantSettings | null;
}

export interface Membership {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: TenantRole;
  joinedAt?: string;
}

export interface GradeLevel {
  id: string;
  tenantId: string;
  name: string;
  code?: string | null;
  description?: string | null;
  orderIndex: number;
  isActive: boolean;
  _count?: {
    memberships?: number;
    courses?: number;
    schoolClasses?: number;
  };
}

export interface SubjectItem {
  id: string;
  tenantId: string;
  gradeId?: string | null;
  name: string;
  code: string;
  description?: string | null;
  isActive: boolean;
  grade?: { id: string; name: string; code?: string | null } | null;
  _count?: {
    classTeachers?: number;
    courses?: number;
  };
}

export interface ClassSubjectAssignmentGroup {
  subject: { id: string; name: string; code: string };
  teachers: Array<{ id: string; firstName: string; lastName: string; email: string }>;
}

export interface CourseTeacherSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

export interface ClassroomCourseItem {
  id: string;
  title: string;
  slug: string;
  status: CourseStatus;
  subjectId?: string | null;
  subject?: { id: string; name: string; code: string } | null;
  teachers?: CourseTeacherSummary[];
  enrolledCount?: number;
}

export interface CourseStudentRecord {
  enrollmentId: string;
  studentUserId: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  enrolledAt: string;
  classNumber?: number | null;
  division?: string | null;
  grade?: { id: string; name: string; code?: string | null } | null;
}

export interface SchoolClassSummary {
  id: string;
  tenantId: string;
  gradeId: string;
  name: string;
  section?: string | null;
  classCode: string;
  academicYear?: string | null;
  description?: string | null;
  isActive: boolean;
  grade: { id: string; name: string; code?: string | null };
  subjectAssignments: ClassSubjectAssignmentGroup[];
  courses?: ClassroomCourseItem[];
  mySubjects?: Array<{ id: string; name: string; code: string }>;
  studentCount: number;
  courseCount: number;
}

export interface ClassStudentRecord {
  enrollmentId: string;
  studentUserId: string;
  firstName: string;
  lastName: string;
  email: string;
  mustChangePassword?: boolean;
  classNumber?: number | null;
  division?: string | null;
  enrollmentMethod: 'MANUAL' | 'EMAIL_INVITE' | string;
  inviteEmailSentAt?: string | null;
  status: string;
  enrolledAt: string;
}

export interface SchoolClassDetail extends SchoolClassSummary {
  courses: Array<{
    id: string;
    title: string;
    slug: string;
    status: CourseStatus;
    subjectId?: string | null;
    subject?: { id: string; name: string; code: string } | null;
    author?: { id: string; firstName: string; lastName: string };
  }>;
  students?: ClassStudentRecord[];
}

export interface PlatformUserItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isPlatformAdmin: boolean;
}

export interface TenantMember {
  id: string;
  role: TenantRole;
  isActive: boolean;
  joinedAt: string;
  gradeId?: string | null;
  classNumber?: number | null;
  division?: string | null;
  grade?: {
    id: string;
    name: string;
    code?: string | null;
  } | null;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    avatarUrl?: string | null;
    isEmailVerified: boolean;
    mustChangePassword?: boolean;
  };
}

export interface AuditEvent {
  id: string;
  tenantId?: string | null;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  user?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// -------------------------------------------------------------
// PHASE 4 TYPES
// -------------------------------------------------------------

export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type QuestionType = 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';
export type QuizAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'EXPIRED';
export type SubmissionStatus = 'SUBMITTED' | 'RESUBMITTED' | 'GRADED' | 'RETURNED';
export type CodingSubmissionStatus =
  | 'RECORDED_DISABLED'
  | 'QUEUED'
  | 'RUNNING'
  | 'PASSED'
  | 'FAILED'
  | 'ERROR';
export type CertificateStatus = 'ISSUED' | 'REVOKED';

export interface QuestionOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  id: string;
  quizId: string;
  type: QuestionType;
  prompt: string;
  explanation?: string | null;
  points: number;
  orderIndex: number;
  options?: QuestionOption[] | null;
  correctAnswer?: string;
}

export interface QuizSummary {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId?: string | null;
  gradeId?: string | null;
  title: string;
  description?: string | null;
  status: AssessmentStatus;
  timeLimitMinutes?: number | null;
  maxAttempts: number;
  passingScorePercent: number;
  releaseResultsImmediately: boolean;
  availableFrom?: string | null;
  availableUntil?: string | null;
  createdAt: string;
  course?: { id: string; title: string; slug: string; gradeId?: string | null };
  grade?: { id: string; name: string; code?: string | null } | null;
  questionCount: number;
  totalAttemptsCount?: number;
  myAttemptCount: number;
  myPassed: boolean;
  inProgressAttemptId?: string | null;
}

export interface QuizDetail {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId?: string | null;
  gradeId?: string | null;
  title: string;
  description?: string | null;
  instructions?: string | null;
  status: AssessmentStatus;
  timeLimitMinutes?: number | null;
  maxAttempts: number;
  passingScorePercent: number;
  releaseResultsImmediately: boolean;
  availableFrom?: string | null;
  availableUntil?: string | null;
  course?: { id: string; title: string; status: string; gradeId?: string | null };
  grade?: { id: string; name: string; code?: string | null } | null;
  questions: QuizQuestion[];
}

export interface QuizAnswerRecord {
  id: string;
  questionId: string;
  response: string;
  isCorrect: boolean | null;
  pointsAwarded: number | null;
  feedback: string | null;
  explanation?: string | null;
  correctAnswer?: string | null;
}

export interface QuizAttemptRecord {
  id: string;
  quizId: string;
  userId: string;
  attemptNumber: number;
  status: QuizAttemptStatus;
  startedAt: string;
  expiresAt?: string | null;
  submittedAt?: string | null;
  scoreEarned: number | null;
  maxScore: number | null;
  scorePercent: number | null;
  passed: boolean | null;
  teacherFeedback?: string | null;
  resultsReleased: boolean;
  answers?: QuizAnswerRecord[];
  user?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}

export interface AssignmentSubmissionRecord {
  id: string;
  assignmentId: string;
  userId: string;
  status: SubmissionStatus;
  textResponse?: string | null;
  submissionNotes?: string | null;
  hasAttachment?: boolean;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentSizeBytes?: number | null;
  submissionCount: number;
  isLate: boolean;
  score?: number | null;
  feedback?: string | null;
  gradedAt?: string | null;
  submittedAt: string;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  gradedBy?: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
}

export interface AssignmentItem {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId?: string | null;
  gradeId?: string | null;
  title: string;
  description: string;
  instructions?: string | null;
  practicalType: 'DOCUMENT' | 'SPREADSHEET' | 'PRESENTATION' | 'PROJECT' | string;
  maxScore: number;
  passingScore: number;
  dueDate?: string | null;
  allowLateSubmissions: boolean;
  allowResubmission: boolean;
  allowedFileTypes: string[];
  maxFileSizeBytes: number;
  status: AssessmentStatus;
  createdAt: string;
  course?: { id: string; title: string; slug?: string; gradeId?: string | null };
  grade?: { id: string; name: string; code?: string | null } | null;
  submissionCount?: number;
  mySubmission?: AssignmentSubmissionRecord | null;
}

export interface CodingSandboxStatus {
  executionEnabled: boolean;
  provider: string;
  statusMessage: string;
}

export interface CodingTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
  points?: number;
}

export interface CodingExerciseItem {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId?: string | null;
  gradeId?: string | null;
  title: string;
  description: string;
  instructions?: string | null;
  language: 'python' | 'javascript' | 'scratch_pseudocode' | string;
  starterCode: string;
  solutionCode?: string | null;
  testCases: CodingTestCase[];
  maxScore: number;
  status: AssessmentStatus;
  createdAt: string;
  course?: { id: string; title: string; slug?: string; gradeId?: string | null };
  grade?: { id: string; name: string; code?: string | null } | null;
}

export interface CodingSubmissionRecord {
  id: string;
  exerciseId: string;
  userId: string;
  language: string;
  sourceCode: string;
  status: CodingSubmissionStatus;
  statusReason: string;
  stdout?: string | null;
  stderr?: string | null;
  score?: number | null;
  submittedAt: string;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}

export interface CertificateRecord {
  id: string;
  tenantId: string;
  courseId: string;
  userId: string;
  verificationCode: string;
  recipientName: string;
  courseTitle: string;
  organizationName: string;
  status: CertificateStatus;
  issuedAt: string;
  revokedAt?: string | null;
  revokeReason?: string | null;
  course?: { id: string; title: string; slug?: string };
  user?: { id: string; firstName: string; lastName: string; email: string };
}

export interface CourseEligibilityResponse {
  eligible: boolean;
  existingCertificate: CertificateRecord | null;
  requirements: {
    eligible: boolean;
    enrolled: boolean;
    totalLessons: number;
    completedLessons: number;
    totalPublishedQuizzes: number;
    passedQuizzes: number;
    totalPublishedAssignments: number;
    passedAssignments: number;
    unmetReasons: string[];
  };
}

export interface PublicCertificateVerification {
  valid: boolean;
  status: CertificateStatus;
  verificationCode: string;
  recipientName: string;
  courseTitle: string;
  organizationName: string;
  issuedAt: string;
  revokedAt?: string | null;
}

// -------------------------------------------------------------
// PHASE 5 TYPES: PORTALS, GUARDIAN, ANALYTICS, NOTIFICATIONS, AI
// -------------------------------------------------------------

export type GuardianLinkStatus = 'PENDING' | 'VERIFIED' | 'REVOKED';

export type NotificationType =
  | 'SYSTEM'
  | 'ENROLLMENT'
  | 'ASSESSMENT_GRADED'
  | 'ASSIGNMENT_DUE'
  | 'CERTIFICATE_ISSUED'
  | 'GUARDIAN_LINK'
  | 'ANNOUNCEMENT';

export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'BOTH';
export type NotificationDeliveryStatus = 'NOT_APPLICABLE' | 'PENDING' | 'SENT' | 'LOGGED_LOCAL' | 'FAILED';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type VideoStatus =
  | 'PENDING_UPLOAD'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'READY'
  | 'ERROR'
  | 'DELETING'
  | 'DELETED';

export interface TeacherCourseSummary {
  id: string;
  title: string;
  status: CourseStatus;
  grade?: { id: string; name: string } | null;
  schoolClass?: { id: string; name: string; section?: string | null; classCode: string } | null;
  subject?: { id: string; name: string; code: string } | null;
  sectionCount: number;
  lessonCount: number;
  quizCount: number;
  assignmentCount: number;
  enrolledCount: number;
  completedCount: number;
  certificatesEarnedCount?: number;
  completionRatePercent: number;
}

export interface TeacherGradingQueueItem {
  submissionId: string;
  assignmentId: string;
  assignmentTitle: string;
  maxScore: number;
  courseId: string;
  courseTitle: string;
  studentName: string;
  studentEmail: string;
  status: SubmissionStatus;
  isLate: boolean;
  submittedAt: string;
}

export interface TeacherStudentProgressItem {
  enrollmentId: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  enrollmentStatus: string;
  completedLessons: number;
  totalLessons: number;
  progressPercent: number;
  enrolledAt: string;
}

export interface TeacherUpcomingDeadline {
  id: string;
  title: string;
  dueDate: string | null;
  course: { id: string; title: string };
}

export interface TeacherRecentVideo {
  id: string;
  title: string;
  status: VideoStatus;
  isReadyToStream: boolean;
  errorMessage?: string | null;
  createdAt: string;
  course?: { id: string; title: string } | null;
}

export interface TeacherAssignedClassSummary {
  id: string;
  name: string;
  section?: string | null;
  classCode: string;
  grade: { id: string; name: string; code?: string | null };
  mySubjects: Array<{ id: string; name: string; code: string }>;
  studentCount: number;
  courseCount: number;
}

export interface TeacherAssignedStudentItem {
  enrollmentId: string;
  studentUserId: string;
  studentName: string;
  studentEmail: string;
  classId: string;
  className: string;
  section?: string | null;
  gradeName: string;
  enrolledAt: string;
}

export interface TeacherOverviewResponse {
  assignedClasses?: TeacherAssignedClassSummary[];
  students?: TeacherAssignedStudentItem[];
  courses: TeacherCourseSummary[];
  gradingQueue: {
    items: TeacherGradingQueueItem[];
    total: number;
    page: number;
    limit: number;
  };
  studentProgress: {
    items: TeacherStudentProgressItem[];
    total: number;
    page: number;
    limit: number;
  };
  upcomingDeadlines: TeacherUpcomingDeadline[];
  recentVideos: TeacherRecentVideo[];
  videoErrorsCount: number;
  certificatesIssuedCount?: number;
  studentsWithCertificatesCount?: number;
}

export interface GuardianLinkRecord {
  id: string;
  tenantId: string;
  guardianUserId: string;
  studentUserId: string;
  relationship: string;
  status: GuardianLinkStatus;
  consentGranted: boolean;
  consentGrantedAt?: string | null;
  verifiedByUserId?: string | null;
  verifiedAt?: string | null;
  revokedAt?: string | null;
  canViewProgress: boolean;
  canViewReleasedGrades: boolean;
  canViewCertificates: boolean;
  notes?: string | null;
  createdAt: string;
  guardian?: { id: string; firstName: string; lastName: string; email: string };
  student?: { id: string; firstName: string; lastName: string; email: string };
  verifiedBy?: { id: string; firstName: string; lastName: string } | null;
}

export interface GuardianStudentListItem {
  linkId: string;
  studentId: string;
  firstName: string;
  lastName: string;
  gradeName: string | null;
  relationship: string;
  permissions: {
    canViewProgress: boolean;
    canViewReleasedGrades: boolean;
    canViewCertificates: boolean;
  };
  enrolledCoursesCount: number;
  certificatesCount: number;
}

export interface GuardianStudentSummary {
  student: {
    id: string;
    firstName: string;
    lastName: string;
    gradeName: string | null;
  };
  relationship: string;
  permissions: {
    canViewProgress: boolean;
    canViewReleasedGrades: boolean;
    canViewCertificates: boolean;
  };
  courseProgress: Array<{
    courseId: string;
    courseTitle: string;
    enrollmentStatus: string;
    completedLessons: number;
    totalLessons: number;
    progressPercent: number;
  }>;
  releasedQuizResults: Array<{
    quizTitle: string;
    courseTitle: string;
    attemptNumber: number;
    scorePercent: number | null;
    passed: boolean | null;
    submittedAt: string | null;
  }>;
  releasedAssignmentGrades: Array<{
    assignmentTitle: string;
    courseTitle: string;
    score: number | null;
    maxScore: number;
    feedback: string | null;
    gradedAt: string | null;
  }>;
  certificates: Array<{
    verificationCode: string;
    courseTitle: string;
    issuedAt: string;
  }>;
}

export interface AnalyticsOverviewResponse {
  tenantId: string;
  tenantName: string;
  timezone: string;
  generatedAt: string;
  membersSummary: {
    active: number;
    inactive: number;
    byRole: Record<string, number>;
  };
  coursesSummary: {
    total: number;
    published: number;
    draft: number;
    archived: number;
  };
  enrollmentsSummary: {
    totalActiveOrCompleted: number;
    active: number;
    completed: number;
    cancelled: number;
    completionRatePercent: number;
  };
  lessonProgressSummary: {
    completedEvents: number;
    inProgressEvents: number;
  };
  assessmentsSummary: {
    publishedQuizzes: number;
    gradedQuizAttempts: number;
    passedQuizAttempts: number;
    averageQuizScorePercent: number | null;
    publishedAssignments: number;
    totalAssignmentSubmissions: number;
    gradedAssignments: number;
    averageAssignmentScore: number | null;
  };
  certificatesIssuedCount: number;
  aiUsageSummary: {
    totalRequests: number;
    unconfiguredRequests: number;
    totalTokensLogged: number;
  };
}

export interface CourseAnalyticsRow {
  courseId: string;
  title: string;
  status: CourseStatus;
  gradeName: string;
  enrolledCount: number;
  completedCount: number;
  completionRatePercent: number;
  avgQuizScorePercent: number | null;
  pendingGradingCount: number;
  certificatesCount: number;
}

export interface StudentAnalyticsRow {
  userId: string;
  studentName: string;
  email: string;
  gradeName: string;
  isActive: boolean;
  enrolledCourses: number;
  completedCourses: number;
  completedLessons: number;
  avgQuizScorePercent: number | null;
  certificatesEarned: number;
}

export interface PlatformOverviewResponse {
  totalTenants: number;
  activeTenants: number;
  inactiveTenants: number;
  totalUsers: number;
  totalCourses: number;
  totalEnrollments: number;
  totalCertificates: number;
  totalAuditEvents: number;
  generatedAt: string;
}

export interface PlatformTenantItem {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  memberCount: number;
  courseCount: number;
  subscriptionStatus: string | null;
  planName: string | null;
}

export interface NotificationRecord {
  id: string;
  tenantId: string;
  userId: string;
  type: NotificationType;
  channel: NotificationChannel;
  title: string;
  message: string;
  linkUrl?: string | null;
  dedupeKey?: string | null;
  isRead: boolean;
  readAt?: string | null;
  emailDeliveryStatus: NotificationDeliveryStatus;
  emailError?: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
  tenantId: string;
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  assessmentAlerts: boolean;
  certificateAlerts: boolean;
  updatedAt?: string;
}

export interface AiTutorStatusResponse {
  configured: boolean;
  provider: string;
  model: string | null;
  statusMessage: string;
  enabledForTenant: boolean;
  quota: {
    userUsedToday: number;
    dailyUserLimit: number;
    tenantUsedToday: number;
    dailyTenantLimit: number;
  };
}

export interface AiMessageRecord {
  id: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM';
  content: string;
  isUnconfiguredFallback: boolean;
  createdAt: string;
}

export interface AiConversationRecord {
  id: string;
  tenantId: string;
  userId: string;
  courseId?: string | null;
  lessonId?: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  course?: { id: string; title: string } | null;
  lesson?: { id: string; title: string } | null;
  _count?: { messages: number };
  messages?: AiMessageRecord[];
}

export interface AiChatResponse {
  conversationId: string;
  message: AiMessageRecord;
  reply: string;
  provider: string;
  model: string | null;
  usage: {
    promptTokens?: number | null;
    completionTokens?: number | null;
    totalTokens?: number | null;
  } | null;
  aiGenerated: boolean;
}
