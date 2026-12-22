import { CheckCircle2, Clock, Pencil, Plus, Send, Trash2, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  addQuizQuestion,
  deleteQuizQuestion,
  getMyQuizAttempts,
  getQuizDetail,
  listQuizAttemptsForStaff,
  startQuizAttempt,
  submitQuizAttempt,
  updateQuiz,
  updateQuizQuestion,
} from '../../services/assessmentApi';
import { QuestionOption, QuestionType, QuizAttemptRecord, QuizDetail, QuizQuestion } from '../../types';

function parseOptionsText(raw: string): QuestionOption[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const [id, ...rest] = line.split(':');
      return {
        id: (rest.length > 0 ? id : `opt_${idx + 1}`).trim(),
        text: (rest.length > 0 ? rest.join(':') : line).trim(),
      };
    });
}

function formatOptionsToText(options?: QuestionOption[] | null): string {
  if (!options || options.length === 0) {
    return 'opt_a:Option A\nopt_b:Option B';
  }
  return options.map((opt) => `${opt.id}:${opt.text}`).join('\n');
}

export const QuizDetailPage: React.FC = () => {
  const { quizId } = useParams<{ quizId: string }>();
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<QuizAttemptRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Staff add-question builder state
  const [qType, setQType] = useState<QuestionType>('MULTIPLE_CHOICE');
  const [qPrompt, setQPrompt] = useState('');
  const [qExplanation, setQExplanation] = useState('');
  const [qPoints, setQPoints] = useState('1');
  const [qCorrect, setQCorrect] = useState('');
  const [qOptionsText, setQOptionsText] = useState('opt_a:Option A\nopt_b:Option B');

  // Staff edit-question modal state
  const [editingQuestion, setEditingQuestion] = useState<QuizQuestion | null>(null);
  const [eqType, setEqType] = useState<QuestionType>('MULTIPLE_CHOICE');
  const [eqPrompt, setEqPrompt] = useState('');
  const [eqExplanation, setEqExplanation] = useState('');
  const [eqPoints, setEqPoints] = useState('1');
  const [eqOrder, setEqOrder] = useState('1');
  const [eqCorrect, setEqCorrect] = useState('');
  const [eqOptionsText, setEqOptionsText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Staff delete-question confirmation state
  const [deletingQuestion, setDeletingQuestion] = useState<QuizQuestion | null>(null);
  const [deleting, setDeleting] = useState(false);

  const role = activeTenant?.role;
  const isStaff = role === 'TEACHER' || role === 'TENANT_ADMIN' || role === 'TENANT_OWNER';

  const loadQuiz = useCallback(async () => {
    if (!quizId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [quizData, attemptData] = await Promise.all([
        getQuizDetail(quizId),
        isStaff ? listQuizAttemptsForStaff(quizId) : getMyQuizAttempts(quizId),
      ]);
      setQuiz(quizData);
      setAttempts(attemptData);

      const ongoing = !isStaff
        ? attemptData.find((a) => a.status === 'IN_PROGRESS')
        : undefined;
      setActiveAttempt(ongoing || null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load quiz');
    } finally {
      setLoading(false);
    }
  }, [quizId, isStaff]);

  useEffect(() => {
    void loadQuiz();
  }, [loadQuiz]);

  // Countdown display synced from server-returned expiresAt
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
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [activeAttempt]);

  const handleStartAttempt = async () => {
    if (!quizId) return;
    setSubmitting(true);
    try {
      const res = await startQuizAttempt(quizId);
      setActiveAttempt(res.attempt);
      setAnswers({});
      success(res.resumed ? 'Resumed active quiz attempt' : 'Quiz attempt started');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not start attempt');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAttempt = async () => {
    if (!quizId || !activeAttempt || !quiz || submitting) return;
    setSubmitting(true);
    try {
      const payloadAnswers = quiz.questions.map((q) => ({
        questionId: q.id,
        response: answers[q.id] || '',
      }));
      const res = await submitQuizAttempt(quizId, activeAttempt.id, {
        answers: payloadAnswers,
        idempotencyKey: `ui-submit-${activeAttempt.id}`,
      });
      setActiveAttempt(null);
      success(
        res.attempt.resultsReleased
          ? `Submitted! Score: ${res.attempt.scorePercent}% (${res.attempt.passed ? 'Passed' : 'Not Passed'})`
          : 'Quiz submitted! Results await instructor release.'
      );
      await loadQuiz();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to submit quiz');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishQuiz = async () => {
    if (!quizId || !quiz) return;
    try {
      await updateQuiz(quizId, {
        status: quiz.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
      });
      success(`Quiz ${quiz.status === 'PUBLISHED' ? 'moved to Draft' : 'Published'}`);
      await loadQuiz();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizId || !quiz) return;
    setSubmitting(true);
    try {
      const parsedOptions =
        qType === 'MULTIPLE_CHOICE'
          ? parseOptionsText(qOptionsText)
          : qType === 'TRUE_FALSE'
            ? [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ]
            : undefined;

      await addQuizQuestion(quizId, {
        type: qType,
        prompt: qPrompt.trim(),
        explanation: qExplanation.trim() || undefined,
        points: Number(qPoints) || 1,
        orderIndex: quiz.questions.length + 1,
        options: parsedOptions,
        correctAnswer: qCorrect.trim(),
      });
      success('Question added to quiz');
      setQPrompt('');
      setQExplanation('');
      setQCorrect('');
      await loadQuiz();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to add question');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditQuestion = (question: QuizQuestion) => {
    setEditingQuestion(question);
    setEqType(question.type);
    setEqPrompt(question.prompt);
    setEqExplanation(question.explanation || '');
    setEqPoints(String(question.points));
    setEqOrder(String(question.orderIndex));
    setEqCorrect(question.correctAnswer || '');
    setEqOptionsText(formatOptionsToText(question.options));
  };

  const handleSaveEditQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizId || !editingQuestion) return;
    setSavingEdit(true);
    try {
      const parsedOptions =
        eqType === 'MULTIPLE_CHOICE'
          ? parseOptionsText(eqOptionsText)
          : eqType === 'TRUE_FALSE'
            ? [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ]
            : null;

      await updateQuizQuestion(quizId, editingQuestion.id, {
        type: eqType,
        prompt: eqPrompt.trim(),
        explanation: eqExplanation.trim() || null,
        points: Number(eqPoints) || 1,
        orderIndex: Number.parseInt(eqOrder, 10) || 0,
        options: parsedOptions,
        correctAnswer: eqCorrect.trim(),
      });
      success('Question updated');
      setEditingQuestion(null);
      await loadQuiz();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update question');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteQuestion = async () => {
    if (!quizId || !deletingQuestion) return;
    setDeleting(true);
    try {
      await deleteQuizQuestion(quizId, deletingQuestion.id);
      success('Question deleted');
      setDeletingQuestion(null);
      await loadQuiz();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete question');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <CardSkeleton />;
  if (errorMsg || !quiz) {
    return <ErrorState title="Quiz Unavailable" message={errorMsg || 'Quiz not found'} onRetry={loadQuiz} />;
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Assessments', href: '/assessments' },
          { label: quiz.title },
        ]}
      />

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Badge variant={quiz.status === 'PUBLISHED' ? 'green' : 'yellow'}>{quiz.status}</Badge>
              {quiz.grade && <Badge variant="blue">{quiz.grade.name}</Badge>}
              <span className="text-xs text-slate-500">{quiz.course?.title}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{quiz.title}</h1>
            {quiz.instructions && <p className="text-sm text-slate-600">{quiz.instructions}</p>}
            <p className="text-xs text-slate-500">
              {quiz.questions.length} question{quiz.questions.length === 1 ? '' : 's'} • Max Attempts:{' '}
              {quiz.maxAttempts} • Pass Score: {quiz.passingScorePercent}%
              {quiz.timeLimitMinutes ? ` • Time Limit: ${quiz.timeLimitMinutes} min` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isStaff && (
              <Button variant="outline" size="sm" onClick={handlePublishQuiz}>
                {quiz.status === 'PUBLISHED' ? 'Unpublish' : 'Publish Quiz'}
              </Button>
            )}
            {!isStaff && !activeAttempt && (
              <Button
                onClick={handleStartAttempt}
                isLoading={submitting}
                disabled={attempts.length >= quiz.maxAttempts}
              >
                {attempts.length >= quiz.maxAttempts ? 'Attempt Limit Reached' : 'Start Quiz Attempt'}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Active Student Attempt Player */}
      {!isStaff && activeAttempt && (
        <Card
          title={`Attempt #${activeAttempt.attemptNumber} in Progress`}
          action={
            remainingSeconds !== null && (
              <Badge variant={remainingSeconds < 60 ? 'red' : 'blue'}>
                <Clock className="h-3.5 w-3.5 mr-1" />
                {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}
              </Badge>
            )
          }
          className="bg-white border-brandBlue-200"
        >
          <div className="space-y-6">
            {quiz.questions.map((question, idx) => (
              <div key={question.id} className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Question {idx + 1} • {question.points} pt{question.points > 1 ? 's' : ''}
                  </span>
                  <Badge variant="gray" size="sm">{question.type.replace('_', ' ')}</Badge>
                </div>
                <p className="text-sm font-medium text-slate-900">{question.prompt}</p>

                {(question.type === 'MULTIPLE_CHOICE' || question.type === 'TRUE_FALSE') && (
                  <div className="space-y-2">
                    {(
                      question.options ||
                      (question.type === 'TRUE_FALSE'
                        ? [
                            { id: 'true', text: 'True' },
                            { id: 'false', text: 'False' },
                          ]
                        : [])
                    ).map((opt) => (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer text-sm ${
                          answers[question.id] === opt.id
                            ? 'border-brandBlue-500 bg-blue-50/50'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${question.id}`}
                          value={opt.id}
                          checked={answers[question.id] === opt.id}
                          onChange={() =>
                            setAnswers((prev) => ({ ...prev, [question.id]: opt.id }))
                          }
                        />
                        <span>{opt.text}</span>
                      </label>
                    ))}
                  </div>
                )}

                {question.type === 'SHORT_ANSWER' && (
                  <Input
                    value={answers[question.id] || ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                    }
                    placeholder="Type your answer..."
                  />
                )}
              </div>
            ))}

            <div className="flex justify-end">
              <Button variant="green" onClick={handleSubmitAttempt} isLoading={submitting}>
                <Send className="h-4 w-4 mr-1.5" /> Submit Quiz Answers
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Attempt History */}
      <Card
        title={isStaff ? 'Student Submissions & Attempts' : 'Your Attempt History'}
        className="bg-white"
      >
        {attempts.length === 0 ? (
          <p className="text-sm text-slate-500">No attempts recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {attempts.map((a) => (
              <div
                key={a.id}
                className="p-3.5 rounded-xl border border-slate-200 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {a.user
                          ? `${a.user.firstName} ${a.user.lastName} — Attempt #${a.attemptNumber}`
                          : `Attempt #${a.attemptNumber}`}
                      </span>
                      <Badge variant={a.status === 'EXPIRED' ? 'red' : 'gray'} size="sm">
                        {a.status}
                      </Badge>
                      {a.resultsReleased && a.passed !== null && (
                        <Badge variant={a.passed ? 'green' : 'red'} size="sm">
                          {a.passed ? (
                            <span className="flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Passed
                            </span>
                          ) : (
                            <span className="flex items-center gap-1">
                              <XCircle className="h-3 w-3" /> Not Passed
                            </span>
                          )}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {a.submittedAt
                        ? `Submitted ${new Date(a.submittedAt).toLocaleString()}`
                        : `Started ${new Date(a.startedAt).toLocaleString()}`}
                    </p>
                  </div>
                  <div className="text-right">
                    {a.resultsReleased && a.scorePercent !== null ? (
                      <p className="text-sm font-bold text-slate-900">
                        {a.scoreEarned}/{a.maxScore} ({a.scorePercent}%)
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        {a.status === 'IN_PROGRESS' ? 'In progress' : 'Pending grade release'}
                      </p>
                    )}
                  </div>
                </div>

                {a.resultsReleased && a.answers && a.answers.length > 0 && (
                  <details className="pt-2 border-t border-slate-100">
                    <summary className="text-xs font-semibold text-brand-600 cursor-pointer hover:underline">
                      View question-by-question explanations ({a.answers.length})
                    </summary>
                    <div className="mt-2 space-y-2">
                      {quiz.questions.map((q, idx) => {
                        const ans = a.answers?.find((item) => item.questionId === q.id);
                        if (!ans) return null;
                        return (
                          <div
                            key={q.id}
                            className={`p-2.5 rounded-lg border text-xs space-y-1 ${
                              ans.isCorrect
                                ? 'bg-emerald-50/50 border-emerald-200'
                                : 'bg-rose-50/50 border-rose-200'
                            }`}
                          >
                            <p className="font-semibold text-slate-900">
                              {idx + 1}. {q.prompt}
                            </p>
                            <p className="text-slate-700">
                              Answer: <strong>{ans.response || '(blank)'}</strong>{' '}
                              {ans.isCorrect ? '✓' : ans.correctAnswer ? `(Correct: ${ans.correctAnswer})` : ''}
                            </p>
                            {(ans.explanation || ans.feedback) && (
                              <p className="text-slate-600">{ans.explanation || ans.feedback}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Staff: Existing Questions List (Visible & Editable) */}
      {isStaff && (
        <Card
          title={`Quiz Questions (${quiz.questions.length})`}
          subtitle="Review, edit, or delete existing questions and answer keys"
        >
          {quiz.questions.length === 0 ? (
            <p className="text-sm text-slate-500">
              No questions added yet. Use the form below to add your first question.
            </p>
          ) : (
            <div className="space-y-3">
              {quiz.questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                        Q{idx + 1}
                      </span>
                      <Badge variant="blue" size="sm">
                        {q.type.replace('_', ' ')}
                      </Badge>
                      <Badge variant="gray" size="sm">
                        {q.points} pt{q.points === 1 ? '' : 's'}
                      </Badge>
                      <span className="text-[11px] text-slate-400">Order: {q.orderIndex}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Edit question"
                        aria-label={`Edit question ${idx + 1}`}
                        onClick={() => openEditQuestion(q)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50"
                        title="Delete question"
                        aria-label={`Delete question ${idx + 1}`}
                        onClick={() => setDeletingQuestion(q)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-900">{q.prompt}</p>

                  {q.type === 'MULTIPLE_CHOICE' && q.options && q.options.length > 0 && (
                    <ul className="space-y-1 text-xs">
                      {q.options.map((opt) => {
                        const isCorrect = opt.id === q.correctAnswer;
                        return (
                          <li
                            key={opt.id}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${
                              isCorrect
                                ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 font-medium'
                                : 'border-slate-200 bg-slate-50/60 text-slate-700'
                            }`}
                          >
                            <span className="font-mono text-[11px] text-slate-500">{opt.id}:</span>
                            <span>{opt.text}</span>
                            {isCorrect && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 ml-auto shrink-0" />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {q.type !== 'MULTIPLE_CHOICE' && (
                    <p className="text-xs text-slate-700">
                      Correct Answer:{' '}
                      <Badge variant="green" size="sm">
                        {q.correctAnswer || '—'}
                      </Badge>
                    </p>
                  )}

                  {q.explanation && (
                    <p className="text-xs text-slate-500 border-t border-slate-100 pt-2">
                      <strong>Explanation:</strong> {q.explanation}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Teacher Question Builder */}
      {isStaff && (
        <Card title="Add Question (Server-Graded)">
          <form onSubmit={handleAddQuestion} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Question Type"
                value={qType}
                onChange={(e) => setQType(e.target.value as QuestionType)}
                options={[
                  { value: 'MULTIPLE_CHOICE', label: 'Multiple Choice' },
                  { value: 'TRUE_FALSE', label: 'True / False' },
                  { value: 'SHORT_ANSWER', label: 'Short Answer' },
                ]}
              />
              <Input
                label="Points"
                type="number"
                min={1}
                value={qPoints}
                onChange={(e) => setQPoints(e.target.value)}
              />
            </div>
            <Input
              label="Prompt"
              required
              value={qPrompt}
              onChange={(e) => setQPrompt(e.target.value)}
              placeholder="Enter question prompt..."
            />
            {qType === 'MULTIPLE_CHOICE' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Options (`id:Label` one per line)
                </label>
                <textarea
                  rows={3}
                  value={qOptionsText}
                  onChange={(e) => setQOptionsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            )}
            <Input
              label="Correct Answer (option id, true/false, or exact short text)"
              required
              value={qCorrect}
              onChange={(e) => setQCorrect(e.target.value)}
              placeholder={qType === 'TRUE_FALSE' ? 'true or false' : 'e.g., opt_a'}
            />
            <Input
              label="Explanation (Optional)"
              value={qExplanation}
              onChange={(e) => setQExplanation(e.target.value)}
              placeholder="Shown to students after grading/release"
            />
            <Button type="submit" isLoading={submitting}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Question
            </Button>
          </form>
        </Card>
      )}

      {/* Edit Question Modal */}
      <Modal
        isOpen={Boolean(editingQuestion)}
        onClose={() => setEditingQuestion(null)}
        title="Edit Question"
        maxWidth="lg"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={() => setEditingQuestion(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="green"
              type="submit"
              form="edit-question-form"
              isLoading={savingEdit}
            >
              Save Question
            </Button>
          </>
        }
      >
        <form id="edit-question-form" onSubmit={handleSaveEditQuestion} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Question Type"
              value={eqType}
              onChange={(e) => setEqType(e.target.value as QuestionType)}
              options={[
                { value: 'MULTIPLE_CHOICE', label: 'Multiple Choice' },
                { value: 'TRUE_FALSE', label: 'True / False' },
                { value: 'SHORT_ANSWER', label: 'Short Answer' },
              ]}
            />
            <Input
              label="Points"
              type="number"
              min={1}
              value={eqPoints}
              onChange={(e) => setEqPoints(e.target.value)}
            />
            <Input
              label="Order Index"
              type="number"
              value={eqOrder}
              onChange={(e) => setEqOrder(e.target.value)}
            />
          </div>
          <Input
            label="Prompt"
            required
            value={eqPrompt}
            onChange={(e) => setEqPrompt(e.target.value)}
          />
          {eqType === 'MULTIPLE_CHOICE' && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Options (`id:Label` one per line)
              </label>
              <textarea
                rows={4}
                value={eqOptionsText}
                onChange={(e) => setEqOptionsText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
          )}
          <Input
            label="Correct Answer (option id, true/false, or exact short text)"
            required
            value={eqCorrect}
            onChange={(e) => setEqCorrect(e.target.value)}
          />
          <Input
            label="Explanation (Optional)"
            value={eqExplanation}
            onChange={(e) => setEqExplanation(e.target.value)}
          />
        </form>
      </Modal>

      {/* Delete Question Confirm Modal */}
      <Modal
        isOpen={Boolean(deletingQuestion)}
        onClose={() => setDeletingQuestion(null)}
        title="Delete Question"
        maxWidth="sm"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={() => setDeletingQuestion(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={handleConfirmDeleteQuestion}
              isLoading={deleting}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Delete question &ldquo;{deletingQuestion?.prompt}&rdquo;? Any student answers linked to this question may also be affected.
        </p>
      </Modal>
    </div>
  );
};
