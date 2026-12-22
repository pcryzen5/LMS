import {
  BookOpen,
  Check,
  Clock,
  Crown,
  Flame,
  Shield,
  Sparkles,
  Star,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  Class5Chapter,
  Class5GamificationSummary,
  Class5QuizCard,
} from '../../services/class5Api';
import {
  isSoundEnabled,
  playNodeSelect,
  playTap,
  setSoundEnabled,
} from '../../utils/duolingoSounds';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface QuizGameMapMenuProps {
  chapters: Class5Chapter[];
  chapterQuizzes: Class5QuizCard[];
  mockTests: Class5QuizCard[];
  gamification: Class5GamificationSummary;
  onStartQuiz: (quizId: string) => void;
  onJumpToTextbook: (page: number) => void;
}

interface MapNode {
  id: string;
  quiz: Class5QuizCard;
  chapter: Class5Chapter | null;
  nodeType: 'CHAPTER' | 'CASTLE' | 'BOSS';
  emoji: string;
  shortLabel: string;
  xpReward: number;
  guidePage: number;
}

const S_CURVE_OFFSETS = [
  'sm:translate-x-0',
  'sm:-translate-x-12',
  'sm:-translate-x-20',
  'sm:-translate-x-12',
  'sm:translate-x-0',
  'sm:translate-x-12',
  'sm:translate-x-20',
  'sm:translate-x-12',
];

const DuoMascot: React.FC<{ mood: 'cheer' | 'royal'; label: string }> = ({ mood, label }) => (
  <div className="flex flex-col items-center gap-1.5 select-none">
    <div
      className={`relative h-20 w-20 rounded-3xl flex items-center justify-center shadow-md border-b-4 animate-duo-bounce ${
        mood === 'royal'
          ? 'bg-gradient-to-br from-brandBlue-600 via-brandTeal-600 to-brandGreen-600 border-brandBlue-800'
          : 'bg-gradient-to-br from-brandGreen-400 to-brandTeal-600 border-brandGreen-800'
      }`}
    >
      <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden="true">
        <circle cx="32" cy="34" r="21" fill="#ffffff" fillOpacity="0.95" />
        <circle cx="24" cy="30" r="5" fill="#1e293b" />
        <circle cx="40" cy="30" r="5" fill="#1e293b" />
        <circle cx="25.5" cy="28.5" r="1.7" fill="#ffffff" />
        <circle cx="41.5" cy="28.5" r="1.7" fill="#ffffff" />
        <polygon points="32,35 27,40 37,40" fill="#f59e0b" />
        <path d="M24 44 Q32 50 40 44" stroke="#16a34a" strokeWidth="3" fill="none" strokeLinecap="round" />
      </svg>
      <span className="absolute -top-2 -right-2 text-lg">
        {mood === 'royal' ? '👑' : '✨'}
      </span>
    </div>
    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-extrabold text-slate-700 shadow-xs">
      {label}
    </span>
  </div>
);

export const QuizGameMapMenu: React.FC<QuizGameMapMenuProps> = ({
  chapters,
  chapterQuizzes,
  mockTests,
  gamification,
  onStartQuiz,
  onJumpToTextbook,
}) => {
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const chapterMap = useMemo(
    () => new Map(chapters.map((c) => [c.chapterNumber, c])),
    [chapters]
  );

  const sortedChapterQuizzes = useMemo(
    () =>
      [...chapterQuizzes].sort(
        (a, b) => (a.chapterNumber ?? 99) - (b.chapterNumber ?? 99)
      ),
    [chapterQuizzes]
  );

  const sectional1 = mockTests.find(
    (m) => m.kind === 'SECTIONAL_MOCK' && m.title.includes('Chapters 1')
  ) ?? mockTests.find((m) => m.kind === 'SECTIONAL_MOCK');

  const sectional2 = mockTests.find(
    (m) => m.kind === 'SECTIONAL_MOCK' && m.id !== sectional1?.id
  );

  const fullMock = mockTests.find((m) => m.kind === 'FULL_MOCK');

  const units = useMemo(() => {
    const buildChapterNode = (q: Class5QuizCard): MapNode => {
      const ch = q.chapterNumber ? chapterMap.get(q.chapterNumber) ?? null : null;
      return {
        id: q.id,
        quiz: q,
        chapter: ch,
        nodeType: 'CHAPTER',
        emoji: ch?.emoji ?? '📘',
        shortLabel: q.chapterNumber ? `Ch ${q.chapterNumber}` : 'Quiz',
        xpReward: 50,
        guidePage: ch?.startPage ?? 3,
      };
    };

    const unit1Quizzes = sortedChapterQuizzes.filter(
      (q) => (q.chapterNumber ?? 99) <= 4
    );
    const unit2Quizzes = sortedChapterQuizzes.filter(
      (q) => (q.chapterNumber ?? 0) >= 5
    );

    const unit1Nodes: MapNode[] = unit1Quizzes.map(buildChapterNode);
    if (sectional1) {
      unit1Nodes.push({
        id: sectional1.id,
        quiz: sectional1,
        chapter: null,
        nodeType: 'CASTLE',
        emoji: '🏰',
        shortLabel: 'Unit 1 Mock',
        xpReward: 80,
        guidePage: 3,
      });
    }

    const unit2Nodes: MapNode[] = unit2Quizzes.map(buildChapterNode);
    if (sectional2) {
      unit2Nodes.push({
        id: sectional2.id,
        quiz: sectional2,
        chapter: null,
        nodeType: 'CASTLE',
        emoji: '🛡️',
        shortLabel: 'Unit 2 Mock',
        xpReward: 80,
        guidePage: 16,
      });
    }

    const unit3Nodes: MapNode[] = [];
    if (fullMock) {
      unit3Nodes.push({
        id: fullMock.id,
        quiz: fullMock,
        chapter: chapterMap.get(10) ?? null,
        nodeType: 'BOSS',
        emoji: '👑',
        shortLabel: 'Final Mock',
        xpReward: 120,
        guidePage: 31,
      });
    }

    return [
      {
        unitNumber: 1,
        title: 'Unit 1: Digital Foundations & Office Tools',
        subtitle: 'Chapters 1–4 • Computers, Writing, Spreadsheets & Art',
        guidePage: 3,
        bannerClass: 'from-emerald-500 to-green-600 border-emerald-700',
        mascotMood: 'cheer' as const,
        mascotLabel: 'Go Unit 1!',
        nodes: unit1Nodes,
      },
      {
        unitNumber: 2,
        title: 'Unit 2: Slides, Safe Web, Logic & Coding',
        subtitle: 'Chapters 5–9 • Presentations, Web Safety, Logic & Scratch',
        guidePage: 16,
        bannerClass: 'from-sky-500 to-blue-600 border-blue-700',
        mascotMood: 'cheer' as const,
        mascotLabel: 'Keep Going!',
        nodes: unit2Nodes,
      },
      {
        unitNumber: 3,
        title: 'Unit 3: Class 5 Grand Championship',
        subtitle: 'Full Chapters 1–9 Exam • Earn the Class 5 IT Champion Crown',
        guidePage: 31,
        bannerClass: 'from-brandBlue-600 via-brandTeal-600 to-brandGreen-600 border-brandBlue-800',
        mascotMood: 'royal' as const,
        mascotLabel: 'Final Boss!',
        nodes: unit3Nodes,
      },
    ].filter((u) => u.nodes.length > 0);
  }, [chapterMap, sortedChapterQuizzes, sectional1, sectional2, fullMock]);

  const allNodes = useMemo(() => units.flatMap((u) => u.nodes), [units]);
  const nextActiveNodeId = useMemo(() => {
    const firstUnpassed = allNodes.find((n) => !n.quiz.passed);
    return firstUnpassed?.id ?? allNodes[0]?.id ?? null;
  }, [allNodes]);

  const totalPassed = allNodes.filter((n) => n.quiz.passed).length;

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playTap();
  };

  return (
    <div className="space-y-6">
      {/* Top Game Map Bar */}
      <div className="bg-white rounded-3xl border-2 border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
            <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
            {gamification.totalXp} XP
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-orange-50 border border-orange-200 text-orange-800 text-xs font-extrabold">
            <Flame className="h-4 w-4 fill-orange-400 text-orange-500" />
            {gamification.currentStreak}-Day Streak
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold">
            <Trophy className="h-4 w-4 text-emerald-600" />
            {totalPassed}/{allNodes.length} Levels Cleared
          </div>
        </div>

        <button
          type="button"
          onClick={toggleSound}
          aria-label={soundOn ? 'Mute sound effects' : 'Enable sound effects'}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border-2 text-xs font-extrabold transition-colors ${
            soundOn
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
          }`}
        >
          {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          {soundOn ? 'Sound Effects On' : 'Sound Muted'}
        </button>
      </div>

      {/* Duolingo-Style Winding Units */}
      <div className="space-y-10 max-w-3xl mx-auto">
        {units.map((unit) => (
          <section key={unit.unitNumber} className="space-y-6">
            {/* Unit Banner */}
            <div
              className={`rounded-3xl bg-gradient-to-r ${unit.bannerClass} border-b-4 p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
            >
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-white/80">
                  Section {unit.unitNumber}
                </p>
                <h2 className="text-xl font-extrabold">{unit.title}</h2>
                <p className="text-xs text-white/90 mt-0.5">{unit.subtitle}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  playTap();
                  onJumpToTextbook(unit.guidePage);
                }}
                className="bg-white/15 hover:bg-white/25 text-white border-white/40 rounded-2xl font-extrabold flex-shrink-0"
              >
                <BookOpen className="h-4 w-4 mr-1.5" /> Guidebook
              </Button>
            </div>

            {/* Winding Level Path + Companion Mascot */}
            <div className="relative py-2">
              <div className="hidden md:block absolute right-6 top-16">
                <DuoMascot mood={unit.mascotMood} label={unit.mascotLabel} />
              </div>

              <div className="flex flex-col items-center space-y-7">
                {unit.nodes.map((node, idx) => {
                  const offsetClass =
                    node.nodeType === 'BOSS'
                      ? 'sm:translate-x-0'
                      : S_CURVE_OFFSETS[idx % S_CURVE_OFFSETS.length];
                  const isPassed = node.quiz.passed;
                  const isPerfect = (node.quiz.bestScorePercent ?? 0) >= 100;
                  const isNextActive = node.id === nextActiveNodeId;
                  const isSelected = selectedNodeId === node.id;

                  const nodeColorClasses = isPerfect
                    ? 'bg-amber-400 border-amber-600 text-slate-900 ring-4 ring-amber-200'
                    : isPassed
                      ? 'bg-emerald-500 border-emerald-700 text-white'
                      : isNextActive
                        ? node.nodeType === 'BOSS'
                          ? 'bg-brandBlue-600 border-brandBlue-800 text-white ring-4 ring-brandBlue-200'
                          : node.nodeType === 'CASTLE'
                            ? 'bg-brandTeal-500 border-brandTeal-700 text-white ring-4 ring-brandTeal-200'
                            : 'bg-brandGreen-500 border-brandGreen-700 text-white ring-4 ring-brandGreen-200'
                        : node.nodeType === 'BOSS'
                          ? 'bg-brandBlue-100 border-brandBlue-300 text-brandBlue-900 hover:bg-brandBlue-200'
                          : node.nodeType === 'CASTLE'
                            ? 'bg-brandTeal-100 border-brandTeal-300 text-brandTeal-900 hover:bg-brandTeal-200'
                            : 'bg-white/80 border-brandTeal-200 text-ink-secondary hover:bg-brandGreen-50 hover:border-brandGreen-300';

                  return (
                    <div
                      key={node.id}
                      className={`relative flex flex-col items-center transition-transform ${offsetClass}`}
                    >
                      {/* Connector Dot Line */}
                      {idx > 0 && (
                        <div
                          aria-hidden="true"
                          className="h-5 w-1 border-l-4 border-dotted border-slate-300 -mt-6 mb-2"
                        />
                      )}

                      {/* Floating START Pill on Next Active Node */}
                      {isNextActive && (
                        <div className="mb-2 px-3 py-1 rounded-xl bg-white border-2 border-emerald-500 text-emerald-700 text-[11px] font-extrabold uppercase tracking-wide shadow-sm animate-duo-bounce">
                          START
                        </div>
                      )}

                      {/* Chunky 3D Circular Level Node */}
                      <button
                        type="button"
                        onClick={() => {
                          playNodeSelect();
                          setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                        }}
                        aria-label={`${node.quiz.title} (${isPassed ? 'Passed' : 'Ready'})`}
                        aria-expanded={isSelected}
                        className={`relative flex items-center justify-center rounded-full border-b-[6px] shadow-md transition-all active:translate-y-1 active:border-b-2 ${
                          node.nodeType === 'BOSS' ? 'w-24 h-24' : 'w-20 h-20'
                        } ${nodeColorClasses} ${isSelected ? 'scale-105' : 'hover:scale-105'}`}
                      >
                        <span className="text-3xl leading-none">{node.emoji}</span>

                        {/* Mastery Corner Badge */}
                        {isPerfect ? (
                          <span className="absolute -top-1.5 -right-1.5 h-7 w-7 rounded-full bg-yellow-300 border-2 border-white text-amber-900 flex items-center justify-center shadow-xs">
                            <Crown className="h-4 w-4" />
                          </span>
                        ) : isPassed ? (
                          <span className="absolute -top-1.5 -right-1.5 h-7 w-7 rounded-full bg-white border-2 border-emerald-500 text-emerald-600 flex items-center justify-center shadow-xs">
                            <Check className="h-4 w-4 stroke-[3]" />
                          </span>
                        ) : null}
                      </button>

                      {/* Node Label */}
                      <div className="mt-2 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-extrabold text-slate-800 shadow-xs">
                          {node.shortLabel}
                        </span>
                        {node.quiz.bestScorePercent !== null && (
                          <p className="text-[11px] font-bold text-emerald-700 mt-0.5">
                            Best: {node.quiz.bestScorePercent}%
                          </p>
                        )}
                      </div>

                      {/* Duolingo Floating Popover Card */}
                      {isSelected && (
                        <div className="mt-3 w-72 sm:w-80 rounded-3xl glass-elevated border-brandTeal-300/80 p-4 z-20 text-left space-y-3 animate-duo-pop">
                          <div className="flex items-center justify-between gap-2">
                            <Badge
                              variant={
                                node.nodeType === 'BOSS'
                                  ? 'teal'
                                  : node.nodeType === 'CASTLE'
                                    ? 'blue'
                                    : 'green'
                              }
                              size="sm"
                            >
                              {node.nodeType === 'BOSS'
                                ? 'Full Mock Exam'
                                : node.nodeType === 'CASTLE'
                                  ? 'Sectional Mock'
                                  : 'Chapter Quiz'}
                            </Badge>
                            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-600">
                              <Sparkles className="h-3.5 w-3.5" /> +{node.xpReward} XP
                            </span>
                          </div>

                          <div>
                            <h3 className="text-sm font-extrabold text-ink-primary leading-snug">
                              {node.quiz.title}
                            </h3>
                            {node.quiz.description && (
                              <p className="text-xs text-ink-secondary mt-1 line-clamp-2">
                                {node.quiz.description}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-ink-muted">
                            <span>{node.quiz.questionCount} Qs</span>
                            {node.quiz.timeLimitMinutes && (
                              <span className="inline-flex items-center gap-0.5">
                                • <Clock className="h-3 w-3" /> {node.quiz.timeLimitMinutes}m
                              </span>
                            )}
                            <span>
                              • Attempts {node.quiz.myAttemptCount}/{node.quiz.maxAttempts}
                            </span>
                            {node.nodeType !== 'CHAPTER' && (
                              <span className="inline-flex items-center gap-0.5 text-brandBlue-600">
                                • <Shield className="h-3 w-3" /> Exam Mode
                              </span>
                            )}
                          </div>

                          <div className="flex gap-2 pt-1">
                            <Button
                              variant="green"
                              size="sm"
                              className="flex-1 rounded-2xl font-extrabold border-b-4 border-emerald-700"
                              onClick={() => {
                                playTap();
                                onStartQuiz(node.quiz.id);
                              }}
                            >
                              {node.quiz.inProgressAttemptId
                                ? 'RESUME'
                                : node.quiz.passed
                                  ? `PLAY AGAIN (+${node.xpReward} XP)`
                                  : `START +${node.xpReward} XP`}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-2xl"
                              title="Read in Textbook"
                              onClick={() => {
                                playTap();
                                onJumpToTextbook(node.guidePage);
                              }}
                            >
                              <BookOpen className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
