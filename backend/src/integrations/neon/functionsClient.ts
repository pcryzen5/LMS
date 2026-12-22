import { config } from '../../config/index.js';

export interface NeonFunctionPingResult {
  configured: boolean;
  functionUrl: string | null;
  statusCode: number;
  data: unknown;
}

export function isNeonFunctionConfigured(): boolean {
  return Boolean(config.NEON_BRANCH_ID && config.NEON_FUNCTION_HOST_SUFFIX);
}

export async function getNeonFunctionUrl(slug = 'platform'): Promise<string | null> {
  if (!isNeonFunctionConfigured()) {
    return null;
  }

  const { functionBaseUrl } = await import('@neon/env');
  return functionBaseUrl(slug, {
    NEON_BRANCH_ID: config.NEON_BRANCH_ID,
    NEON_FUNCTION_HOST_SUFFIX: config.NEON_FUNCTION_HOST_SUFFIX,
  });
}

export async function pingNeonPlatformFunction(): Promise<NeonFunctionPingResult> {
  const baseUrl = await getNeonFunctionUrl('platform');
  if (!baseUrl) {
    return {
      configured: false,
      functionUrl: null,
      statusCode: 503,
      data: null,
    };
  }

  const response = await fetch(`${baseUrl}/health`, {
    method: 'GET',
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);

  return {
    configured: true,
    functionUrl: baseUrl,
    statusCode: response.status,
    data,
  };
}

export async function fetchNeonPlatformStats(): Promise<NeonFunctionPingResult> {
  const baseUrl = await getNeonFunctionUrl('platform');
  if (!baseUrl || !config.NEON_FUNCTION_SHARED_SECRET) {
    return {
      configured: false,
      functionUrl: baseUrl,
      statusCode: 503,
      data: null,
    };
  }

  const response = await fetch(`${baseUrl}/stats`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${config.NEON_FUNCTION_SHARED_SECRET}`,
    },
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);

  return {
    configured: true,
    functionUrl: baseUrl,
    statusCode: response.status,
    data,
  };
}
