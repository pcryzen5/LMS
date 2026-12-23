import { Award, BookOpen, ClipboardCheck, Flame, GraduationCap, Sparkles, Star } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import {
  getMyClass5Gamification,
  MyClass5GamificationResponse,
} from '../../services/class5Api';
import { CourseSummary, getCourseProgress, listCourses } from '../../services/learningApi';

export const StudentDashboard: React.FC = () => {
  const { user, activeTenant } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [class5Meta, setClass5Meta] = useState<MyClass5GamificationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nextLesson, setNextLesson] = useState<{ courseId: string; lessonId: string } | null>(null);

  useEffect(() => {
    if (!activeTenant) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setNextLesson(null);

    Promise.all([
      listCourses(activeTenant.id),
      getMyClass5Gamification().catch(() => null),
    ])
      .then(([data, c5Data]) => {
        if (cancelled) return;
        setCourses(data);
        setClass5Meta(c5Data);
        setLoading(false);

        // Fetch per-course progress in the background so course cards render immediately
        if (data.length > 0) {
          void Promise.all(
            data.map((c) => getCourseProgress(activeTenant.id, c.id).catch(() => null))
          ).then((progresses) => {
            if (cancelled) return;
            for (let i = 0; i < data.length; i++) {
              const prog = progresses[i];
              if (prog && prog.nextLessonId && !prog.completed) {
                setNextLesson({ courseId: data[i].id, lessonId: prog.nextLessonId });
                break;
              }
            }
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load workspace courses');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTenant]);

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<GraduationCap className="h-8 w-8" />}
        title="No Active Organization"
        description={
          user?.isPlatformAdmin
            ? 'Select an organization from the sidebar switcher or create a new organization.'
            : 'You are not currently assigned to an active organization. Select an organization from the sidebar or contact your administrator.'
        }
        {...(user?.isPlatformAdmin
          ? {
              actionLabel: 'Create Organization',
              onAction: () => navigate('/tenants/create'),
            }
          : {})}
      />
    );
  }

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--glass-border)] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-primary">
            Welcome back, {user?.firstName}
          </h1>
          <p className="text-sm text-ink-secondary mt-1 flex flex-wrap items-center gap-2">
            <span>
              {activeTenant.name} • Role: <strong className="text-ink-primary">{activeTenant.role.replace('TENANT_', '')}</strong>
            </span>
            {activeTenant.classNumber && (
              <Badge variant="blue" size="sm">
                Class {activeTenant.classNumber}
                {activeTenant.division ? ` • Division ${activeTenant.division}` : ''}
              </Badge>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/catalog">
            <Button size="sm" variant="outline">
              <BookOpen className="h-4 w-4 mr-1.5" /> Catalog
            </Button>
          </Link>
          <Link to="/assessments">
            <Button size="sm" variant="outline">
              <ClipboardCheck className="h-4 w-4 mr-1.5" /> Assessments &amp; Labs
            </Button>
          </Link>
          <Link to="/certificates">
            <Button size="sm" variant="outline">
              <Award className="h-4 w-4 mr-1.5" /> Certificates
            </Button>
          </Link>
        </div>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}

      {!loading && errorMsg && (
        <ErrorState message={errorMsg} onRetry={() => window.location.reload()} />
      )}

      {!loading && !errorMsg && class5Meta?.class5Course && (
        <div className="rounded-3xl glass-hero p-6 text-white">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-hero-chip text-xs font-extrabold uppercase tracking-wide">
                <Sparkles className="h-3.5 w-3.5" /> Class 5 IT Adventure
              </div>
              <h2 className="font-display text-2xl font-extrabold">
                {class5Meta.class5Course.title}
              </h2>
              <p className="text-sm text-white/90 max-w-xl">
                Jump into your interactive textbook, video lectures, chapter quests, and Class 5 mock tests!
              </p>
              <div className="flex flex-wrap gap-3 pt-1 text-xs font-extrabold tabular-nums">
                <span className="inline-flex items-center gap-1.5 glass-hero-chip px-3 py-1.5 rounded-xl">
                  <Star className="h-4 w-4 fill-yellow-300 text-yellow-300" />
                  {class5Meta.gamification.totalXp} XP (Level {class5Meta.gamification.level})
                </span>
                <span className="inline-flex items-center gap-1.5 glass-hero-chip px-3 py-1.5 rounded-xl">
                  <Flame className="h-4 w-4 fill-orange-300 text-orange-300" />
                  {class5Meta.gamification.currentStreak}-Day Streak
                </span>
                <span className="inline-flex items-center gap-1.5 glass-hero-chip px-3 py-1.5 rounded-xl">
                  <Award className="h-4 w-4" />
                  {class5Meta.gamification.earnedBadgesCount} Badges
                </span>
              </div>
            </div>
            <div className="flex-shrink-0">
              <Button
                size="lg"
                variant="glass"
                onClick={() => navigate(`/class5/${class5Meta.class5Course!.id}`)}
                className="font-extrabold rounded-2xl shadow-glass-lg"
              >
                Continue Class 5 Quest →
              </Button>
            </div>
          </div>
        </div>
      )}

      {!loading && !errorMsg && courses.length === 0 && (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title="No Courses Available"
          description="Browse the course catalog or check with your school administrator for grade assignments."
          actionLabel="Course Catalog"
          onAction={() => navigate('/catalog')}
        />
      )}

      {!loading && !errorMsg && courses.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {courses.map((c) => (
            <Card key={c.id} variant="interactive" className="flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={c.progress?.completed ? 'green' : c.enrolled ? 'blue' : 'gray'}>
                    {c.progress?.completed
                      ? 'Completed'
                      : c.enrolled
                        ? 'Enrolled'
                        : 'Available'}
                  </Badge>
                  {c.grade && <Badge variant="teal">{c.grade.name}</Badge>}
                </div>
                <h2 className="font-display text-lg font-semibold text-ink-primary">{c.title}</h2>
                <p className="text-sm text-ink-secondary line-clamp-2">
                  {c.description || c.summary}
                </p>
                <div className="pt-1">
                  <ProgressBar percent={c.progress?.percentWatched ?? 0} />
                  <p className="text-xs text-ink-muted mt-1 tabular-nums">
                    {c.progress?.completedLessons ?? 0}/{c.progress?.totalLessons ?? 0} lessons
                    completed ({c.progress?.percentWatched ?? 0}%)
                  </p>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-[var(--glass-border)] flex justify-between items-center">
                <Link to={`/courses/${c.id}`} className="w-full">
                  <Button size="sm" variant="outline" className="w-full">
                    Open Course
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {nextLesson && (
        <div className="flex justify-start">
          <Button variant="gradient" onClick={() => navigate(`/lessons/${nextLesson.lessonId}`)}>
            Continue Learning →
          </Button>
        </div>
      )}
    </div>
  );
};
