import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  FileText,
  Lock,
  Pencil,
  PlayCircle,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ConfirmDeleteModal,
  EditCourseModal,
  LessonEditorModal,
  LessonItem,
  performDeleteLesson,
  performDeleteSection,
  SectionEditorModal,
  SectionItem,
} from '../../components/courses/CourseEditorModals';
import { CourseStudentAssignModal } from '../../components/courses/CourseStudentAssignModal';
import { CourseTeacherAssignModal } from '../../components/courses/CourseTeacherAssignModal';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  getCourseCertificateEligibility,
  issueCourseCertificate,
  listAssignments,
  listCodingExercises,
  listQuizzes,
} from '../../services/assessmentApi';
import {
  CourseDetailResponse,
  CourseProgressSummary,
  enrollCourse,
  getCourseDetail,
  getCourseProgress,
} from '../../services/learningApi';
import {
  AssignmentItem,
  CodingExerciseItem,
  CourseEligibilityResponse,
  QuizSummary,
} from '../../types';

export const CourseDetailPage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [course, setCourse] = useState<CourseDetailResponse | null>(null);
  const [progress, setProgress] = useState<CourseProgressSummary | null>(null);
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [codingLabs, setCodingLabs] = useState<CodingExerciseItem[]>([]);
  const [eligibility, setEligibility] = useState<CourseEligibilityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [issuingCert, setIssuingCert] = useState(false);
  const [assignTeachersOpen, setAssignTeachersOpen] = useState(false);
  const [assignStudentsOpen, setAssignStudentsOpen] = useState(false);
  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [sectionModalState, setSectionModalState] = useState<{
    open: boolean;
    section: SectionItem | null;
  }>({ open: false, section: null });
  const [lessonModalState, setLessonModalState] = useState<{
    open: boolean;
    sectionId: string;
    sectionTitle: string;
    lesson: LessonItem | null;
    defaultOrderIndex: number;
  }>({ open: false, sectionId: '', sectionTitle: '', lesson: null, defaultOrderIndex: 1 });
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'section'; id: string; title: string }
    | { kind: 'lesson'; id: string; title: string }
    | null
  >(null);

  const role = activeTenant?.role;
  const isOwnerOrAdmin = role === 'TENANT_OWNER' || role === 'TENANT_ADMIN';
  const isStaff = isOwnerOrAdmin || role === 'TEACHER';

  const loadCourseData = useCallback(async () => {
    if (!courseId || !activeTenant) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [courseData, progData, quizList, assignmentList, codingResp, certEligibility] =
        await Promise.all([
          getCourseDetail(courseId),
          getCourseProgress(activeTenant.id, courseId),
          listQuizzes(courseId),
          listAssignments(courseId),
          listCodingExercises(courseId),
          getCourseCertificateEligibility(courseId),
        ]);
      setCourse(courseData);
      setProgress(progData);
      setQuizzes(quizList);
      setAssignments(assignmentList);
      setCodingLabs(codingResp.exercises);
      setEligibility(certEligibility);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load course');
    } finally {
      setLoading(false);
    }
  }, [courseId, activeTenant]);

  useEffect(() => {
    void loadCourseData();
  }, [loadCourseData]);

  const handleEnroll = async () => {
    if (!courseId || !activeTenant) return;
    setEnrolling(true);
    try {
      await enrollCourse(activeTenant.id, courseId);
      success('Enrolled in course');
      await loadCourseData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to enroll');
    } finally {
      setEnrolling(false);
    }
  };

  const handleIssueCertificate = async () => {
    if (!courseId) return;
    setIssuingCert(true);
    try {
      const res = await issueCourseCertificate(courseId);
      success(
        res.idempotentReplay
          ? 'Certificate already issued'
          : `Certificate issued! Code: ${res.certificate.verificationCode}`
      );
      await loadCourseData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to issue certificate');
    } finally {
      setIssuingCert(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (errorMsg || !course) {
    return (
      <ErrorState
        title="Course Unavailable"
        message={errorMsg || 'Course could not be loaded.'}
        onRetry={loadCourseData}
      />
    );
  }

  const completedSet = new Set(progress?.completedLessonIds || []);

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Courses', href: '/catalog' },
          { label: course.title },
        ]}
      />

      {/* Course Header */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={course.status === 'PUBLISHED' ? 'green' : 'yellow'}>
                {course.status}
              </Badge>
              {course.grade && <Badge variant="blue">{course.grade.name}</Badge>}
              {course.schoolClass && <Badge variant="gray">{course.schoolClass.name}</Badge>}
              {course.subject && (
                <Badge variant="teal">
                  {course.subject.name} ({course.subject.code})
                </Badge>
              )}
              {!course.subject && course.category && <Badge variant="gray">{course.category}</Badge>}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{course.title}</h1>
            <p className="text-sm text-slate-600 max-w-3xl">
              {course.description || course.summary}
            </p>
            {course.teachers && course.teachers.length > 0 && (
              <p className="text-xs text-slate-500">
                <strong>Assigned Teachers:</strong>{' '}
                {course.teachers.map((t) => `${t.firstName} ${t.lastName}`).join(', ')}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 min-w-[220px]">
            {isStaff && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditCourseOpen(true)}>
                  <Pencil className="h-3.5 w-3.5 mr-1.5" /> Edit Course
                </Button>
                {isOwnerOrAdmin && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setAssignTeachersOpen(true)}>
                      <Users className="h-3.5 w-3.5 mr-1.5" /> Assign Teachers
                    </Button>
                    <Button size="sm" variant="green" onClick={() => setAssignStudentsOpen(true)}>
                      <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Assign Students (
                      {course.enrolledCount ?? 0})
                    </Button>
                  </>
                )}
              </div>
            )}
            {!isStaff ? (
              progress?.enrolled ? (
                <div className="w-full space-y-1.5">
                  <div className="flex justify-between text-xs font-medium text-slate-600">
                    <span>Course Progress</span>
                    <span>
                      {progress.completedLessons}/{progress.totalLessons} lessons ({progress.percentWatched}%)
                    </span>
                  </div>
                  <ProgressBar percent={progress.percentWatched} />
                </div>
              ) : (
                <Button onClick={handleEnroll} isLoading={enrolling}>
                  Enroll in Course
                </Button>
              )
            ) : null}
            {progress?.nextLessonId && (
              <Link to={`/lessons/${progress.nextLessonId}`}>
                <Button variant="green" size="sm" className="w-full">
                  <PlayCircle className="h-4 w-4 mr-1.5" />
                  Continue Lesson
                </Button>
              </Link>
            )}
            {(course.slug.includes('computer-it') ||
              (course.grade?.code === 'G5' && course.subject?.code === 'CS-IT')) && (
              <Link to={`/class5/${course.id}`}>
                <Button
                  size="sm"
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  <Sparkles className="h-4 w-4 mr-1.5" />
                  Open Class 5 Interactive Studio
                </Button>
              </Link>
            )}
          </div>
        </div>
      </Card>

      {/* Curriculum Modules */}
      <Card
        title="Curriculum & Lessons"
        subtitle="Complete all lessons to unlock course completion"
        action={
          isStaff ? (
            <Button
              size="sm"
              variant="green"
              onClick={() => setSectionModalState({ open: true, section: null })}
            >
              <Plus className="h-3.5 w-3.5 mr-1.5" /> Add Section
            </Button>
          ) : undefined
        }
      >
        {course.sections.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-7 w-7" />}
            title="No lessons added yet"
            description={
              isStaff
                ? 'Add a section/module to start building lessons for this course.'
                : 'Your instructor has not added lessons to this course yet.'
            }
            actionLabel={isStaff ? 'Add Section' : undefined}
            onAction={
              isStaff ? () => setSectionModalState({ open: true, section: null }) : undefined
            }
          />
        ) : (
          <div className="space-y-5">
            {course.sections.map((section) => (
              <div key={section.id} className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-slate-900 text-sm">{section.title}</h4>
                    {section.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{section.description}</p>
                    )}
                  </div>
                  {isStaff && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setLessonModalState({
                            open: true,
                            sectionId: section.id,
                            sectionTitle: section.title,
                            lesson: null,
                            defaultOrderIndex: section.lessons.length + 1,
                          })
                        }
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" /> Add Lesson
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Edit section"
                        aria-label={`Edit section ${section.title}`}
                        onClick={() => setSectionModalState({ open: true, section })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50"
                        title="Delete section"
                        aria-label={`Delete section ${section.title}`}
                        onClick={() =>
                          setDeleteTarget({
                            kind: 'section',
                            id: section.id,
                            title: section.title,
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
                {section.lessons.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-slate-500 italic">
                    No lessons in this section yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {section.lessons.map((lesson) => {
                      const isDone = completedSet.has(lesson.id);
                      return (
                        <li
                          key={lesson.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50/70"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isDone ? (
                              <CheckCircle2 className="h-5 w-5 text-brandGreen-600 flex-shrink-0" />
                            ) : (
                              <PlayCircle className="h-5 w-5 text-slate-400 flex-shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">
                                {lesson.title}
                              </p>
                              <p className="text-xs text-slate-500">
                                {lesson.type}
                                {lesson.externalVideoUrl ? ' • Video link attached' : ''}
                                {lesson.resources && lesson.resources.length > 0
                                  ? ` • ${lesson.resources.length} file${lesson.resources.length === 1 ? '' : 's'}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {isStaff && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  title="Edit lesson"
                                  aria-label={`Edit lesson ${lesson.title}`}
                                  onClick={() =>
                                    setLessonModalState({
                                      open: true,
                                      sectionId: section.id,
                                      sectionTitle: section.title,
                                      lesson,
                                      defaultOrderIndex: lesson.orderIndex,
                                    })
                                  }
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-red-600 hover:bg-red-50"
                                  title="Delete lesson"
                                  aria-label={`Delete lesson ${lesson.title}`}
                                  onClick={() =>
                                    setDeleteTarget({
                                      kind: 'lesson',
                                      id: lesson.id,
                                      title: lesson.title,
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                            <Link to={`/lessons/${lesson.id}`}>
                              <Button size="sm" variant={isDone ? 'outline' : 'primary'}>
                                {isDone ? 'Review' : 'Open Lesson'}
                              </Button>
                            </Link>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Assessments & Labs Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Quizzes" subtitle="Server-graded knowledge checks">
          {quizzes.length === 0 ? (
            <p className="text-sm text-slate-500">No published quizzes for this course.</p>
          ) : (
            <ul className="space-y-3">
              {quizzes.map((q) => (
                <li key={q.id} className="p-3 rounded-lg border border-slate-200 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{q.title}</span>
                    {q.myPassed && <Badge variant="green" size="sm">Passed</Badge>}
                  </div>
                  <p className="text-xs text-slate-500">
                    {q.questionCount} questions • Attempts: {q.myAttemptCount}/{q.maxAttempts}
                  </p>
                  <Link to={`/quizzes/${q.id}`}>
                    <Button size="sm" variant="outline" className="w-full mt-1">
                      <ClipboardCheck className="h-4 w-4 mr-1.5" /> Open Quiz
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Practical Assignments" subtitle="Documents, spreadsheets & projects">
          {assignments.length === 0 ? (
            <p className="text-sm text-slate-500">No published assignments for this course.</p>
          ) : (
            <ul className="space-y-3">
              {assignments.map((a) => (
                <li key={a.id} className="p-3 rounded-lg border border-slate-200 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{a.title}</span>
                    <Badge variant="blue" size="sm">{a.practicalType}</Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    Max {a.maxScore} pts •{' '}
                    {a.mySubmission ? `Status: ${a.mySubmission.status}` : 'Not submitted'}
                  </p>
                  <Link to={`/assignments/${a.id}`}>
                    <Button size="sm" variant="outline" className="w-full mt-1">
                      <FileText className="h-4 w-4 mr-1.5" /> Open Assignment
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Coding Labs" subtitle="Starter code & safe submission history">
          {codingLabs.length === 0 ? (
            <p className="text-sm text-slate-500">No published coding labs for this course.</p>
          ) : (
            <ul className="space-y-3">
              {codingLabs.map((ex) => (
                <li key={ex.id} className="p-3 rounded-lg border border-slate-200 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{ex.title}</span>
                    <Badge variant="teal" size="sm">{ex.language}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 line-clamp-2">{ex.description}</p>
                  <Link to={`/coding-labs/${ex.id}`}>
                    <Button size="sm" variant="outline" className="w-full mt-1">
                      <Code2 className="h-4 w-4 mr-1.5" /> Open Coding Lab
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Certificate Eligibility Card */}
      <Card
        title="Course Completion & Certificate"
        subtitle="Issued strictly upon verified server-side completion"
        className="bg-white"
      >
        {eligibility?.existingCertificate ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-brandGreen-50 border border-brandGreen-200">
            <div className="flex items-center gap-3">
              <Award className="h-8 w-8 text-brandGreen-600 flex-shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Certificate Issued ({eligibility.existingCertificate.status})
                </p>
                <p className="text-xs text-slate-600">
                  Verification Code:{' '}
                  <code className="font-mono font-semibold">
                    {eligibility.existingCertificate.verificationCode}
                  </code>
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Link to={`/verify-certificate/${eligibility.existingCertificate.verificationCode}`}>
                <Button size="sm" variant="outline">Verify Publicly</Button>
              </Link>
              <Link to="/certificates">
                <Button size="sm" variant="green">View My Certificates</Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Lessons:</span>{' '}
                  <strong>
                    {eligibility?.requirements.completedLessons ?? 0}/
                    {eligibility?.requirements.totalLessons ?? 0}
                  </strong>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Quizzes Passed:</span>{' '}
                  <strong>
                    {eligibility?.requirements.passedQuizzes ?? 0}/
                    {eligibility?.requirements.totalPublishedQuizzes ?? 0}
                  </strong>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Assignments Passed:</span>{' '}
                  <strong>
                    {eligibility?.requirements.passedAssignments ?? 0}/
                    {eligibility?.requirements.totalPublishedAssignments ?? 0}
                  </strong>
                </div>
              </div>
              {eligibility && !eligibility.eligible && eligibility.requirements.unmetReasons.length > 0 && (
                <ul className="text-xs text-amber-700 list-disc pl-5 space-y-0.5">
                  {eligibility.requirements.unmetReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>
            <Button
              onClick={handleIssueCertificate}
              disabled={!eligibility?.eligible}
              isLoading={issuingCert}
              variant={eligibility?.eligible ? 'green' : 'secondary'}
            >
              {eligibility?.eligible ? (
                <>
                  <Award className="h-4 w-4 mr-1.5" /> Claim Certificate
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 mr-1.5" /> Requirements Incomplete
                </>
              )}
            </Button>
          </div>
        )}
      </Card>

      {activeTenant && (
        <>
          <EditCourseModal
            isOpen={editCourseOpen}
            onClose={() => setEditCourseOpen(false)}
            tenantId={activeTenant.id}
            isOwnerOrAdmin={isOwnerOrAdmin}
            course={course}
            onUpdated={loadCourseData}
            onDeleted={() => navigate('/catalog')}
          />
          <SectionEditorModal
            isOpen={sectionModalState.open}
            onClose={() => setSectionModalState({ open: false, section: null })}
            courseId={course.id}
            section={sectionModalState.section}
            defaultOrderIndex={course.sections.length + 1}
            onSaved={loadCourseData}
          />
          <LessonEditorModal
            isOpen={lessonModalState.open}
            onClose={() => setLessonModalState((prev) => ({ ...prev, open: false }))}
            sectionId={lessonModalState.sectionId}
            sectionTitle={lessonModalState.sectionTitle}
            lesson={lessonModalState.lesson}
            defaultOrderIndex={lessonModalState.defaultOrderIndex}
            quizzes={quizzes}
            assignments={assignments}
            codingLabs={codingLabs}
            onSaved={loadCourseData}
          />
          <ConfirmDeleteModal
            isOpen={Boolean(deleteTarget)}
            title={
              deleteTarget?.kind === 'section' ? 'Delete Section' : 'Delete Lesson'
            }
            description={
              deleteTarget?.kind === 'section'
                ? `Delete "${deleteTarget.title}" and all lessons inside it?`
                : `Delete "${deleteTarget?.title ?? ''}"?`
            }
            onClose={() => setDeleteTarget(null)}
            onConfirm={async () => {
              if (!deleteTarget) return;
              if (deleteTarget.kind === 'section') {
                await performDeleteSection(deleteTarget.id, loadCourseData, success, showError);
              } else {
                await performDeleteLesson(deleteTarget.id, loadCourseData, success, showError);
              }
            }}
          />
          <CourseTeacherAssignModal
            isOpen={assignTeachersOpen}
            onClose={() => setAssignTeachersOpen(false)}
            tenantId={activeTenant.id}
            course={course}
            onUpdated={loadCourseData}
          />
          <CourseStudentAssignModal
            isOpen={assignStudentsOpen}
            onClose={() => setAssignStudentsOpen(false)}
            tenantId={activeTenant.id}
            course={course}
            onUpdated={loadCourseData}
          />
        </>
      )}
    </div>
  );
};
