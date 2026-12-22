import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  PlayCircle,
  Trophy,
} from 'lucide-react';
import React from 'react';
import {
  Class5BadgeView,
  Class5Chapter,
  Class5QuizCard,
  Class5VideoLectureSlot,
} from '../../services/class5Api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface QuestPathMapProps {
  chapters: Class5Chapter[];
  videoLectures: Class5VideoLectureSlot[];
  chapterQuizzes: Class5QuizCard[];
  mockTests: Class5QuizCard[];
  badges: Class5BadgeView[];
  onOpenTextbookPage: (page: number) => void;
  onOpenVideoSlot: (slot: number) => void;
  onOpenQuiz: (quizId: string) => void;
}

export const QuestPathMap: React.FC<QuestPathMapProps> = ({
  chapters,
  videoLectures,
  chapterQuizzes,
  mockTests,
  badges,
  onOpenTextbookPage,
  onOpenVideoSlot,
  onOpenQuiz,
}) => {
  const earnedBadges = badges.filter((b) => b.earned);

  return (
    <div className="space-y-8">
      {/* Winding Chapter Quest Path */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">
              Your Class 5 Adventure Map
            </h2>
            <p className="text-sm text-slate-600">
              Read chapters, watch video lectures, and pass quizzes to earn XP & badges!
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {chapters.map((ch) => {
            const video = videoLectures.find((v) => v.chapterNumber === ch.chapterNumber);
            const quiz = chapterQuizzes.find((q) => q.chapterNumber === ch.chapterNumber);
            const readDone = ch.completed;
            const quizDone = Boolean(quiz?.passed);
            const videoDone = video?.lessonProgressStatus === 'COMPLETED';
            const stars = [readDone, videoDone, quizDone].filter(Boolean).length;

            return (
              <div
                key={ch.slug}
                className={`rounded-3xl border-2 p-5 transition-all shadow-sm ${
                  readDone && (quiz ? quizDone : true)
                    ? 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-300'
                    : 'bg-white border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <div className="h-12 w-12 rounded-2xl bg-emerald-100 text-2xl flex items-center justify-center flex-shrink-0 shadow-xs">
                      {ch.emoji}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                          {ch.chapterNumber <= 9 ? `Chapter ${ch.chapterNumber}` : 'Final Guide'} •{' '}
                          {ch.theme}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
                        {ch.title.replace(/^Chapter \d+:\s*/i, '')}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">{ch.summary}</p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <Badge variant={stars > 0 ? 'green' : 'gray'} size="sm">
                      {'⭐'.repeat(Math.max(1, stars))} {stars}/3
                    </Badge>
                  </div>
                </div>

                {/* Mastery Pills */}
                <div className="flex flex-wrap items-center gap-2 mt-4">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      readDone
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {readDone && <CheckCircle2 className="h-3 w-3" />}
                    Pages {ch.startPage}–{ch.endPage}
                  </span>
                  {video && (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        videoDone
                          ? 'bg-emerald-100 text-emerald-800'
                          : video.available
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {video.available ? '🎬 Video Ready' : '⏳ Video Soon'}
                    </span>
                  )}
                  {quiz && (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        quizDone
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {quizDone
                        ? `✓ Quiz ${quiz.bestScorePercent ?? 100}%`
                        : `${quiz.questionCount} Qs Quiz`}
                    </span>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-slate-100">
                  <Button
                    size="sm"
                    variant="green"
                    onClick={() => onOpenTextbookPage(ch.startPage)}
                  >
                    <BookOpen className="h-3.5 w-3.5 mr-1.5" /> Read Textbook
                  </Button>
                  {video?.available && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenVideoSlot(video.slot)}
                    >
                      <PlayCircle className="h-3.5 w-3.5 mr-1.5" /> Watch Video
                    </Button>
                  )}
                  {quiz && (
                    <Button
                      size="sm"
                      variant={quizDone ? 'outline' : 'primary'}
                      onClick={() => onOpenQuiz(quiz.id)}
                    >
                      <ClipboardCheck className="h-3.5 w-3.5 mr-1.5" />{' '}
                      {quizDone ? 'Review Quiz' : 'Start Quiz'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mock Tests Spotlight */}
      {mockTests.length > 0 && (
        <Card
          title="Class 5 Mock Tests (Sectional & Full Exam)"
          subtitle="Test your full skills across chapters with instant explanations"
          className="bg-gradient-to-r from-brandBlue-50/90 via-brandTeal-50/90 to-brandGreen-50/90 rounded-3xl border border-brandTeal-200/80"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {mockTests.map((mt) => (
              <div
                key={mt.id}
                className="glass-surface rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={mt.kind === 'FULL_MOCK' ? 'teal' : 'blue'} size="sm">
                      {mt.kind === 'FULL_MOCK' ? 'Full Mock Test' : 'Sectional Mock'}
                    </Badge>
                    {mt.passed && (
                      <Badge variant="green" size="sm">
                        Passed {mt.bestScorePercent}%
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-sm font-extrabold text-ink-primary">{mt.title}</h3>
                  <p className="text-xs text-ink-secondary line-clamp-2">{mt.description}</p>
                  <p className="text-[11px] font-semibold text-ink-muted">
                    {mt.questionCount} Questions • {mt.timeLimitMinutes ?? 15} mins
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={mt.passed ? 'outline' : 'primary'}
                  onClick={() => onOpenQuiz(mt.id)}
                  className="w-full"
                >
                  <Trophy className="h-3.5 w-3.5 mr-1.5" />
                  {mt.passed ? 'Retake / Review' : 'Start Mock Test'}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Badges Trophy Shelf */}
      <Card
        title={`Trophy & Badge Shelf (${earnedBadges.length}/${badges.length} Unlocked)`}
        subtitle="Complete chapters, watch videos, and ace quizzes to collect them all!"
        className="rounded-3xl"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {badges.map((badge) => (
            <div
              key={badge.code}
              className={`rounded-2xl border-2 p-3 text-center space-y-1.5 transition-all ${
                badge.earned
                  ? 'bg-amber-50/70 border-amber-300 shadow-xs'
                  : 'bg-slate-50 border-slate-200 opacity-65'
              }`}
            >
              <div className="text-2xl flex items-center justify-center">
                {badge.earned ? (
                  <span>{badge.emoji}</span>
                ) : (
                  <span className="inline-flex h-8 w-8 rounded-full bg-slate-200 text-slate-500 items-center justify-center">
                    <Lock className="h-4 w-4" />
                  </span>
                )}
              </div>
              <p className="text-xs font-extrabold text-slate-900 leading-tight">{badge.title}</p>
              <p className="text-[10px] text-slate-600 leading-snug">{badge.description}</p>
              {badge.earned && (
                <div className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                  <Award className="h-3 w-3" /> Unlocked
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
