/// <reference lib="webworker" />

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.29.3/full/';
const MAX_OUTPUT_CHARS = 32_000;

interface PyodideInstance {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, value: unknown) => void;
    delete: (key: string) => void;
  };
}

interface WorkerRunRequest {
  type: 'run';
  requestId: number;
  code: string;
  stdin: string;
}

type WorkerOutgoing =
  | { type: 'status'; requestId: number; stage: 'loading_runtime' | 'running' }
  | {
      type: 'result';
      requestId: number;
      stdout: string;
      stderr: string;
      truncated: boolean;
      error: string | null;
      durationMs: number;
    };

let pyodidePromise: Promise<PyodideInstance> | null = null;

async function ensurePyodide(): Promise<PyodideInstance> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      const mod = (await import(
        /* @vite-ignore */ `${PYODIDE_INDEX_URL}pyodide.mjs`
      )) as {
        loadPyodide: (options: { indexURL: string }) => Promise<PyodideInstance>;
      };
      return mod.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    })();
  }
  return pyodidePromise;
}

function capOutput(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_OUTPUT_CHARS) {
    return { text, truncated: false };
  }
  return {
    text: `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [output truncated at ${MAX_OUTPUT_CHARS} characters]`,
    truncated: true,
  };
}

const RUNNER_SCRIPT = `
import io, sys, traceback

_stdout_buf = io.StringIO()
_stderr_buf = io.StringIO()
_stdin_buf = io.StringIO(_user_stdin)

_orig_stdout, _orig_stderr, _orig_stdin = sys.stdout, sys.stderr, sys.stdin
sys.stdout, sys.stderr, sys.stdin = _stdout_buf, _stderr_buf, _stdin_buf

_ns = {"__name__": "__main__"}
_exec_error = None
try:
    exec(compile(_user_code, "<student_code>", "exec"), _ns)
except SystemExit as _se:
    if _se.code not in (None, 0):
        _exec_error = f"Exited with code {_se.code}"
except BaseException:
    _exec_error = traceback.format_exc()
finally:
    sys.stdout, sys.stderr, sys.stdin = _orig_stdout, _orig_stderr, _orig_stdin

(_stdout_buf.getvalue(), _stderr_buf.getvalue(), _exec_error)
`;

self.onmessage = async (event: MessageEvent<WorkerRunRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'run') return;

  const { requestId, code, stdin } = msg;

  try {
    if (!pyodidePromise) {
      const statusMsg: WorkerOutgoing = {
        type: 'status',
        requestId,
        stage: 'loading_runtime',
      };
      self.postMessage(statusMsg);
    }

    const pyodide = await ensurePyodide();

    const runningMsg: WorkerOutgoing = {
      type: 'status',
      requestId,
      stage: 'running',
    };
    self.postMessage(runningMsg);

    const start = performance.now();
    pyodide.globals.set('_user_code', code);
    pyodide.globals.set('_user_stdin', stdin);

    let tupleResult: [string, string, string | null] = ['', '', null];
    try {
      const raw = (await pyodide.runPythonAsync(RUNNER_SCRIPT)) as {
        toJs?: () => [string, string, string | null];
        destroy?: () => void;
      };
      if (raw && typeof raw.toJs === 'function') {
        tupleResult = raw.toJs();
        raw.destroy?.();
      }
    } finally {
      pyodide.globals.delete('_user_code');
      pyodide.globals.delete('_user_stdin');
    }

    const durationMs = Math.round(performance.now() - start);
    const out = capOutput(String(tupleResult[0] ?? ''));
    const err = capOutput(String(tupleResult[1] ?? ''));
    const execError = tupleResult[2] ? capOutput(String(tupleResult[2])).text : null;

    const resultMsg: WorkerOutgoing = {
      type: 'result',
      requestId,
      stdout: out.text,
      stderr: err.text,
      truncated: out.truncated || err.truncated,
      error: execError,
      durationMs,
    };
    self.postMessage(resultMsg);
  } catch (err) {
    // Reset failed init so subsequent attempts can retry downloading the runtime
    if (err instanceof Error && /pyodide|fetch|import/i.test(err.message)) {
      pyodidePromise = null;
    }
    const failMsg: WorkerOutgoing = {
      type: 'result',
      requestId,
      stdout: '',
      stderr: '',
      truncated: false,
      error: err instanceof Error ? err.message : 'Python runtime error',
      durationMs: 0,
    };
    self.postMessage(failMsg);
  }
};

export {};
