import {
  CheckCircle2,
  Code2,
  Info,
  Play,
  Save,
  ShieldAlert,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../context/ToastContext';
import {
  getCodingExerciseDetail,
  runCodingExercise,
  submitCodingExercise,
} from '../../services/assessmentApi';
import {
  CodingExerciseItem,
  CodingSandboxStatus,
  CodingSubmissionRecord,
} from '../../types';
import {
  isPythonLanguage,
  pyodideSandbox,
  PythonRunResult,
  PythonRunStage,
  SampleTestRunResult,
} from '../../utils/pyodideRunner';

export const CodingLabPage: React.FC = () => {
  const { exerciseId } = useParams<{ exerciseId: string }>();
  const { success, error: showError } = useToast();

  const [exercise, setExercise] = useState<CodingExerciseItem | null>(null);
  const [sandboxStatus, setSandboxStatus] = useState<CodingSandboxStatus | null>(null);
  const [submissions, setSubmissions] = useState<CodingSubmissionRecord[]>([]);
  const [sourceCode, setSourceCode] = useState('');
  const [customInput, setCustomInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Pyodide client-side practice state
  const [runStage, setRunStage] = useState<PythonRunStage>('idle');
  const [runResult, setRunResult] = useState<PythonRunResult | null>(null);
  const [testResults, setTestResults] = useState<SampleTestRunResult[]>([]);

  const loadExercise = useCallback(async () => {
    if (!exerciseId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getCodingExerciseDetail(exerciseId);
      setExercise(data.exercise);
      setSandboxStatus(data.sandboxStatus);
      setSubmissions(data.submissions);
      setSourceCode(data.submissions[0]?.sourceCode || data.exercise.starterCode || '');
      if (data.exercise.testCases[0]?.input) {
        setCustomInput(data.exercise.testCases[0].input);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load coding exercise');
    } finally {
      setLoading(false);
    }
  }, [exerciseId]);

  useEffect(() => {
    void loadExercise();
  }, [loadExercise]);

  useEffect(() => {
    return () => {
      pyodideSandbox.terminate();
    };
  }, []);

  const serverExecutionEnabled = Boolean(sandboxStatus?.executionEnabled);
  const isPython = isPythonLanguage(exercise?.language);
  const usePyodide = !serverExecutionEnabled && isPython;
  const isRunning = runStage !== 'idle';

  const handleStopPython = () => {
    pyodideSandbox.terminate();
    setRunStage('idle');
    setRunResult({
      stdout: '',
      stderr: '',
      truncated: false,
      error: 'Execution stopped by user.',
      durationMs: 0,
      timedOut: true,
    });
  };

  const handleRun = async () => {
    if (!exerciseId || !exercise || isRunning) return;

    if (usePyodide) {
      setRunResult(null);
      setTestResults([]);
      setRunStage('running');
      try {
        const result = await pyodideSandbox.run(sourceCode, customInput, setRunStage);
        setRunResult(result);
      } finally {
        setRunStage('idle');
      }
      return;
    }

    try {
      await runCodingExercise(exerciseId, {
        language: exercise.language,
        sourceCode,
      });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Sandbox execution unavailable');
    }
  };

  const handleRunSampleTests = async () => {
    if (!exercise || !usePyodide || isRunning || exercise.testCases.length === 0) return;
    setRunResult(null);
    setTestResults([]);
    setRunStage('running');
    const results: SampleTestRunResult[] = [];
    try {
      for (const tc of exercise.testCases) {
        const res = await pyodideSandbox.run(sourceCode, tc.input || '', setRunStage);
        const actual = res.stdout.trim();
        const expected = (tc.expectedOutput || '').trim();
        const passed = !res.error && !res.timedOut && actual === expected;
        results.push({
          testCaseId: tc.id,
          input: tc.input || '',
          expectedOutput: tc.expectedOutput,
          actualOutput: res.stdout,
          error: res.error,
          passed,
          durationMs: res.durationMs,
          timedOut: res.timedOut,
        });
        setTestResults([...results]);
        if (res.timedOut) break;
      }
    } finally {
      setRunStage('idle');
    }
  };

  const handleRecordSubmission = async () => {
    if (!exerciseId || !exercise || submitting) return;
    setSubmitting(true);
    try {
      const res = await submitCodingExercise(exerciseId, {
        language: exercise.language,
        sourceCode,
      });
      success(
        res.sandboxStatus.executionEnabled
          ? 'Code submitted and executed'
          : 'Code submission recorded safely for teacher review'
      );
      await loadExercise();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to record submission');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <CardSkeleton />;
  if (errorMsg || !exercise) {
    return (
      <ErrorState
        title="Coding Lab Unavailable"
        message={errorMsg || 'Exercise not found'}
        onRetry={loadExercise}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Assessments', href: '/assessments' },
          { label: exercise.title },
        ]}
      />

      {usePyodide ? (
        <div
          role="status"
          className="flex items-start gap-3 p-4 rounded-xl border border-brandTeal-200 bg-brandTeal-50/70 text-ink-primary"
        >
          <Info className="h-5 w-5 text-brandTeal-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">
              Python Browser Sandbox Enabled (Pyodide WebAssembly)
            </p>
            <p className="text-xs text-ink-secondary mt-1">
              Code runs inside an isolated Web Worker in your own browser—zero code executes on the
              Express server or VPS. First run downloads the Python WebAssembly runtime (~10–20 MB)
              and caches it in your browser. Because execution is client-side, sample test checks are
              for <strong>practice only</strong>; click <strong>Record Submission</strong> to save
              your code for teacher review.
            </p>
          </div>
        </div>
      ) : !serverExecutionEnabled ? (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-950"
        >
          <ShieldAlert className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">
              {sandboxStatus?.statusMessage || 'Sandbox execution disabled / pending configuration'}
            </p>
            <p className="text-xs text-amber-800 mt-1">
              Browser WebAssembly practice runs are currently supported for{' '}
              <strong>Python</strong> only. Untrusted code never executes inside the Express API
              server. You can still write and record submissions below for teacher review.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1 space-y-4">
          <div className="flex items-center gap-2">
            <Badge variant="teal">{exercise.language}</Badge>
            <Badge variant={exercise.status === 'PUBLISHED' ? 'green' : 'yellow'}>
              {exercise.status}
            </Badge>
          </div>
          <h1 className="text-xl font-bold text-slate-900">{exercise.title}</h1>
          <p className="text-sm text-slate-700 whitespace-pre-line">{exercise.description}</p>
          {exercise.instructions && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-line">
              {exercise.instructions}
            </div>
          )}
          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Sample Test Cases
            </h3>
            {exercise.testCases.length === 0 ? (
              <p className="text-xs text-slate-500">No sample cases specified.</p>
            ) : (
              exercise.testCases.map((tc) => (
                <div
                  key={tc.id}
                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono space-y-1"
                >
                  <div>
                    <span className="text-slate-500">Input:</span> {tc.input || '(none)'}
                  </div>
                  <div>
                    <span className="text-slate-500">Expected:</span>{' '}
                    <pre className="inline whitespace-pre-wrap">{tc.expectedOutput}</pre>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card
          title="Code Workspace"
          subtitle={`Language: ${exercise.language}${usePyodide ? ' • Browser WebAssembly Sandbox' : ''}`}
          className="lg:col-span-2"
        >
          <div className="space-y-4">
            <textarea
              aria-label="Source code editor"
              rows={12}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              spellCheck={false}
              className="w-full rounded-xl border border-slate-300 bg-slate-950 text-emerald-200 p-4 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-brandBlue-500"
            />

            {usePyodide && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
                  Standard Input (stdin — optional)
                </label>
                <textarea
                  rows={2}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Optional input passed to Python input()..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-brandTeal-500/30"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {isRunning ? (
                  <Button type="button" variant="danger" onClick={handleStopPython}>
                    <Square className="h-3.5 w-3.5 mr-1.5" />
                    Stop ({runStage === 'loading_runtime' ? 'Loading Python...' : 'Running...'})
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant={usePyodide ? 'primary' : 'outline'}
                    onClick={handleRun}
                    disabled={!serverExecutionEnabled && !usePyodide}
                    title={
                      usePyodide
                        ? 'Run Python inside your browser (Pyodide WebAssembly)'
                        : serverExecutionEnabled
                        ? 'Run against sandbox'
                        : 'Disabled: isolated sandbox not configured'
                    }
                  >
                    <Play className="h-4 w-4 mr-1.5" />
                    {usePyodide
                      ? 'Run Python'
                      : serverExecutionEnabled
                      ? 'Run Code'
                      : 'Run Code (Sandbox Disabled)'}
                  </Button>
                )}

                {usePyodide && exercise.testCases.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRunSampleTests}
                    disabled={isRunning}
                  >
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    Run Sample Tests
                  </Button>
                )}

                <Button
                  type="button"
                  variant="green"
                  onClick={handleRecordSubmission}
                  isLoading={submitting}
                >
                  <Save className="h-4 w-4 mr-1.5" />
                  {serverExecutionEnabled ? 'Submit Solution' : 'Record Submission'}
                </Button>
              </div>
              <span className="text-xs text-slate-500 flex items-center gap-1">
                <Code2 className="h-3.5 w-3.5" /> Max Score: {exercise.maxScore}
              </span>
            </div>

            {/* Pyodide Output Console */}
            {usePyodide && (runResult || isRunning) && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 text-slate-100 overflow-hidden">
                <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900 border-b border-slate-800 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                    <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                    Output Console (Practice Run)
                  </span>
                  {runResult && !isRunning && (
                    <span className="text-slate-400">{runResult.durationMs} ms</span>
                  )}
                </div>
                <div className="p-3.5 font-mono text-xs whitespace-pre-wrap break-words max-h-64 overflow-y-auto space-y-2">
                  {isRunning && (
                    <p className="text-cyan-300">
                      {runStage === 'loading_runtime'
                        ? 'Downloading Python WebAssembly runtime (Pyodide)...'
                        : 'Executing Python code in isolated browser worker...'}
                    </p>
                  )}
                  {runResult?.stdout && (
                    <pre className="text-emerald-200 whitespace-pre-wrap">{runResult.stdout}</pre>
                  )}
                  {runResult?.stderr && (
                    <pre className="text-amber-300 whitespace-pre-wrap">{runResult.stderr}</pre>
                  )}
                  {runResult?.error && (
                    <pre className="text-rose-400 whitespace-pre-wrap">{runResult.error}</pre>
                  )}
                  {runResult &&
                    !runResult.stdout &&
                    !runResult.stderr &&
                    !runResult.error &&
                    !isRunning && (
                      <p className="text-slate-500 italic">(No output printed.)</p>
                    )}
                </div>
              </div>
            )}

            {/* Sample Test Case Practice Results */}
            {usePyodide && testResults.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Sample Test Results (Client-side Practice)
                  </h4>
                  <Badge
                    variant={testResults.every((r) => r.passed) ? 'green' : 'yellow'}
                    size="sm"
                  >
                    {testResults.filter((r) => r.passed).length}/{testResults.length} Passed
                  </Badge>
                </div>
                {testResults.map((tr, idx) => (
                  <div
                    key={tr.testCaseId}
                    className={`rounded-lg border p-3 text-xs font-mono space-y-1 ${
                      tr.passed
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                        : 'border-rose-200 bg-rose-50/60 text-rose-950'
                    }`}
                  >
                    <div className="flex items-center justify-between font-sans">
                      <span className="font-semibold flex items-center gap-1.5">
                        {tr.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        )}
                        Test Case {idx + 1}: {tr.passed ? 'PASS' : tr.timedOut ? 'TIMEOUT' : 'FAIL'}
                      </span>
                      <span className="text-[11px] text-slate-500">{tr.durationMs} ms</span>
                    </div>
                    <div>Input: {tr.input || '(none)'}</div>
                    <div>Expected: {tr.expectedOutput}</div>
                    <div>Actual: {tr.actualOutput || '(no output)'}</div>
                    {tr.error && <div className="text-rose-700 whitespace-pre-wrap">{tr.error}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Submission History */}
      <Card title="Submission History">
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500">No code submissions recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {submissions.map((sub) => (
              <div
                key={sub.id}
                className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        sub.status === 'PASSED'
                          ? 'green'
                          : sub.status === 'RECORDED_DISABLED'
                            ? 'yellow'
                            : 'gray'
                      }
                      size="sm"
                    >
                      {sub.status}
                    </Badge>
                    <span className="text-xs font-medium text-slate-700">{sub.statusReason}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {sub.user ? `${sub.user.firstName} ${sub.user.lastName} • ` : ''}
                    {new Date(sub.submittedAt).toLocaleString()} • {sub.language}
                  </p>
                </div>
                {sub.score !== null && sub.score !== undefined && (
                  <Badge variant="blue">Score: {sub.score}</Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
