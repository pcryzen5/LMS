import {
  Award,
  BookOpen,
  ClipboardCheck,
  Compass,
  Film,
  Flame,
  ShieldAlert,
  Sparkles,
  Star,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DuolingoQuizRunner } from '../../components/class5/DuolingoQuizRunner';
import { PdfTextbookStudio } from '../../components/class5/PdfTextbookStudio';
import { QuestPathMap } from '../../components/class5/QuestPathMap';
import { QuizGameMapMenu } from '../../components/class5/QuizGameMapMenu';
import { VideoLectureTheater } from '../../components/class5/VideoLectureTheater';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ApiError } from '../../services/api';
import {
  Class5GamificationSummary,
  Class5HubResponse,
  Class5ReadingProgress,
  getClass5Hub,
  provisionClass5Curriculum,
} from '../../services/class5Api';

type StudioTab = 'quest' | 'textbook' | 'videos' | 'quizzes';

export const Class5StudioPage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();
  const navigate = useNavigate();

  const initialTabParam = searchParams.get('tab') as StudioTab | null;
  const initialPageParam = searchParams.get('page');
  const initialSlotParam = searchParams.get('slot');
  const initialQuizParam = searchParams.get('quizId');

  const [activeTab, setActiveTab] = useState<StudioTab>(
    initialTabParam && ['quest', 'textbook', 'videos', 'quizzes'].includes(initialTabParam)
      ? initialTabParam
      : 'quest'
  );
  const [targetPage, setTargetPage] = useState<number | null>(
    initialPageParam ? Number.parseInt(initialPageParam, 10) || null : null
  );
  const [targetVideoSlot, setTargetVideoSlot] = useState<number | null>(
    initialSlotParam ? Number.parseInt(initialSlotParam, 10) || null : null
  );
  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(initialQuizParam);

  const [hub, setHub] = useState<Class5HubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [provisioning, setProvisioning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const isStaff =
    activeTenant?.role === 'TEACHER' ||
    activeTenant?.role === 'TENANT_ADMIN' ||
    activeTenant?.role === 'TENANT_OWNER';

  const loadHub = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setErrorMsg(null);
    setForbidden(false);
    try {
      const data = await getClass5Hub(courseId);
      setHub(data);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 403) {
        setForbidden(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Class 5 Learning Studio');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const switchTab = (tab: StudioTab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const handleOpenTextbookPage = (page: number) => {
    setTargetPage(page);
    switchTab('textbook');
  };

  const handleOpenVideoSlot = (slot: number) => {
    setTargetVideoSlot(slot);
    switchTab('videos');
  };

  const handleOpenQuiz = (quizId: string) => {
    setSelectedQuizId(quizId);
    switchTab('quizzes');
  };

  const handleProvisionCurriculum = async () => {
    if (!courseId || provisioning) return;
    setProvisioning(true);
    try {
      const summary = await provisionClass5Curriculum(courseId);
      success(
        `Loaded ${summary.chapterQuizzesCount} Chapter Quizzes & ${summary.mockTestsCount} Mock Tests (${summary.totalQuestionsCount} questions)!`
      );
      await loadHub();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load Class 5 quizzes');
    } finally {
      setProvisioning(false);
    }
  };

  const handleReadingProgressSync = useCallback(
    (progress: Class5ReadingProgress, gamification: Class5GamificationSummary) => {
      setHub((prev) => {
        if (!prev) return prev;
        const completedSet = new Set(progress.completedChapters);
        return {
          ...prev,
          readingProgress: progress,
          gamification,
          textbook: {
            ...prev.textbook,
            chapters: prev.textbook.chapters.map((ch) => ({
              ...ch,
              completed: completedSet.has(ch.chapterNumber),
            })),
          },
        };
      });
    },
    []
  );

  if (loading) {
    return (
      <div className="space-y-5">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (forbidden) {
    return (
      <Card className="border-rose-200/80 max-w-xl mx-auto my-8 p-8 text-center space-y-4">
        <ShieldAlert className="h-12 w-12 text-rose-500 mx-auto" />
        <h2 className="text-xl font-extrabold text-slate-900">Access Restricted (403)</h2>
        <p className="text-sm text-slate-600">
          {errorMsg ||
            'You do not have permission to open this Class 5 course. Courses are strictly scoped by organization, grade, class, and enrollment.'}
        </p>
        <div className="flex justify-center gap-3">
          <Button variant="outline" onClick={() => navigate('/dashboard')}>
            Go to Dashboard
          </Button>
          <Button variant="primary" onClick={() => navigate('/catalog')}>
            View My Courses
          </Button>
        </div>
      </Card>
    );
  }

  if (errorMsg || !hub || !courseId) {
    return (
      <ErrorState
        title="Class 5 Studio Unavailable"
        message={errorMsg || 'Unable to load course studio.'}
        onRetry={loadHub}
      />
    );
  }

  const { gamification } = hub;
  const levelPercent = Math.min(
    100,
    Math.round((gamification.xpIntoLevel / gamification.xpForNextLevel) * 100)
  );
  const passedChapterQuizzes = hub.chapterQuizzes.filter((q) => q.passed).length;
  const passedMocks = hub.mockTests.filter((m) => m.passed).length;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: hub.course.title, href: `/courses/${hub.course.id}` },
          { label: 'Class 5 Interactive Studio' },
        ]}
      />

      {/* Duolingo-Inspired Gamification HUD */}
      <div className="rounded-3xl glass-hero p-5 sm:p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-hero-chip text-xs font-extrabold uppercase tracking-wide">
                <Sparkles className="h-3.5 w-3.5" /> Class 5 IT Adventure
              </span>
              {activeTenant?.classNumber && (
                <span className="px-3 py-1 rounded-full glass-hero-chip text-xs font-bold">
                  Class {activeTenant.classNumber}
                  {activeTenant.division ? `-${activeTenant.division}` : ''}
                </span>
              )}
              {hub.course.schoolClass && (
                <span className="px-3 py-1 rounded-full glass-hero-chip text-xs font-bold">
                  {hub.course.schoolClass.name}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              My Digital World — Interactive Studio
            </h1>
            <p className="text-sm text-white/90 max-w-2xl">
              Read chapters in the synced PDF textbook, watch video lectures, and conquer chapter quizzes &amp; mock tests!
            </p>
          </div>

          {/* Live XP, Streak, Level & Badges Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-shrink-0 tabular-nums">
            <div className="glass-hero-chip rounded-2xl px-4 py-3">
              <div className="flex items-center gap-1.5 text-yellow-200 text-xs font-extrabold uppercase">
                <Star className="h-4 w-4 fill-yellow-300 text-yellow-300" /> Total XP
              </div>
              <p className="text-2xl font-extrabold mt-0.5">{gamification.totalXp}</p>
            </div>

            <div className="glass-hero-chip rounded-2xl px-4 py-3">
              <div className="flex items-center gap-1.5 text-orange-200 text-xs font-extrabold uppercase">
                <Flame className="h-4 w-4 fill-orange-300 text-orange-300" /> Streak
              </div>
              <p className="text-2xl font-extrabold mt-0.5">
                {gamification.currentStreak} day{gamification.currentStreak === 1 ? '' : 's'}
              </p>
            </div>

            <div className="glass-hero-chip rounded-2xl px-4 py-3">
              <div className="flex items-center gap-1.5 text-amber-200 text-xs font-extrabold uppercase">
                <Award className="h-4 w-4" /> Badges
              </div>
              <p className="text-2xl font-extrabold mt-0.5">
                {gamification.earnedBadgesCount}/{gamification.totalBadgesCount}
              </p>
            </div>

            <div className="glass-hero-chip rounded-2xl px-4 py-3">
              <div className="flex items-center justify-between text-xs font-extrabold text-emerald-100">
                <span>Level {gamification.level}</span>
                <span>{levelPercent}%</span>
              </div>
              <div className="w-full h-2.5 bg-black/20 rounded-full overflow-hidden mt-2">
                <div
                  className="h-full bg-yellow-300 rounded-full transition-all duration-300"
                  style={{ width: `${levelPercent}%` }}
                />
              </div>
              <p className="text-[10px] text-emerald-100 mt-1">
                {gamification.xpIntoLevel}/{gamification.xpForNextLevel} XP to Lv.{gamification.level + 1}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'quest' as const, label: 'Quest Path', icon: <Compass className="h-4 w-4" /> },
            {
              id: 'textbook' as const,
              label: `Textbook Reader (${hub.readingProgress.percentRead}%)`,
              icon: <BookOpen className="h-4 w-4" />,
            },
            {
              id: 'videos' as const,
              label: `Video Lectures (${hub.videoLectures.filter((v) => v.available).length} ready)`,
              icon: <Film className="h-4 w-4" />,
            },
            {
              id: 'quizzes' as const,
              label: `Quizzes & Mock Tests (${passedChapterQuizzes + passedMocks}/${
                hub.chapterQuizzes.length + hub.mockTests.length
              })`,
              icon: <ClipboardCheck className="h-4 w-4" />,
            },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'quizzes') setSelectedQuizId(null);
                  switchTab(tab.id);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-extrabold transition-all border ${
                  isActive
                    ? 'bg-[image:var(--gradient-brand)] text-white border-brandTeal-700 shadow-glass-sm'
                    : 'glass-control text-ink-secondary hover:border-brandTeal-300 hover:text-ink-primary'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <Link to={`/courses/${hub.course.id}`}>
          <Button size="sm" variant="outline">
            Course Overview
          </Button>
        </Link>
      </div>

      {/* Active Tab Content */}
      {activeTab === 'quest' && (
        <QuestPathMap
          chapters={hub.textbook.chapters}
          videoLectures={hub.videoLectures}
          chapterQuizzes={hub.chapterQuizzes}
          mockTests={hub.mockTests}
          badges={hub.gamification.badges}
          onOpenTextbookPage={handleOpenTextbookPage}
          onOpenVideoSlot={handleOpenVideoSlot}
          onOpenQuiz={handleOpenQuiz}
        />
      )}

      {activeTab === 'textbook' && (
        <PdfTextbookStudio
          courseId={courseId}
          textbookAvailable={hub.textbook.available}
          textbookFilename={hub.textbook.filename}
          chapters={hub.textbook.chapters}
          initialProgress={hub.readingProgress}
          videoLectures={hub.videoLectures}
          chapterQuizzes={hub.chapterQuizzes}
          initialPage={targetPage}
          onProgressSync={handleReadingProgressSync}
          onOpenVideo={handleOpenVideoSlot}
          onOpenQuiz={handleOpenQuiz}
        />
      )}

      {activeTab === 'videos' && (
        <VideoLectureTheater
          chapters={hub.textbook.chapters}
          videoLectures={hub.videoLectures}
          chapterQuizzes={hub.chapterQuizzes}
          initialSlot={targetVideoSlot}
          onJumpToTextbook={handleOpenTextbookPage}
          onOpenQuiz={handleOpenQuiz}
          onVideoProgressUpdated={() => void loadHub()}
        />
      )}

      {activeTab === 'quizzes' && (
        selectedQuizId ? (
          <DuolingoQuizRunner
            quizId={selectedQuizId}
            onBack={() => setSelectedQuizId(null)}
            onQuizCompleted={() => void loadHub()}
          />
        ) : hub.chapterQuizzes.length === 0 && hub.mockTests.length === 0 ? (
          <Card className="rounded-3xl p-8 text-center space-y-4">
            <ClipboardCheck className="h-12 w-12 text-emerald-500 mx-auto" />
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-xl font-extrabold text-slate-900">
                No Class 5 Quizzes or Mock Tests Loaded Yet
              </h2>
              <p className="text-sm text-slate-600">
                {isStaff
                  ? 'Load all 9 Chapter Quizzes and 3 Mock Tests (76 questions with textbook explanations) into this Class 5 course in one click.'
                  : 'Your teacher has not published quizzes for this Class 5 course yet. Read chapters in the Textbook Reader or check back soon!'}
              </p>
            </div>
            {isStaff && (
              <Button
                variant="green"
                isLoading={provisioning}
                onClick={handleProvisionCurriculum}
              >
                <Sparkles className="h-4 w-4 mr-1.5" /> Load 9 Chapter Quizzes & 3 Mock Tests
              </Button>
            )}
          </Card>
        ) : (
          <QuizGameMapMenu
            chapters={hub.textbook.chapters}
            chapterQuizzes={hub.chapterQuizzes}
            mockTests={hub.mockTests}
            gamification={hub.gamification}
            onStartQuiz={(quizId) => setSelectedQuizId(quizId)}
            onJumpToTextbook={handleOpenTextbookPage}
          />
        )
      )}
    </div>
  );
};
