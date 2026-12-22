import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Download,
  GraduationCap,
  RotateCcw,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { SearchInput } from '../../components/ui/SearchInput';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { Pagination } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  downloadAnalyticsCsv,
  getAnalyticsOverview,
  getCourseAnalytics,
  getStudentAnalytics,
} from '../../services/phase5Api';
import {
  AnalyticsOverviewResponse,
  CourseAnalyticsRow,
  GradeLevel,
  PaginationMeta,
  StudentAnalyticsRow,
} from '../../types';

type AnalyticsTab = 'COURSES' | 'STUDENTS' | 'OPERATIONS';

export const AdminAnalyticsPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { error: showError, success } = useToast();

  const [activeTab, setActiveTab] = useState<AnalyticsTab>('COURSES');
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [courses, setCourses] = useState<CourseAnalyticsRow[]>([]);
  const [coursePagination, setCoursePagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [coursePage, setCoursePage] = useState(1);

  const [students, setStudents] = useState<StudentAnalyticsRow[]>([]);
  const [studentPagination, setStudentPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [studentPage, setStudentPage] = useState(1);
  const [gradeFilter, setGradeFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [grades, setGrades] = useState<GradeLevel[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState<'courses' | 'students' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeTenantId = activeTenant?.id;
  const fetchSeqRef = useRef(0);

  const loadAnalytics = useCallback(async () => {
    if (!activeTenantId) return;
    const seq = ++fetchSeqRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [ov, courseRes, studentRes, gradeList] = await Promise.all([
        getAnalyticsOverview(),
        getCourseAnalytics({ page: coursePage, limit: 10 }),
        getStudentAnalytics({
          page: studentPage,
          limit: 10,
          gradeId: gradeFilter || undefined,
          search: searchTerm.trim() || undefined,
        }),
        api.get<GradeLevel[]>(`/tenants/${activeTenantId}/grades`).catch(() => []),
      ]);
      if (seq !== fetchSeqRef.current) return;
      setOverview(ov);
      setCourses(courseRes.items);
      setCoursePagination(courseRes.pagination);
      setStudents(studentRes.items);
      setStudentPagination(studentRes.pagination);
      setGrades(gradeList);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Failed to load analytics');
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [activeTenantId, coursePage, studentPage, gradeFilter, searchTerm]);

  useEffect(() => {
    loadAnalytics();
    return () => {
      fetchSeqRef.current += 1;
    };
  }, [loadAnalytics]);

  const handleExport = async (type: 'courses' | 'students') => {
    setIsExporting(type);
    try {
      await downloadAnalyticsCsv(type);
      success(`Downloaded ${type} CSV report`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to export CSV');
    } finally {
      setIsExporting(null);
    }
  };

  if (isLoading && !overview) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError || !overview) {
    return (
      <ErrorState
        title="Unable to load Organization Analytics"
        message={loadError || 'Analytics are unavailable.'}
        onRetry={loadAnalytics}
      />
    );
  }

  const hasStudentFilters = Boolean(searchTerm.trim() || gradeFilter);

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumbs items={[{ label: 'Analytics & Reports' }]} />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Analytics &amp; Reporting
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live PostgreSQL enrollment, completion, assessment, certificate, and AI usage metrics for{' '}
            <span className="font-medium text-slate-900">{overview.tenantName}</span> ({overview.timezone}).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleExport('courses')}
            isLoading={isExporting === 'courses'}
          >
            <Download className="mr-1.5 h-4 w-4" /> Export Courses CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleExport('students')}
            isLoading={isExporting === 'students'}
          >
            <Download className="mr-1.5 h-4 w-4" /> Export Students CSV
          </Button>
        </div>
      </div>

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Active Members
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.membersSummary.active}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Students: {overview.membersSummary.byRole.STUDENT ?? 0} · Teachers:{' '}
                {overview.membersSummary.byRole.TEACHER ?? 0}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Enrollments
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.enrollmentsSummary.totalActiveOrCompleted}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {overview.enrollmentsSummary.completionRatePercent}% completion rate (
                {overview.enrollmentsSummary.completed} completed)
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
              <GraduationCap className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Avg Quiz Score
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.assessmentsSummary.averageQuizScorePercent !== null
                  ? `${overview.assessmentsSummary.averageQuizScorePercent}%`
                  : 'N/A'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {overview.assessmentsSummary.gradedQuizAttempts} graded attempts ·{' '}
                {overview.assessmentsSummary.totalAssignmentSubmissions} submissions
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-brandTeal-50/90 border border-brandTeal-200/70 text-brandTeal-600">
              <BarChart3 className="h-5 w-5" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Certificates &amp; AI
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.certificatesIssuedCount} issued
              </p>
              <p className="mt-1 text-xs text-slate-500">
                AI requests: {overview.aiUsageSummary.totalRequests} · Tokens:{' '}
                {overview.aiUsageSummary.totalTokensLogged}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
              <Award className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Tab Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('COURSES')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'COURSES'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-white hover:text-slate-900'
          }`}
        >
          <BookOpen className="h-4 w-4" /> Course Performance ({coursePagination.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('STUDENTS')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'STUDENTS'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-white hover:text-slate-900'
          }`}
        >
          <Users className="h-4 w-4" /> Student Performance ({studentPagination.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('OPERATIONS')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'OPERATIONS'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-white hover:text-slate-900'
          }`}
        >
          <Activity className="h-4 w-4" /> Operations &amp; AI
        </button>
      </div>

      {/* TAB 1: COURSE PERFORMANCE */}
      {activeTab === 'COURSES' && (
        <Card
          title="Course Performance"
          subtitle="Enrollment, completion progress, quiz averages, and pending grading per course"
        >
          {courses.length === 0 ? (
            <EmptyState
              title="No courses in organization"
              description="Courses authored in this workspace will display enrollment and assessment analytics here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="pb-3 pr-4">Course</th>
                      <th className="pb-3 pr-4">Grade</th>
                      <th className="pb-3 pr-4">Status</th>
                      <th className="pb-3 pr-4">Enrolled</th>
                      <th className="pb-3 pr-4 min-w-[150px]">Completion</th>
                      <th className="pb-3 pr-4">Avg Quiz</th>
                      <th className="pb-3 pr-4">Pending</th>
                      <th className="pb-3">Certs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {courses.map((row) => (
                      <tr key={row.courseId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 pr-4 font-medium text-slate-900">
                          <Link
                            to={`/courses/${row.courseId}`}
                            className="hover:text-brand-600 hover:underline"
                          >
                            {row.title}
                          </Link>
                        </td>
                        <td className="py-3.5 pr-4 text-slate-600">{row.gradeName}</td>
                        <td className="py-3.5 pr-4">
                          <Badge
                            variant={row.status === 'PUBLISHED' ? 'green' : 'gray'}
                            size="sm"
                          >
                            {row.status}
                          </Badge>
                        </td>
                        <td className="py-3.5 pr-4 text-slate-700 font-medium">
                          {row.enrolledCount}
                        </td>
                        <td className="py-3.5 pr-4">
                          <div className="space-y-1">
                            <ProgressBar percent={row.completionRatePercent} />
                            <span className="text-[11px] text-slate-500">
                              {row.completionRatePercent}% ({row.completedCount} done)
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 text-slate-700">
                          {row.avgQuizScorePercent !== null ? `${row.avgQuizScorePercent}%` : '—'}
                        </td>
                        <td className="py-3.5 pr-4 text-slate-700">
                          {row.pendingGradingCount > 0 ? (
                            <Badge variant="yellow" size="sm">
                              {row.pendingGradingCount} to grade
                            </Badge>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-3.5 text-slate-700">{row.certificatesCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4">
                <Pagination
                  currentPage={coursePagination.page}
                  totalPages={Math.max(1, coursePagination.totalPages)}
                  totalItems={coursePagination.total}
                  onPageChange={setCoursePage}
                />
              </div>
            </>
          )}
        </Card>
      )}

      {/* TAB 2: STUDENT PERFORMANCE */}
      {activeTab === 'STUDENTS' && (
        <Card
          title="Student Performance"
          subtitle="Paginated student activity filtered by grade level or search query"
        >
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <SearchInput
                placeholder="Search student by name or email..."
                value={searchTerm}
                onChange={(e) => {
                  setStudentPage(1);
                  setSearchTerm(e.target.value);
                }}
                onClear={() => {
                  setStudentPage(1);
                  setSearchTerm('');
                }}
              />
            </div>
            <div className="sm:w-56">
              <Select
                aria-label="Filter by grade"
                value={gradeFilter}
                onChange={(e) => {
                  setStudentPage(1);
                  setGradeFilter(e.target.value);
                }}
                options={[
                  { value: '', label: 'All Grade Levels' },
                  ...grades.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            </div>
            {hasStudentFilters && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchTerm('');
                  setGradeFilter('');
                  setStudentPage(1);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Clear
              </Button>
            )}
          </div>

          {students.length === 0 ? (
            <EmptyState
              title="No matching students"
              description="No student memberships match your current filter."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="pb-3 pr-4">Student</th>
                      <th className="pb-3 pr-4">Grade</th>
                      <th className="pb-3 pr-4">Enrolled Courses</th>
                      <th className="pb-3 pr-4">Completed Lessons</th>
                      <th className="pb-3 pr-4">Avg Quiz %</th>
                      <th className="pb-3">Certificates</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((s) => (
                      <tr key={s.userId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 pr-4">
                          <div className="font-medium text-slate-900">{s.studentName}</div>
                          <div className="text-xs text-slate-500">{s.email}</div>
                        </td>
                        <td className="py-3.5 pr-4 text-slate-600">{s.gradeName}</td>
                        <td className="py-3.5 pr-4 text-slate-700">
                          {s.enrolledCourses} ({s.completedCourses} completed)
                        </td>
                        <td className="py-3.5 pr-4 text-slate-700">{s.completedLessons}</td>
                        <td className="py-3.5 pr-4 text-slate-700">
                          {s.avgQuizScorePercent !== null ? `${s.avgQuizScorePercent}%` : '—'}
                        </td>
                        <td className="py-3.5 text-slate-700">{s.certificatesEarned}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4">
                <Pagination
                  currentPage={studentPagination.page}
                  totalPages={Math.max(1, studentPagination.totalPages)}
                  totalItems={studentPagination.total}
                  onPageChange={setStudentPage}
                />
              </div>
            </>
          )}
        </Card>
      )}

      {/* TAB 3: OPERATIONAL HEALTH & AI TELEMETRY */}
      {activeTab === 'OPERATIONS' && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Card title="Lesson Progress Events" subtitle="Server-recorded checkpoint totals">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900">
                  {overview.lessonProgressSummary.completedEvents} completed
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {overview.lessonProgressSummary.inProgressEvents} lessons currently in progress
                </p>
              </div>
            </div>
          </Card>

          <Card title="Course Lifecycle" subtitle="Distribution across publication states">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900">
                  {overview.coursesSummary.published} published
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {overview.coursesSummary.draft} draft · {overview.coursesSummary.archived} archived
                </p>
              </div>
            </div>
          </Card>

          <Card title="AI Tutor Telemetry" subtitle="Quota & provider request counters">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-brandTeal-50/90 border border-brandTeal-200/70 text-brandTeal-600">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900">
                  {overview.aiUsageSummary.totalRequests} requests
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {overview.aiUsageSummary.unconfiguredRequests} unconfigured ·{' '}
                  {overview.aiUsageSummary.totalTokensLogged} logged tokens
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
