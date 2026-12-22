export interface PythonRunResult {
  stdout: string;
  stderr: string;
  truncated: boolean;
  error: string | null;
  durationMs: number;
  timedOut?: boolean;
}

export interface SampleTestRunResult {
  testCaseId: string;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  error: string | null;
  passed: boolean;
  durationMs: number;
  timedOut?: boolean;
}

export type PythonRunStage = 'idle' | 'loading_runtime' | 'running';

const EXECUTION_TIMEOUT_MS = 8_000;
const RUNTIME_LOAD_TIMEOUT_MS = 60_000;

export function isPythonLanguage(language?: string | null): boolean {
  const norm = (language || '').trim().toLowerCase();
  return norm === 'python' || norm === 'python3' || norm === 'py';
}

class PyodideSandboxClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private runtimeLoaded = false;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./pyodideWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.runtimeLoaded = false;
    }
    return this.worker;
  }

  public terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.runtimeLoaded = false;
    }
  }

  public run(
    code: string,
    stdin = '',
    onStage?: (stage: PythonRunStage) => void
  ): Promise<PythonRunResult> {
    const worker = this.ensureWorker();
    const requestId = this.nextRequestId++;

    return new Promise((resolve) => {
      let settled = false;
      let timer: number | undefined;

      const clearTimer = () => {
        if (timer !== undefined) {
          window.clearTimeout(timer);
          timer = undefined;
        }
      };

      const armTimer = (ms: number, message: string) => {
        clearTimer();
        timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          this.terminate();
          resolve({
            stdout: '',
            stderr: '',
            truncated: false,
            error: message,
            durationMs: ms,
            timedOut: true,
          });
        }, ms);
      };

      const cleanupListeners = () => {
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
      };

      const handleMessage = (event: MessageEvent) => {
        const data = event.data as
          | { type: 'status'; requestId: number; stage: 'loading_runtime' | 'running' }
          | ({ type: 'result'; requestId: number } & PythonRunResult);
        if (!data || data.requestId !== requestId) return;

        if (data.type === 'status') {
          onStage?.(data.stage);
          if (data.stage === 'loading_runtime') {
            armTimer(
              RUNTIME_LOAD_TIMEOUT_MS,
              'Timed out downloading the Pyodide Python runtime. Check your internet connection and retry.'
            );
          } else {
            this.runtimeLoaded = true;
            armTimer(
              EXECUTION_TIMEOUT_MS,
              `Execution timed out after ${EXECUTION_TIMEOUT_MS / 1000} seconds (possible infinite loop).`
            );
          }
          return;
        }

        if (data.type === 'result' && !settled) {
          settled = true;
          clearTimer();
          cleanupListeners();
          resolve({
            stdout: data.stdout,
            stderr: data.stderr,
            truncated: data.truncated,
            error: data.error,
            durationMs: data.durationMs,
          });
        }
      };

      const handleError = (event: ErrorEvent) => {
        if (settled) return;
        settled = true;
        clearTimer();
        cleanupListeners();
        this.terminate();
        resolve({
          stdout: '',
          stderr: '',
          truncated: false,
          error: event.message || 'Pyodide worker failed to start.',
          durationMs: 0,
        });
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      armTimer(
        this.runtimeLoaded ? EXECUTION_TIMEOUT_MS : RUNTIME_LOAD_TIMEOUT_MS,
        this.runtimeLoaded
          ? `Execution timed out after ${EXECUTION_TIMEOUT_MS / 1000} seconds.`
          : 'Timed out downloading the Pyodide Python runtime.'
      );

      worker.postMessage({ type: 'run', requestId, code, stdin });
    });
  }
}

export const pyodideSandbox = new PyodideSandboxClient();
