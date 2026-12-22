import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Megaphone,
  Users,
  Video,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { Pagination } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { gradeAssignmentSubmission } from '../../services/assessmentApi';
import { getTeacherOverview, sendAnnouncement } from '../../services/phase5Api';
import {
  GradeLevel,
  NotificationChannel,
  TeacherGradingQueueItem,
  TeacherOverviewResponse,
} from '../../types';

export const TeacherPortalPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [overview, setOverview] = useState<TeacherOverviewResponse | null>(null);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [page, setPage] = useState(1);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Quick grading modal state
  const [gradingItem, setGradingItem] = useState<TeacherGradingQueueItem | null>(null);
  const [gradeScore, setGradeScore] = useState('');
  const [gradeFeedback, setGradeFeedback] = useState('');
  const [gradeStatus, setGradeStatus] = useState<'GRADED' | 'RETURNED'>('GRADED');
  const [isGrading, setIsGrading] = useState(false);

  // Announcement modal state
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMessage, setAnnounceMessage] = useState('');
  const [announceChannel, setAnnounceChannel] = useState<NotificationChannel>('IN_APP');
  const [announceCourseId, setAnnounceCourseId] = useState('');
  const [announceGradeId, setAnnounceGradeId] = useState('');
  const [isSendingAnnouncement, setIsSendingAnnouncement] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [portalData, gradesData] = await Promise.all([
        getTeacherOverview({
          page,
          limit: 10,
          classId: selectedClassId || undefined,
          mineOnly,
        }),
        api
          .get<{ grades?: GradeLevel[] } | GradeLevel[]>(`/tenants/${activeTenant.id}/grades`)
          .catch(() => []),
      ]);
      setOverview(portalData);
      if (Array.isArray(gradesData)) {
        setGrades(gradesData);
      } else if (gradesData && Array.isArray(gradesData.grades)) {
        setGrades(gradesData.grades);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Teacher Portal');
    } finally {
      setIsLoading(false);
    }
  }, [activeTenant, page, selectedClassId, mineOnly]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openGradeModal = (item: TeacherGradingQueueItem) => {
    setGradingItem(item);
    setGradeScore(String(item.maxScore));
    setGradeFeedback('');
    setGradeStatus('GRADED');
  };

  const handleGradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingItem) return;
    const numericScore = Number(gradeScore);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > gradingItem.maxScore) {
      showError(`Score must be between 0 and ${gradingItem.maxScore}`);
      return;
    }
    setIsGrading(true);
    try {
      await gradeAssignmentSubmission(gradingItem.assignmentId, gradingItem.submissionId, {
        score: numericScore,
        feedback: gradeFeedback.trim() || undefined,
        status: gradeStatus,
      });
      success(`Graded ${gradingItem.studentName}'s submission`);
      setGradingItem(null);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to submit grade');
    } finally {
      setIsGrading(false);
    }
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announceTitle.trim() || !announceMessage.trim()) {
      showError('Title and message are required');
      return;
    }
    setIsSendingAnnouncement(true);
    try {
      const res = await sendAnnouncement({
        title: announceTitle.trim(),
        message: announceMessage.trim(),
        channel: announceChannel,
        courseId: announceCourseId || undefined,
        gradeId: announceGradeId || undefined,
      });
      success(`Announcement sent to ${res.createdCount} member(s)`);
      setAnnounceOpen(false);
      setAnnounceTitle('');
      setAnnounceMessage('');
      setAnnounceCourseId('');
      setAnnounceGradeId('');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to send announcement');
    } finally {
      setIsSendingAnnouncement(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError || !overview) {
    return (
      <ErrorState
        title="Unable to load Teacher Portal"
        message={loadError || 'Teacher overview is unavailable.'}
        onRetry={loadData}
      />
    );
  }

  const totalProgressPages = Math.max(
    1,
    Math.ceil(overview.studentProgress.total / overview.studentProgress.limit)
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Teacher Portal</h1>
          <p className="mt-1 text-sm text-slate-600">
            Strictly scoped to your assigned classrooms and subjects in{' '}
            <span className="font-medium text-slate-900">{activeTenant?.name}</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {overview.assignedClasses && overview.assignedClasses.length > 0 && (
            <div className="w-56">
              <Select
                value={selectedClassId}
                onChange={(e) => {
                  setPage(1);
                  setSelectedClassId(e.target.value);
                }}
                options={[
                  { value: '', label: 'All My Assigned Classes' },
                  ...overview.assignedClasses.map((c) => ({
                    value: c.id,
                    label: `${c.name}${c.section ? ` (${c.section})` : ''}`,
                  })),
                ]}
              />
            </div>
          )}
          <Button
            variant={mineOnly ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setPage(1);
              setMineOnly((prev) => !prev);
            }}
          >
            {mineOnly ? 'Showing Authored by Me' : 'Filter Authored by Me'}
          </Button>
          <Button size="sm" onClick={() => setAnnounceOpen(true)}>
            <Megaphone className="mr-2 h-4 w-4" />
            Send Announcement
          </Button>
        </div>
      </div>

      {/* Assigned Classes & Subjects Banner */}
      {overview.assignedClasses && overview.assignedClasses.length > 0 && (
        <Card
          title="My Assigned Classes & Subjects"
          subtitle="You only view students, courses, and submissions belonging to these assigned classes/subjects"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {overview.assignedClasses.map((cls) => (
              <div
                key={cls.id}
                className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 text-sm">{cls.name}</span>
                  <Badge variant="blue" size="sm">{cls.grade.name}</Badge>
                </div>
                <div className="flex flex-wrap gap-1">
                  {cls.mySubjects.map((s) => (
                    <Badge key={s.id} variant="green" size="sm">
                      {s.name}
                    </Badge>
                  ))}
                </div>
                <div className="text-xs text-slate-500">
                  {cls.studentCount} students · Code: <span className="font-mono">{cls.classCode}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Scoped Courses</p>
              <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">{overview.courses.length}</p>
            </div>
            <div className="rounded-xl bg-brandBlue-50/90 border border-brandBlue-200/70 p-2.5 text-brandBlue-600">
              <BookOpen className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Pending Grading</p>
              <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">{overview.gradingQueue.total}</p>
            </div>
            <div className="rounded-xl bg-amber-50/90 border border-amber-200/70 p-2.5 text-amber-600">
              <ClipboardCheck className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Active Enrollments</p>
              <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">{overview.studentProgress.total}</p>
            </div>
            <div className="rounded-xl bg-brandGreen-50/90 border border-brandGreen-200/70 p-2.5 text-brandGreen-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Link to="/certificates" className="block">
          <Card variant="interactive" className="h-full">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Certificates Earned</p>
                <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">
                  {overview.studentsWithCertificatesCount ?? 0}
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  {overview.certificatesIssuedCount ?? 0} total issued
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/90 border border-emerald-200/70 p-2.5 text-emerald-600">
                <Award className="h-5 w-5" />
              </div>
            </div>
          </Card>
        </Link>
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Video Upload Issues</p>
              <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">{overview.videoErrorsCount}</p>
            </div>
            <div
              className={`rounded-xl p-2.5 border ${
                overview.videoErrorsCount > 0 ? 'bg-red-50/90 border-red-200/70 text-red-600' : 'bg-brandTeal-50/90 border-brandTeal-200/70 text-brandTeal-600'
              }`}
            >
              <Video className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {overview.videoErrorsCount > 0 && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
          <span>
            {overview.videoErrorsCount} video upload(s) reported processing errors. Review the Recent Video Assets panel
            below or re-upload inside the affected course.
          </span>
        </div>
      )}

      {/* Pending Assignment Grading Queue */}
      <Card
        title="Assignment Grading Queue"
        subtitle="Submissions waiting for teacher score and feedback"
      >
        {overview.gradingQueue.items.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
            title="All caught up"
            description="There are no ungraded practical assignment submissions in your courses right now."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="pb-3 pr-4">Student</th>
                  <th className="pb-3 pr-4">Assignment & Course</th>
                  <th className="pb-3 pr-4">Submitted</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.gradingQueue.items.map((item) => (
                  <tr key={item.submissionId}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900">{item.studentName}</div>
                      <div className="text-xs text-slate-500">{item.studentEmail}</div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900">{item.assignmentTitle}</div>
                      <div className="text-xs text-slate-500">{item.courseTitle}</div>
                    </td>
                    <td className="py-3 pr-4 text-slate-600">
                      {new Date(item.submittedAt).toLocaleString()}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={item.status === 'RESUBMITTED' ? 'blue' : 'yellow'} size="sm">
                          {item.status}
                        </Badge>
                        {item.isLate && (
                          <Badge variant="red" size="sm">
                            Late
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 text-right space-x-2">
                      <Button variant="outline" size="sm" onClick={() => openGradeModal(item)}>
                        Quick Grade
                      </Button>
                      <Link
                        to={`/assignments/${item.assignmentId}`}
                        className="inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
                      >
                        Full View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Course Overview */}
      <Card
        title="Course Overview"
        subtitle="Enrollment volume and completion rate by course"
      >
        {overview.courses.length === 0 ? (
          <EmptyState
            title="No courses found"
            description="Create or publish a course from the Courses catalog to see teacher metrics here."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {overview.courses.map((course) => (
              <div
                key={course.id}
                className="rounded-xl border border-slate-200 p-4 hover:border-brand-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link
                      to={`/courses/${course.id}`}
                      className="font-semibold text-slate-900 hover:text-brand-600"
                    >
                      {course.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Badge variant={course.status === 'PUBLISHED' ? 'green' : 'gray'} size="sm">
                        {course.status}
                      </Badge>
                      <span>{course.grade ? course.grade.name : 'All Grades'}</span>
                      <span>
                        {course.lessonCount} lessons · {course.quizCount} quizzes · {course.assignmentCount}{' '}
                        assignments
                      </span>
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-600">
                    <div className="font-semibold text-slate-900">{course.enrolledCount} enrolled</div>
                    <div>{course.completedCount} completed</div>
                    <div className="text-emerald-700 font-medium">
                      {course.certificatesEarnedCount ?? 0} certified
                    </div>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs text-slate-600">
                    <span>Completion Rate</span>
                    <span className="font-medium">{course.completionRatePercent}%</span>
                  </div>
                  <ProgressBar percent={course.completionRatePercent} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Student Progress */}
      <Card
        title="Student Progress"
        subtitle="Real-time PostgreSQL lesson completion progress for enrolled learners"
      >
        {overview.studentProgress.items.length === 0 ? (
          <EmptyState
            title="No active enrollments"
            description="Students enrolled in your scoped courses will appear here once enrolled."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="pb-3 pr-4">Student</th>
                    <th className="pb-3 pr-4">Course</th>
                    <th className="pb-3 pr-4">Lessons</th>
                    <th className="pb-3 pr-4">Progress</th>
                    <th className="pb-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.studentProgress.items.map((row) => (
                    <tr key={row.enrollmentId}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{row.studentName}</div>
                        <div className="text-xs text-slate-500">{row.studentEmail}</div>
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{row.courseTitle}</td>
                      <td className="py-3 pr-4 text-slate-600">
                        {row.completedLessons} / {row.totalLessons}
                      </td>
                      <td className="py-3 pr-4 w-44">
                        <div className="flex items-center gap-2">
                          <ProgressBar percent={row.progressPercent} />
                          <span className="text-xs font-medium text-slate-700 w-10 text-right">
                            {row.progressPercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3">
                        <Badge
                          variant={row.enrollmentStatus === 'COMPLETED' ? 'green' : 'blue'}
                          size="sm"
                        >
                          {row.enrollmentStatus}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4">
              <Pagination
                currentPage={overview.studentProgress.page}
                totalPages={totalProgressPages}
                totalItems={overview.studentProgress.total}
                onPageChange={setPage}
              />
            </div>
          </>
        )}
      </Card>

      {/* Bottom 2 columns: Deadlines + Recent Video Uploads */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Upcoming Assignment Deadlines">
          {overview.upcomingDeadlines.length === 0 ? (
            <p className="text-sm text-slate-500">No upcoming published assignment deadlines.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {overview.upcomingDeadlines.map((d) => (
                <li key={d.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <Link
                      to={`/assignments/${d.id}`}
                      className="font-medium text-slate-900 hover:text-brand-600"
                    >
                      {d.title}
                    </Link>
                    <p className="text-xs text-slate-500">{d.course.title}</p>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-slate-600">
                    <CalendarClock className="h-4 w-4 text-slate-400" />
                    {d.dueDate ? new Date(d.dueDate).toLocaleDateString() : 'No due date'}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Recent Video Assets">
          {overview.recentVideos.length === 0 ? (
            <p className="text-sm text-slate-500">No uploaded video assets recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {overview.recentVideos.map((v) => (
                <li key={v.id} className="flex items-start justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium text-slate-900">{v.title}</div>
                    <div className="text-xs text-slate-500">
                      {v.course ? v.course.title : 'Unlinked media'} ·{' '}
                      {new Date(v.createdAt).toLocaleDateString()}
                    </div>
                    {v.errorMessage && (
                      <p className="mt-1 text-xs text-red-600">{v.errorMessage}</p>
                    )}
                  </div>
                  <Badge
                    variant={
                      v.status === 'READY'
                        ? 'green'
                        : v.status === 'ERROR'
                        ? 'red'
                        : 'yellow'
                    }
                    size="sm"
                  >
                    {v.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Quick Grade Modal */}
      <Modal
        isOpen={Boolean(gradingItem)}
        onClose={() => setGradingItem(null)}
        title={gradingItem ? `Grade: ${gradingItem.assignmentTitle}` : 'Grade Assignment'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setGradingItem(null)}>
              Cancel
            </Button>
            <Button onClick={handleGradeSubmit} isLoading={isGrading}>
              Save Grade
            </Button>
          </div>
        }
      >
        {gradingItem && (
          <form onSubmit={handleGradeSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">
              Student: <span className="font-semibold text-slate-900">{gradingItem.studentName}</span> (Max score:{' '}
              {gradingItem.maxScore})
            </p>
            <Input
              label={`Score (0 – ${gradingItem.maxScore})`}
              type="number"
              step="0.5"
              min={0}
              max={gradingItem.maxScore}
              value={gradeScore}
              onChange={(e) => setGradeScore(e.target.value)}
              required
            />
            <Select
              label="Submission Outcome"
              value={gradeStatus}
              onChange={(e) => setGradeStatus(e.target.value as 'GRADED' | 'RETURNED')}
              options={[
                { value: 'GRADED', label: 'GRADED (Release Grade)' },
                { value: 'RETURNED', label: 'RETURNED (Request Revision)' },
              ]}
            />
            <div>
              <label htmlFor="quick-grade-feedback" className="block text-sm font-medium text-slate-700 mb-1">
                Feedback (optional)
              </label>
              <textarea
                id="quick-grade-feedback"
                rows={3}
                value={gradeFeedback}
                onChange={(e) => setGradeFeedback(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="Share constructive feedback..."
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Announcement Modal */}
      <Modal
        isOpen={announceOpen}
        onClose={() => setAnnounceOpen(false)}
        title="Send Tenant Announcement"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAnnounceOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSendAnnouncement} isLoading={isSendingAnnouncement}>
              Send Announcement
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSendAnnouncement} className="space-y-4">
          <Input
            label="Announcement Title"
            value={announceTitle}
            onChange={(e) => setAnnounceTitle(e.target.value)}
            placeholder="e.g., Class 5 Practical Lab Reminder"
            required
          />
          <div>
            <label htmlFor="announce-msg" className="block text-sm font-medium text-slate-700 mb-1">
              Message
            </label>
            <textarea
              id="announce-msg"
              rows={3}
              value={announceMessage}
              onChange={(e) => setAnnounceMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
              placeholder="Write the message for students in your organization..."
              required
            />
          </div>
          <Select
            label="Delivery Channel"
            value={announceChannel}
            onChange={(e) => setAnnounceChannel(e.target.value as NotificationChannel)}
            options={[
              { value: 'IN_APP', label: 'In-App Notification Only' },
              { value: 'BOTH', label: 'In-App + Email Adapter' },
              { value: 'EMAIL', label: 'Email Adapter Only' },
            ]}
          />
          <Select
            label="Target Course (optional)"
            value={announceCourseId}
            onChange={(e) => setAnnounceCourseId(e.target.value)}
            options={[
              { value: '', label: 'All or Grade-filtered Members' },
              ...overview.courses.map((c) => ({ value: c.id, label: c.title })),
            ]}
          />
          {!announceCourseId && grades.length > 0 && (
            <Select
              label="Target Grade Level (optional)"
              value={announceGradeId}
              onChange={(e) => setAnnounceGradeId(e.target.value)}
              options={[
                { value: '', label: 'Entire Organization' },
                ...grades.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
          )}
        </form>
      </Modal>
    </div>
  );
};
