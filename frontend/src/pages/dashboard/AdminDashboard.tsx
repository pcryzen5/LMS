import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  CreditCard,
  GraduationCap,
  Layers,
  Link2,
  ScrollText,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { listClasses, listSubjects } from '../../services/classApi';
import { getAnalyticsOverview } from '../../services/phase5Api';
import {
  AnalyticsOverviewResponse,
  GradeLevel,
  SchoolClassSummary,
  SubjectItem,
} from '../../types';

export const AdminDashboard: React.FC = () => {
  const { user, activeTenant } = useAuth();

  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [classes, setClasses] = useState<SchoolClassSummary[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const tenantId = activeTenant?.id;

  const loadDashboard = useCallback(async () => {
    if (!tenantId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [ov, classList, gradeList, subjectList] = await Promise.all([
        getAnalyticsOverview(),
        listClasses(tenantId).catch(() => []),
        api.get<GradeLevel[]>(`/tenants/${tenantId}/grades`).catch(() => []),
        listSubjects(tenantId).catch(() => []),
      ]);
      setOverview(ov);
      setClasses(classList);
      setGrades(gradeList);
      setSubjects(subjectList);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load admin overview');
    } finally {
      setIsLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (!activeTenant) return null;

  if (isLoading && !overview) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError || !overview) {
    return (
      <ErrorState
        title="Unable to Load Admin Dashboard"
        message={loadError || 'Organization overview could not be retrieved.'}
        onRetry={loadDashboard}
      />
    );
  }

  const studentCount = overview.membersSummary.byRole.STUDENT ?? 0;
  const teacherCount = overview.membersSummary.byRole.TEACHER ?? 0;
  const guardianCount = overview.membersSummary.byRole.PARENT_GUARDIAN ?? 0;

  const setupItems = [
    {
      label: 'Configure Grades (1–10)',
      done: grades.length >= 10,
      detail: `${grades.length}/10 grades configured`,
      href: '/classes',
    },
    {
      label: 'Configure Core Subjects',
      done: subjects.length >= 5,
      detail: `${subjects.length} subjects configured`,
      href: '/classes',
    },
    {
      label: 'Create Classrooms & Sections',
      done: classes.length > 0,
      detail: `${classes.length} active classroom${classes.length === 1 ? '' : 's'}`,
      href: '/classes',
    },
    {
      label: 'Add Teachers & Students',
      done: teacherCount > 0 && studentCount > 0,
      detail: `${teacherCount} teachers · ${studentCount} students`,
      href: `/tenants/${activeTenant.id}/members`,
    },
    {
      label: 'Publish Classroom Courses',
      done: overview.coursesSummary.published > 0,
      detail: `${overview.coursesSummary.published} published course${
        overview.coursesSummary.published === 1 ? '' : 's'
      }`,
      href: '/catalog',
    },
  ];
  const completedSetupCount = setupItems.filter((item) => item.done).length;
  const setupPercent = Math.round((completedSetupCount / setupItems.length) * 100);

  const shortcutGroups = [
    {
      title: 'People & Access',
      subtitle: 'Accounts, roles, and parent consent',
      items: [
        {
          label: 'Users & Student Segregation',
          desc: 'Add Teachers, Parents, and Students by Class (1–10) & Division (A–Z)',
          href: `/tenants/${activeTenant.id}/members`,
          icon: <Users className="h-4 w-4 text-brandBlue-600" />,
        },
        {
          label: 'Guardian Links',
          desc: 'Verify parent-student links and manage read-only consent',
          href: `/tenants/${activeTenant.id}/guardians`,
          icon: <Link2 className="h-4 w-4 text-brandGreen-600" />,
        },
        {
          label: 'Teacher Portal View',
          desc: 'Review grading queues, deadlines, and student progress',
          href: '/teacher',
          icon: <GraduationCap className="h-4 w-4 text-brandTeal-600" />,
        },
      ],
    },
    {
      title: 'Academics & Curriculum',
      subtitle: 'Classrooms, courses, and evaluations',
      items: [
        {
          label: 'Classes, Grades & Subjects',
          desc: 'Create sections, assign multiple teachers, and manage rosters',
          href: '/classes',
          icon: <Layers className="h-4 w-4 text-brandBlue-600" />,
        },
        {
          label: 'Courses & Bulk Enrollment',
          desc: 'Create courses and enroll students with Class/Division Select All',
          href: '/catalog',
          icon: <BookOpen className="h-4 w-4 text-brandTeal-600" />,
        },
        {
          label: 'Assessments, Labs & Certs',
          desc: 'Oversee quizzes, practical assignments, and certificates',
          href: '/assessments',
          icon: <ClipboardCheck className="h-4 w-4 text-brandGreen-600" />,
        },
      ],
    },
    {
      title: 'Operations & Governance',
      subtitle: 'Reports, branding, quotas, and security',
      items: [
        {
          label: 'Analytics & CSV Exports',
          desc: 'Course & student reports with formula-safe CSV downloads',
          href: '/admin/analytics',
          icon: <BarChart3 className="h-4 w-4 text-brandBlue-600" />,
        },
        {
          label: 'Organization Settings',
          desc: 'Branding color, timezone, self-enrollment, AI Tutor & Guardian toggles',
          href: `/tenants/${activeTenant.id}/settings`,
          icon: <Settings className="h-4 w-4 text-brandTeal-600" />,
        },
        {
          label: 'Subscription & Audit Logs',
          desc: 'Check plan limits, seat usage, and security audit trail',
          href: '/billing',
          icon: <CreditCard className="h-4 w-4 text-brandGreen-600" />,
        },
      ],
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Admin Command Banner */}
      <div className="rounded-2xl glass-surface relative overflow-hidden">
        <div className="h-1 w-full bg-[image:var(--gradient-brand)]" />
        <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Badge variant={activeTenant.role === 'TENANT_OWNER' ? 'teal' : 'blue'}>
                {activeTenant.role === 'TENANT_OWNER' ? 'School Owner' : 'School Administrator'}
              </Badge>
              <span className="text-xs text-ink-muted">{overview.timezone}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink-primary tracking-tight">
              Welcome back, {user?.firstName}
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Manage <strong className="text-ink-primary">{overview.tenantName}</strong> classrooms,
              courses, student segregation, and reports from one place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link to={`/tenants/${activeTenant.id}/members`}>
              <Button size="sm" variant="green">
                <UserPlus className="h-4 w-4 mr-1.5" /> Add User / Student
              </Button>
            </Link>
            <Link to="/classes">
              <Button size="sm" variant="outline">
                <Layers className="h-4 w-4 mr-1.5" /> Manage Classrooms
              </Button>
            </Link>
            <Link to="/admin/analytics">
              <Button size="sm" variant="outline">
                <BarChart3 className="h-4 w-4 mr-1.5" /> Full Analytics
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Clickable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to={`/tenants/${activeTenant.id}/members`} className="group block">
          <Card variant="interactive" className="h-full">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Active Members
                </p>
                <p className="mt-1.5 font-display text-3xl font-bold text-ink-primary tabular-nums">
                  {overview.membersSummary.active}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-brandBlue-50/90 border border-brandBlue-200/70 text-brandBlue-600">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-muted tabular-nums">
              {studentCount} Students · {teacherCount} Teachers · {guardianCount} Parents
            </p>
          </Card>
        </Link>

        <Link to="/classes" className="group block">
          <Card variant="interactive" className="h-full">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Classrooms &amp; Subjects
                </p>
                <p className="mt-1.5 font-display text-3xl font-bold text-ink-primary tabular-nums">
                  {classes.length}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-brandGreen-50/90 border border-brandGreen-200/70 text-brandGreen-600">
                <Layers className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-muted tabular-nums">
              {grades.length} Grades · {subjects.length} Subjects configured
            </p>
          </Card>
        </Link>

        <Link to="/catalog" className="group block">
          <Card variant="interactive" className="h-full">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Courses &amp; Enrollments
                </p>
                <p className="mt-1.5 font-display text-3xl font-bold text-ink-primary tabular-nums">
                  {overview.coursesSummary.published}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-brandTeal-50/90 border border-brandTeal-200/70 text-brandTeal-600">
                <BookOpen className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-muted tabular-nums">
              {overview.enrollmentsSummary.totalActiveOrCompleted} enrollments ·{' '}
              {overview.enrollmentsSummary.completionRatePercent}% completed
            </p>
          </Card>
        </Link>

        <Link to="/admin/analytics" className="group block">
          <Card variant="interactive" className="h-full">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Assessments &amp; Certs
                </p>
                <p className="mt-1.5 font-display text-3xl font-bold text-ink-primary tabular-nums">
                  {overview.assessmentsSummary.averageQuizScorePercent !== null
                    ? `${overview.assessmentsSummary.averageQuizScorePercent}%`
                    : `${overview.certificatesIssuedCount}`}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-[image:var(--gradient-brand-soft)] border border-brandTeal-200/70 text-brandBlue-700">
                <Award className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-muted tabular-nums">
              {overview.assessmentsSummary.averageQuizScorePercent !== null
                ? `Avg quiz score · ${overview.certificatesIssuedCount} certs issued`
                : `Certificates issued · ${overview.assessmentsSummary.publishedQuizzes} quizzes`}
            </p>
          </Card>
        </Link>
      </div>

      {/* Dynamic Setup Readiness Bar (compact when complete, actionable when incomplete) */}
      <Card
        title="School Setup Readiness"
        subtitle={
          completedSetupCount === setupItems.length
            ? 'Core school setup is complete — all academic modules are active.'
            : 'Complete the remaining setup items below to onboard classes and students smoothly.'
        }
        action={
          <Badge variant={completedSetupCount === setupItems.length ? 'green' : 'blue'}>
            {completedSetupCount}/{setupItems.length} Ready ({setupPercent}%)
          </Badge>
        }
      >
        <div className="space-y-4">
          <ProgressBar percent={setupPercent} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {setupItems.map((item) => (
              <Link
                key={item.label}
                to={item.href}
                className={`rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${
                  item.done
                    ? 'border-brandGreen-200/80 bg-brandGreen-50/60 hover:bg-brandGreen-50/85'
                    : 'border-[var(--glass-border)] bg-white/55 hover:border-brandTeal-300 hover:bg-white/85'
                }`}
              >
                <div className="flex items-start gap-2">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-brandGreen-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="h-4 w-4 text-ink-subtle shrink-0 mt-0.5" />
                  )}
                  <span className="text-xs font-semibold text-ink-primary leading-snug">
                    {item.label}
                  </span>
                </div>
                <span className="text-[11px] text-ink-muted pl-6">{item.detail}</span>
              </Link>
            ))}
          </div>
        </div>
      </Card>

      {/* Organized 3-Column Admin Quick Directory */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {shortcutGroups.map((group) => (
          <Card key={group.title} title={group.title} subtitle={group.subtitle}>
            <div className="space-y-2.5">
              {group.items.map((item) => (
                <Link
                  key={item.label}
                  to={item.href}
                  className="group flex items-start gap-3 rounded-xl border border-[var(--glass-border)] bg-white/55 p-3 hover:border-brandTeal-300/80 hover:bg-brandTeal-50/50 transition-all"
                >
                  <div className="p-2 rounded-lg bg-white/85 border border-[var(--glass-border)] shrink-0 shadow-glass-sm">
                    {item.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink-primary group-hover:text-brandBlue-700 truncate">
                        {item.label}
                      </p>
                      <ArrowRight className="h-3.5 w-3.5 text-ink-subtle group-hover:text-brandTeal-600 shrink-0" />
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        ))}
      </div>

      {/* Active Classrooms Snapshot + Audit Shortcut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card
          className="lg:col-span-2"
          title="Active Classrooms Snapshot"
          subtitle="Quick view of your classrooms, enrolled students, and linked courses"
          action={
            <Link to="/classes">
              <Button size="sm" variant="outline">
                View All ({classes.length})
              </Button>
            </Link>
          }
        >
          {classes.length === 0 ? (
            <div className="text-center py-6 space-y-2">
              <p className="text-sm font-medium text-ink-secondary">No classrooms created yet</p>
              <p className="text-xs text-ink-muted">
                Create your first classroom section to organize subjects, teachers, and students.
              </p>
              <div className="pt-2">
                <Link to="/classes">
                  <Button size="sm" variant="green">
                    Go to Classes &amp; Subjects
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {classes.slice(0, 4).map((cls) => (
                <Link
                  key={cls.id}
                  to="/classes"
                  className="rounded-xl border border-[var(--glass-border)] bg-white/55 p-3.5 hover:border-brandTeal-300/80 hover:bg-white/85 transition-all"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="blue" size="sm">
                        {cls.grade.name}
                      </Badge>
                      {cls.section && (
                        <Badge variant="gray" size="sm">
                          Div {cls.section}
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-ink-muted">{cls.classCode}</span>
                  </div>
                  <p className="text-sm font-semibold text-ink-primary truncate">{cls.name}</p>
                  <p className="text-xs text-ink-muted mt-1 tabular-nums">
                    {cls.studentCount} student{cls.studentCount === 1 ? '' : 's'} ·{' '}
                    {cls.courses?.length ?? cls.courseCount} course
                    {(cls.courses?.length ?? cls.courseCount) === 1 ? '' : 's'}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Security & Reporting"
          subtitle="Audit logs and compliance shortcuts"
        >
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-white/60 border border-[var(--glass-border)] p-3.5 space-y-1">
              <div className="flex items-center justify-between text-ink-primary font-semibold">
                <span>Course Lifecycle</span>
                <span className="tabular-nums">{overview.coursesSummary.total} total</span>
              </div>
              <p className="text-ink-muted tabular-nums">
                {overview.coursesSummary.published} published · {overview.coursesSummary.draft} draft ·{' '}
                {overview.coursesSummary.archived} archived
              </p>
            </div>
            <div className="rounded-xl bg-white/60 border border-[var(--glass-border)] p-3.5 space-y-1">
              <div className="flex items-center justify-between text-ink-primary font-semibold">
                <span>Lesson Activity</span>
                <span className="tabular-nums">{overview.lessonProgressSummary.completedEvents} completed</span>
              </div>
              <p className="text-ink-muted tabular-nums">
                {overview.lessonProgressSummary.inProgressEvents} lessons currently in progress
              </p>
            </div>
            <div className="pt-1 flex flex-col gap-2">
              <Link to="/audit" className="w-full">
                <Button variant="outline" size="sm" className="w-full justify-start">
                  <ScrollText className="h-4 w-4 mr-2 text-ink-muted" /> View Organization Audit Logs
                </Button>
              </Link>
              <Link to="/admin/analytics" className="w-full">
                <Button variant="outline" size="sm" className="w-full justify-start">
                  <BarChart3 className="h-4 w-4 mr-2 text-brandBlue-600" /> Open Detailed Analytics &amp; CSV
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
