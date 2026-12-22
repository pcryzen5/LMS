import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  HelpCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  checkQuizAnswer,
  CheckQuizAnswerResponse,
  getMyQuizAttempts,
  getQuizDetail,
  startQuizAttempt,
  submitQuizAttempt,
} from '../../services/assessmentApi';
import { QuizAttemptRecord, QuizDetail, QuizQuestion } from '../../types';
import {
  isSoundEnabled,
  playCombo,
  playCorrect,
  playLevelComplete,
  playTap,
  playWrong,
  setSoundEnabled,
} from '../../utils/duolingoSounds';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorState } from '../ui/ErrorState';
import { Input } from '../ui/Input';
import { ConfettiBurst } from './ConfettiBurst';

interface DuolingoQuizRunnerProps {
  quizId: string;
  onBack: () => void;
  onQuizCompleted: () => void;
}

const PRAISE_WORDS = [
  'Awesome!',
  'Super sharp!',
  'Nailed it!',
  'Brilliant!',
  'Spot on!',
  'Genius move!',
];

function resolveOptionText(question: QuizQuestion, value: string | null | undefined): string {
  if (!value) return 'No answer selected';
  const matched = question.options?.find(
    (opt) => opt.id.trim().toLowerCase() === value.trim().toLowerCase()
  );
  if (matched) return matched.text;
  if (question.type === 'TRUE_FALSE') {
    return value.trim().toLowerCase() === 'true' ? 'True' : 'False';
  }
  return value;
}

const RunnerMascot: React.FC<{
  mood: 'idle' | 'correct' | 'wrong' | 'victory';
}> = ({ mood }) => {
  const bg =
    mood === 'correct' || mood === 'victory'
      ? 'from-emerald-400 to-green-600 border-emerald-800'
      : mood === 'wrong'
        ? 'from-amber-400 to-orange-500 border-orange-700'
        : 'from-sky-400 to-blue-600 border-blue-800';

  return (
    <div
      className={`h-11 w-11 rounded-2xl bg-gradient-to-br ${bg} border-b-4 flex items-center justify-center flex-shrink-0 shadow-xs transition-transform ${
        mood === 'correct' || mood === 'victory' ? 'scale-110' : ''
      }`}
      aria-hidden="true"
    >
      <span className="text-xl leading-none">
        {mood === 'victory' ? '🥳' : mood === 'correct' ? '🌟' : mood === 'wrong' ? '💪' : '🦉'}
      </span>
    </div>
  );
};

export const DuolingoQuizRunner: React.FC<DuolingoQuizRunnerProps> = ({
  quizId,
  onBack,
  onQuizCompleted,
}) => {
  const { success, error: showError } = useToast();

  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<QuizAttemptRecord | null>(null);
  const [latestResult, setLatestResult] = useState<QuizAttemptRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checkedByQuestion, setCheckedByQuestion] = useState<
    Record<string, CheckQuizAnswerResponse>
  >({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Duolingo gamification HUD state during active lesson
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [hearts, setHearts] = useState<number>(5);
  const [combo, setCombo] = useState<number>(0);
  const [bestCombo, setBestCombo] = useState<number>(0);
  const [sessionXp, setSessionXp] = useState<number>(0);
  const [floatingXpKey, setFloatingXpKey] = useState<number>(0);
  const [lastXpPop, setLastXpPop] = useState<number>(0);
  const [shakeCard, setShakeCard] = useState<boolean>(false);
  const [showConfetti, setShowConfetti] = useState<boolean>(false);
  const [missedQuestionIds, setMissedQuestionIds] = useState<string[]>([]);

  // Local "Practice Missed Questions" mastery drill after finishing a quiz
  const [practiceIds, setPracticeIds] = useState<string[] | null>(null);
  const [practiceIdx, setPracticeIdx] = useState<number>(0);
  const [practiceAnswer, setPracticeAnswer] = useState<string>('');
  const [practiceFeedback, setPracticeFeedback] = useState<{
    correct: boolean;
    expectedText: string;
    explanation: string | null;
  } | null>(null);

  const loadQuizData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [quizDetail, myAttempts] = await Promise.all([
        getQuizDetail(quizId),
        getMyQuizAttempts(quizId),
      ]);
      setQuiz(quizDetail);
      setAttempts(myAttempts);
      const ongoing = myAttempts.find((a) => a.status === 'IN_PROGRESS') ?? null;
      setActiveAttempt(ongoing);

      if (ongoing && ongoing.answers && ongoing.answers.length > 0) {
        const restoredAnswers: Record<string, string> = {};
        const restoredChecked: Record<string, CheckQuizAnswerResponse> = {};
        for (const a of ongoing.answers) {
          restoredAnswers[a.questionId] = a.response;
          if (a.isCorrect !== null) {
            restoredChecked[a.questionId] = {
              questionId: a.questionId,
              response: a.response,
              isCorrect: Boolean(a.isCorrect),
              pointsAwarded: a.pointsAwarded ?? 0,
              correctAnswer: a.correctAnswer ?? '',
              explanation: a.explanation ?? a.feedback ?? null,
              feedback: a.feedback,
              alreadyChecked: true,
            };
          }
        }
        setAnswers(restoredAnswers);
        setCheckedByQuestion(restoredChecked);
      }

      const lastGraded =
        myAttempts.find((a) => a.status === 'GRADED' && a.resultsReleased) ?? null;
      setLatestResult((prev) => prev ?? lastGraded);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load quiz');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    setLatestResult(null);
    setAnswers({});
    setCheckedByQuestion({});
    setCurrentIndex(0);
    setHearts(5);
    setCombo(0);
    setBestCombo(0);
    setSessionXp(0);
    setMissedQuestionIds([]);
    setPracticeIds(null);
    setShowConfetti(false);
    void loadQuizData();
  }, [loadQuizData]);

  useEffect(() => {
    if (!activeAttempt?.expiresAt) {
      setRemainingSeconds(null);
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(activeAttempt.expiresAt!).getTime() - Date.now()) / 1000)
      );
      setRemainingSeconds(diff);
    };
    updateTimer();
    const timerId = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timerId);
  }, [activeAttempt]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playTap();
  };

  const isMock = Boolean(quiz?.title.toLowerCase().includes('mock'));
  const questions = quiz?.questions ?? [];
  const currentQuestion = questions[currentIndex];
  const currentChecked = currentQuestion ? checkedByQuestion[currentQuestion.id] : undefined;

  const handleStart = async () => {
    playTap();
    setSubmitting(true);
    try {
      const res = await startQuizAttempt(quizId);
      setActiveAttempt(res.attempt);
      setLatestResult(null);
      setAnswers({});
      setCheckedByQuestion({});
      setCurrentIndex(0);
      setHearts(5);
      setCombo(0);
      setBestCombo(0);
      setSessionXp(0);
      setMissedQuestionIds([]);
      setPracticeIds(null);
      setShowConfetti(false);
      success(res.resumed ? 'Resumed your active quest!' : "Let's go! Quest started!");
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not start quiz');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckCurrent = useCallback(async () => {
    if (!quiz || !activeAttempt || !currentQuestion || checking || currentChecked) return;
    const response = answers[currentQuestion.id] ?? '';
    if (!response.trim()) return;

    setChecking(true);
    try {
      const result = await checkQuizAnswer(quizId, activeAttempt.id, {
        questionId: currentQuestion.id,
        response,
      });
      setCheckedByQuestion((prev) => ({ ...prev, [currentQuestion.id]: result }));

      if (result.isCorrect) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setBestCombo((b) => Math.max(b, nextCombo));
        const xpGain = 10 + (nextCombo >= 3 ? 5 : 0);
        setSessionXp((prev) => prev + xpGain);
        setLastXpPop(xpGain);
        setFloatingXpKey((k) => k + 1);
        if (nextCombo >= 3) {
          playCombo();
        } else {
          playCorrect(nextCombo);
        }
      } else {
        setCombo(0);
        setHearts((h) => Math.max(0, h - 1));
        setMissedQuestionIds((prev) =>
          prev.includes(currentQuestion.id) ? prev : [...prev, currentQuestion.id]
        );
        setShakeCard(true);
        window.setTimeout(() => setShakeCard(false), 420);
        playWrong();
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not check answer');
    } finally {
      setChecking(false);
    }
  }, [quiz, activeAttempt, currentQuestion, checking, currentChecked, answers, quizId, combo, showError]);

  const handleSubmit = useCallback(async () => {
    if (!quiz || !activeAttempt || submitting) return;
    setSubmitting(true);
    try {
      const payloadAnswers = quiz.questions.map((q) => ({
        questionId: q.id,
        response: answers[q.id] ?? '',
      }));
      const res = await submitQuizAttempt(quizId, activeAttempt.id, {
        answers: payloadAnswers,
        idempotencyKey: `class5-ui-${activeAttempt.id}`,
      });
      setActiveAttempt(null);
      setLatestResult(res.attempt);
      await loadQuizData();
      onQuizCompleted();
      if (res.attempt.passed) {
        playLevelComplete();
        setShowConfetti(true);
        success(`Woohoo! You scored ${res.attempt.scorePercent}% and cleared the level!`);
      } else {
        playWrong();
        success(`Quiz submitted (${res.attempt.scorePercent}%). Review the explanations below!`);
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to submit quiz');
    } finally {
      setSubmitting(false);
    }
  }, [quiz, activeAttempt, submitting, answers, quizId, loadQuizData, onQuizCompleted, success, showError]);

  const handleContinueAfterCheck = useCallback(() => {
    playTap();
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      void handleSubmit();
    }
  }, [currentIndex, questions.length, handleSubmit]);

  // Keyboard shortcuts (1-4 select option, Enter checks/continues) in guided quiz mode
  useEffect(() => {
    if (!activeAttempt || !currentQuestion || isMock) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const opts =
        currentQuestion.options ||
        (currentQuestion.type === 'TRUE_FALSE'
          ? [
              { id: 'true', text: 'True' },
              { id: 'false', text: 'False' },
            ]
          : []);

      if (!currentChecked && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number.parseInt(e.key, 10) - 1;
        if (opts[idx]) {
          playTap();
          setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opts[idx].id }));
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (currentChecked) {
          handleContinueAfterCheck();
        } else if (answers[currentQuestion.id]?.trim()) {
          void handleCheckCurrent();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeAttempt,
    currentQuestion,
    currentChecked,
    isMock,
    answers,
    handleCheckCurrent,
    handleContinueAfterCheck,
  ]);

  if (loading) {
    return (
      <Card className="p-10 text-center rounded-3xl">
        <div className="h-10 w-10 rounded-full border-4 border-brandTeal-500 border-t-transparent animate-spin mx-auto mb-3" />
        <p className="text-sm font-bold text-ink-secondary">Loading your interactive quest...</p>
      </Card>
    );
  }

  if (errorMsg || !quiz) {
    return (
      <ErrorState
        title="Challenge Unavailable"
        message={errorMsg || 'Quiz not found'}
        onRetry={loadQuizData}
      />
    );
  }

  const answeredCount = questions.filter((q) => Boolean(answers[q.id]?.trim())).length;
  const attemptsLeft = Math.max(0, quiz.maxAttempts - attempts.length);

  const missedQuestionsForDrill =
    latestResult?.answers
      ?.filter((a) => a.isCorrect === false)
      .map((a) => a.questionId) ?? missedQuestionIds;

  const activePracticeQuestion =
    practiceIds && practiceIds[practiceIdx]
      ? questions.find((q) => q.id === practiceIds[practiceIdx]) ?? null
      : null;

  const mascotMood: 'idle' | 'correct' | 'wrong' | 'victory' = latestResult?.passed
    ? 'victory'
    : currentChecked
      ? currentChecked.isCorrect
        ? 'correct'
        : 'wrong'
      : 'idle';

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <ConfettiBurst active={showConfetti} />

      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            playTap();
            onBack();
          }}
          className="rounded-2xl"
        >
          <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Level Map
        </Button>

        <div className="flex items-center gap-2">
          <Badge variant={isMock ? 'teal' : 'green'}>
            {isMock ? 'Timed Mock Exam' : 'Guided Lesson Quiz'}
          </Badge>
          {quiz.timeLimitMinutes && (
            <Badge variant="blue">
              <Clock className="h-3.5 w-3.5 mr-1 inline" /> {quiz.timeLimitMinutes} min
            </Badge>
          )}
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundOn ? 'Mute sound' : 'Unmute sound'}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            title={soundOn ? 'Sound On' : 'Sound Muted'}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Intro Banner when not currently in an attempt */}
      {!activeAttempt && !practiceIds && (
        <div
          className={`rounded-3xl p-6 text-white shadow-glass-lg border border-white/25 ${
            isMock
              ? 'bg-gradient-to-br from-brandBlue-700 via-brandBlue-600 to-brandTeal-600'
              : 'glass-hero'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-xs font-extrabold uppercase tracking-wide">
                <Sparkles className="h-3.5 w-3.5" />
                {isMock ? 'Checkpoint Exam Pattern' : 'Duolingo Guided Quiz Pattern'}
              </span>
              <h2 className="text-2xl font-extrabold">{quiz.title}</h2>
              {quiz.description && <p className="text-sm text-white/90">{quiz.description}</p>}
              <div className="flex flex-wrap gap-2 text-xs font-bold pt-1">
                <span className="bg-white/20 px-3 py-1 rounded-xl">
                  {questions.length} Questions
                </span>
                <span className="bg-white/20 px-3 py-1 rounded-xl">
                  Pass: {quiz.passingScorePercent}%
                </span>
                <span className="bg-white/20 px-3 py-1 rounded-xl">
                  Attempts Left: {attemptsLeft}/{quiz.maxAttempts}
                </span>
                {!isMock && (
                  <span className="bg-white/20 px-3 py-1 rounded-xl">
                    5 Hearts • Instant Check & Combo XP
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col items-stretch sm:items-end gap-2">
              <Button
                size="lg"
                onClick={handleStart}
                isLoading={submitting}
                disabled={attemptsLeft <= 0}
                className="bg-yellow-400 hover:bg-yellow-300 text-slate-900 font-extrabold rounded-2xl shadow-md border-b-4 border-yellow-600"
              >
                {attemptsLeft <= 0
                  ? 'All Attempts Used'
                  : attempts.length > 0
                    ? 'Play Again →'
                    : 'Start Lesson →'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE ATTEMPT RUNNER */}
      {activeAttempt && currentQuestion && (
        <div
          className={`glass-surface rounded-3xl p-5 sm:p-7 space-y-6 ${
            shakeCard ? 'animate-duo-shake' : ''
          }`}
        >
          {/* Duolingo Top HUD: Mascot + Glossy Progress Bar + Hearts/Combo/Timer */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <RunnerMascot mood={mascotMood} />

            <div className="flex-1 min-w-[180px] space-y-1.5">
              <div className="flex justify-between text-xs font-extrabold text-slate-600">
                <span>
                  Question {currentIndex + 1} of {questions.length}
                </span>
                {!isMock ? (
                  <span className="text-emerald-700">+{sessionXp} Session XP</span>
                ) : (
                  <span>{answeredCount} answered</span>
                )}
              </div>
              <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 to-green-500 rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      ((currentIndex + (currentChecked ? 1 : 0)) / questions.length) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-shrink-0">
              {!isMock && (
                <>
                  {combo >= 2 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-2xl bg-orange-100 text-orange-700 border border-orange-300 text-xs font-extrabold animate-duo-pop">
                      <Zap className="h-3.5 w-3.5 fill-orange-500 text-orange-500" /> {combo}x Combo
                    </span>
                  )}
                  <div
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-extrabold"
                    title="Hearts (with Practice Shield so you can always finish!)"
                  >
                    <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
                    <span>{hearts > 0 ? hearts : '🛡️'}</span>
                  </div>
                </>
              )}

              {remainingSeconds !== null && (
                <div
                  className={`px-3 py-1.5 rounded-2xl font-extrabold text-xs flex items-center gap-1.5 border-2 ${
                    remainingSeconds < 60
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-sky-50 text-sky-800 border-sky-200'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}
                </div>
              )}
            </div>
          </div>

          {/* Mock Test Navigator Pills (Exam Mode) */}
          {isMock && (
            <div className="flex flex-wrap gap-1.5">
              {questions.map((q, idx) => {
                const isAnswered = Boolean(answers[q.id]?.trim());
                const isSelected = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      playTap();
                      setCurrentIndex(idx);
                    }}
                    className={`h-8 w-8 rounded-xl text-xs font-extrabold transition-all border-2 ${
                      isSelected
                        ? 'bg-brandBlue-600 text-white border-brandBlue-700 scale-105'
                        : isAnswered
                          ? 'bg-brandTeal-50 text-brandTeal-700 border-brandTeal-300'
                          : 'bg-white/75 text-ink-muted border-[var(--glass-border)] hover:bg-white'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          )}

          {/* Question Prompt & Floating XP */}
          <div className="relative space-y-4">
            {floatingXpKey > 0 && lastXpPop > 0 && currentChecked?.isCorrect && (
              <div
                key={floatingXpKey}
                className="absolute right-2 -top-4 px-3 py-1 rounded-full bg-yellow-300 text-slate-900 text-xs font-extrabold shadow-md animate-duo-float-up pointer-events-none"
              >
                +{lastXpPop} XP!
              </div>
            )}

            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
              {currentQuestion.prompt}
            </h3>

            {(currentQuestion.type === 'MULTIPLE_CHOICE' ||
              currentQuestion.type === 'TRUE_FALSE') && (
              <div className="grid grid-cols-1 gap-3">
                {(
                  currentQuestion.options || [
                    { id: 'true', text: 'True' },
                    { id: 'false', text: 'False' },
                  ]
                ).map((opt, optIdx) => {
                  const isChosen = answers[currentQuestion.id] === opt.id;
                  const isLocked = Boolean(currentChecked);
                  const isCorrectOpt =
                    isLocked &&
                    currentChecked?.correctAnswer.trim().toLowerCase() ===
                      opt.id.trim().toLowerCase();
                  const isWrongChosen = isLocked && isChosen && !currentChecked?.isCorrect;
                  const keyNum = String(optIdx + 1);

                  let cardStyle =
                    'bg-white border-slate-200 hover:border-sky-300 hover:bg-sky-50/40 border-b-4';
                  let badgeStyle = 'bg-slate-100 text-slate-700';

                  if (isCorrectOpt) {
                    cardStyle =
                      'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200 border-b-4';
                    badgeStyle = 'bg-emerald-500 text-white';
                  } else if (isWrongChosen) {
                    cardStyle = 'bg-rose-50 border-rose-400 ring-2 ring-rose-200 border-b-4';
                    badgeStyle = 'bg-rose-500 text-white';
                  } else if (isChosen) {
                    cardStyle =
                      'bg-sky-50 border-sky-500 shadow-sm ring-2 ring-sky-200 border-b-4';
                    badgeStyle = 'bg-sky-500 text-white';
                  }

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        playTap();
                        setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt.id }));
                      }}
                      className={`w-full flex items-center gap-3.5 p-4 rounded-2xl border-2 text-left transition-all ${cardStyle} ${
                        isLocked ? 'cursor-default' : 'active:translate-y-0.5'
                      }`}
                    >
                      <span
                        className={`h-8 w-8 rounded-xl flex items-center justify-center text-xs font-extrabold flex-shrink-0 ${badgeStyle}`}
                      >
                        {keyNum}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-slate-800 flex-1">
                        {opt.text}
                      </span>
                      {isCorrectOpt && (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 flex-shrink-0" />
                      )}
                      {isWrongChosen && (
                        <XCircle className="h-5 w-5 text-rose-500 flex-shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'SHORT_ANSWER' && (
              <Input
                disabled={Boolean(currentChecked)}
                value={answers[currentQuestion.id] ?? ''}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))
                }
                placeholder="Type your answer here..."
              />
            )}
          </div>

          {/* GUIDED MODE: Instant Slide-Up Check Feedback Banner */}
          {!isMock && currentChecked && (
            <div
              className={`rounded-2xl border-2 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-duo-pop ${
                currentChecked.isCorrect
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-rose-50 border-rose-300 text-rose-950'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-extrabold text-base">
                  {currentChecked.isCorrect ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      <span>
                        {PRAISE_WORDS[currentIndex % PRAISE_WORDS.length]}
                        {combo >= 2 ? ` (${combo}x Combo!)` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-rose-600" />
                      <span>
                        Not quite! Correct answer:{' '}
                        <strong>
                          {resolveOptionText(currentQuestion, currentChecked.correctAnswer)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
                {currentChecked.explanation && (
                  <p className="text-xs sm:text-sm opacity-90">{currentChecked.explanation}</p>
                )}
              </div>

              <Button
                variant={currentChecked.isCorrect ? 'green' : 'primary'}
                onClick={handleContinueAfterCheck}
                isLoading={submitting}
                className="rounded-2xl font-extrabold border-b-4 flex-shrink-0"
              >
                {currentIndex < questions.length - 1 ? 'CONTINUE →' : 'FINISH LESSON ✓'}
              </Button>
            </div>
          )}

          {/* Bottom Action Bar */}
          {!isMock ? (
            !currentChecked && (
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <span className="text-xs text-slate-400 font-semibold hidden sm:inline">
                  Tip: Press keys 1–4 to pick and Enter to check!
                </span>
                <Button
                  variant="green"
                  disabled={!answers[currentQuestion.id]?.trim()}
                  isLoading={checking}
                  onClick={handleCheckCurrent}
                  className="ml-auto rounded-2xl font-extrabold px-8 border-b-4 border-emerald-700"
                >
                  CHECK
                </Button>
              </div>
            )
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <Button
                variant="outline"
                disabled={currentIndex === 0}
                onClick={() => {
                  playTap();
                  setCurrentIndex((i) => Math.max(0, i - 1));
                }}
              >
                <ArrowLeft className="h-4 w-4 mr-1.5" /> Previous
              </Button>

              <div className="flex items-center gap-2">
                {currentIndex < questions.length - 1 ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      playTap();
                      setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
                    }}
                  >
                    Next Question <ArrowRight className="h-4 w-4 ml-1.5" />
                  </Button>
                ) : (
                  <Button
                    variant="green"
                    onClick={handleSubmit}
                    isLoading={submitting}
                    className="font-extrabold px-6 rounded-2xl border-b-4 border-emerald-700"
                  >
                    Submit Mock Exam ✓
                  </Button>
                )}
                {currentIndex < questions.length - 1 && answeredCount === questions.length && (
                  <Button variant="green" onClick={handleSubmit} isLoading={submitting}>
                    Submit All
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MISSED QUESTIONS PRACTICE DRILL (Duolingo mistake review loop) */}
      {practiceIds && activePracticeQuestion && (
        <div className="bg-white rounded-3xl border-2 border-amber-300 shadow-lg p-6 space-y-5 animate-duo-pop">
          <div className="flex items-center justify-between">
            <Badge variant="yellow">
              Mistake Review {practiceIdx + 1}/{practiceIds.length}
            </Badge>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPracticeIds(null);
                setPracticeFeedback(null);
              }}
            >
              Exit Review
            </Button>
          </div>
          <h3 className="text-lg font-extrabold text-slate-900">
            {activePracticeQuestion.prompt}
          </h3>
          <div className="grid grid-cols-1 gap-2.5">
            {(
              activePracticeQuestion.options || [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(practiceFeedback)}
                onClick={() => {
                  playTap();
                  setPracticeAnswer(opt.id);
                }}
                className={`p-3.5 rounded-2xl border-2 text-left text-sm font-bold ${
                  practiceAnswer === opt.id
                    ? 'bg-amber-50 border-amber-500'
                    : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.text}
              </button>
            ))}
          </div>

          {practiceFeedback ? (
            <div
              className={`p-4 rounded-2xl border-2 space-y-2 ${
                practiceFeedback.correct
                  ? 'bg-emerald-50 border-emerald-300'
                  : 'bg-rose-50 border-rose-300'
              }`}
            >
              <p className="text-sm font-extrabold">
                {practiceFeedback.correct
                  ? 'Great recovery! You got it right!'
                  : `Correct answer: ${practiceFeedback.expectedText}`}
              </p>
              {practiceFeedback.explanation && (
                <p className="text-xs text-slate-700">{practiceFeedback.explanation}</p>
              )}
              <Button
                variant="green"
                size="sm"
                onClick={() => {
                  playTap();
                  setPracticeFeedback(null);
                  setPracticeAnswer('');
                  if (practiceIdx + 1 < practiceIds.length) {
                    setPracticeIdx((i) => i + 1);
                  } else {
                    playLevelComplete();
                    setPracticeIds(null);
                    success('Mistake review complete! Ready to beat your score!');
                  }
                }}
              >
                {practiceIdx + 1 < practiceIds.length ? 'Next Mistake →' : 'Finish Review ✓'}
              </Button>
            </div>
          ) : (
            <Button
              variant="green"
              disabled={!practiceAnswer}
              onClick={() => {
                const ansRecord = latestResult?.answers?.find(
                  (a) => a.questionId === activePracticeQuestion.id
                );
                const expected = ansRecord?.correctAnswer ?? '';
                const isRight =
                  practiceAnswer.trim().toLowerCase() === expected.trim().toLowerCase();
                if (isRight) playCorrect(2);
                else playWrong();
                setPracticeFeedback({
                  correct: isRight,
                  expectedText: resolveOptionText(activePracticeQuestion, expected),
                  explanation: ansRecord?.explanation ?? ansRecord?.feedback ?? null,
                });
              }}
            >
              Check Review Answer
            </Button>
          )}
        </div>
      )}

      {/* POST-SUBMISSION CELEBRATION & EXPLANATIONS */}
      {!activeAttempt && !practiceIds && latestResult && latestResult.resultsReleased && (
        <div className="space-y-4 animate-duo-pop">
          <div
            className={`rounded-3xl border-2 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              latestResult.passed
                ? 'bg-gradient-to-r from-emerald-50 to-green-50 border-emerald-300'
                : 'bg-amber-50 border-amber-300'
            }`}
          >
            <div className="flex items-center gap-4">
              <div
                className={`h-14 w-14 rounded-2xl flex items-center justify-center text-white shadow-sm flex-shrink-0 ${
                  latestResult.passed ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              >
                {latestResult.passed ? (
                  <Trophy className="h-8 w-8" />
                ) : (
                  <RotateCcw className="h-8 w-8" />
                )}
              </div>
              <div>
                <h3 className="text-xl font-extrabold text-slate-900">
                  {latestResult.passed
                    ? 'Level Complete! Fantastic Job!'
                    : 'Good Effort! Review & Level Up!'}
                </h3>
                <p className="text-sm text-slate-700 mt-0.5">
                  Attempt #{latestResult.attemptNumber}:{' '}
                  <strong>
                    {latestResult.scoreEarned}/{latestResult.maxScore} points (
                    {latestResult.scorePercent}%)
                  </strong>{' '}
                  • Pass target: {quiz.passingScorePercent}%
                  {bestCombo >= 2 && ` • Best Combo: ${bestCombo}x`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {missedQuestionsForDrill.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    playTap();
                    setPracticeIds(missedQuestionsForDrill);
                    setPracticeIdx(0);
                    setPracticeAnswer('');
                    setPracticeFeedback(null);
                  }}
                  className="rounded-2xl font-bold border-amber-300 text-amber-900 bg-white"
                >
                  <Flame className="h-4 w-4 mr-1.5 text-orange-500" />
                  Practice Missed ({missedQuestionsForDrill.length})
                </Button>
              )}
              {attemptsLeft > 0 && (
                <Button
                  variant="green"
                  onClick={handleStart}
                  isLoading={submitting}
                  className="rounded-2xl font-extrabold border-b-4 border-emerald-700"
                >
                  <RotateCcw className="h-4 w-4 mr-1.5" /> Play Again
                </Button>
              )}
            </div>
          </div>

          <Card
            title="Answer Review & Textbook Explanations"
            subtitle="See why each answer is right so you remember it forever"
            className="rounded-3xl"
          >
            <div className="space-y-4">
              {questions.map((q, idx) => {
                const ans = latestResult.answers?.find((a) => a.questionId === q.id);
                const isCorrect = ans?.isCorrect === true;
                return (
                  <div
                    key={q.id}
                    className={`p-4 rounded-2xl border-2 space-y-2 ${
                      isCorrect
                        ? 'bg-emerald-50/50 border-emerald-200'
                        : 'bg-rose-50/50 border-rose-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900">
                        {idx + 1}. {q.prompt}
                      </p>
                      {isCorrect ? (
                        <Badge variant="green" size="sm">
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1 inline" /> Correct
                        </Badge>
                      ) : (
                        <Badge variant="red" size="sm">
                          <XCircle className="h-3.5 w-3.5 mr-1 inline" /> Review
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs space-y-1 text-slate-700">
                      <p>
                        <strong>Your answer:</strong> {resolveOptionText(q, ans?.response)}
                      </p>
                      {!isCorrect && ans?.correctAnswer && (
                        <p className="text-emerald-800">
                          <strong>Correct answer:</strong>{' '}
                          {resolveOptionText(q, ans.correctAnswer)}
                        </p>
                      )}
                    </div>
                    {(ans?.explanation || ans?.feedback) && (
                      <div className="mt-2 p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
                        <HelpCircle className="h-4 w-4 text-sky-600 flex-shrink-0 mt-0.5" />
                        <span>
                          <strong>Why:</strong> {ans.explanation || ans.feedback}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {/* Attempt Selector History */}
      {!activeAttempt && !practiceIds && attempts.length > 1 && (
        <Card title="Past Attempts" className="rounded-3xl">
          <div className="flex flex-wrap gap-2">
            {attempts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  playTap();
                  setLatestResult(a);
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                  latestResult?.id === a.id
                    ? 'bg-brandGreen-600 text-white border-brandGreen-700'
                    : 'glass-control text-ink-secondary'
                }`}
              >
                Attempt #{a.attemptNumber}: {a.scorePercent ?? '--'}%{' '}
                {a.passed ? '✓' : ''}
              </button>
            ))}
          </div>
        </Card>
      )}

      {!activeAttempt && isMock && (
        <p className="text-center text-xs text-ink-muted flex items-center justify-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-brandBlue-600" />
          Mock tests simulate real exam timing — explanations unlock right after you submit.
        </p>
      )}
    </div>
  );
};
