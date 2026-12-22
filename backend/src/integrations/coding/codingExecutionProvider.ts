import { config } from '../../config/index.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export interface CodingSandboxStatus {
  executionEnabled: boolean;
  provider: string;
  statusMessage: string;
}

export interface CodingTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
  points?: number;
}

export interface CodingExecutionRequest {
  tenantId: string;
  userId: string;
  exerciseId: string;
  language: string;
  sourceCode: string;
  testCases: CodingTestCase[];
}

export interface CodingExecutionResult {
  status: 'PASSED' | 'FAILED' | 'ERROR';
  stdout: string;
  stderr: string;
  testResults: Array<{
    testCaseId: string;
    passed: boolean;
    actualOutput?: string;
  }>;
  score: number;
}

export interface CodingExecutionProvider {
  isExecutionEnabled(): boolean;
  getSandboxStatus(): CodingSandboxStatus;
  execute(request: CodingExecutionRequest): Promise<CodingExecutionResult>;
}

/**
 * Default safe adapter: guarantees untrusted student code NEVER executes
 * inside Express, Node.js VM, or the host shell.
 */
export class DisabledCodingExecutionProvider implements CodingExecutionProvider {
  isExecutionEnabled(): boolean {
    return false;
  }

  getSandboxStatus(): CodingSandboxStatus {
    return {
      executionEnabled: false,
      provider: 'disabled',
      statusMessage: 'Sandbox execution disabled / pending configuration',
    };
  }

  async execute(_request: CodingExecutionRequest): Promise<CodingExecutionResult> {
    throw AppError.serviceUnavailable(
      'Sandbox execution disabled / pending configuration. Untrusted code execution requires an isolated sandbox runner.',
      'CODE_EXECUTION_DISABLED'
    );
  }
}

/**
 * External HTTP sandbox runner adapter (only active if CODE_EXECUTION_ENABLED=true
 * and CODE_EXECUTION_PROVIDER=external_sandbox with CODE_SANDBOX_URL).
 */
export class ExternalSandboxCodingExecutionProvider implements CodingExecutionProvider {
  private readonly sandboxUrl: string;

  constructor(sandboxUrl: string) {
    this.sandboxUrl = sandboxUrl;
  }

  isExecutionEnabled(): boolean {
    return true;
  }

  getSandboxStatus(): CodingSandboxStatus {
    return {
      executionEnabled: true,
      provider: 'external_sandbox',
      statusMessage: 'Isolated external sandbox configured',
    };
  }

  async execute(request: CodingExecutionRequest): Promise<CodingExecutionResult> {
    const response = await fetch(`${this.sandboxUrl.replace(/\/$/, '')}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantId: request.tenantId,
        exerciseId: request.exerciseId,
        language: request.language,
        sourceCode: request.sourceCode,
        testCases: request.testCases,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      logger.error('External coding sandbox failed', { status: response.status });
      throw AppError.serviceUnavailable(
        'External coding sandbox execution failed',
        'SERVICE_UNAVAILABLE'
      );
    }

    return (await response.json()) as CodingExecutionResult;
  }
}

function createCodingExecutionProvider(): CodingExecutionProvider {
  if (
    config.CODE_EXECUTION_ENABLED &&
    config.CODE_EXECUTION_PROVIDER === 'external_sandbox' &&
    config.CODE_SANDBOX_URL
  ) {
    logger.info('External isolated coding sandbox provider initialized.');
    return new ExternalSandboxCodingExecutionProvider(config.CODE_SANDBOX_URL);
  }

  logger.info('Code execution disabled by default (CODE_EXECUTION_ENABLED=false).');
  return new DisabledCodingExecutionProvider();
}

let activeProvider: CodingExecutionProvider = createCodingExecutionProvider();

export function getCodingExecutionProvider(): CodingExecutionProvider {
  return activeProvider;
}

export function setCodingExecutionProvider(provider: CodingExecutionProvider): void {
  activeProvider = provider;
}
