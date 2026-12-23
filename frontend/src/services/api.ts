import { ApiResponse } from '../types';

const BASE_URL = '/api/v1';
const GET_CACHE_TTL_MS = 20_000;
const MAX_CACHE_ENTRIES = 100;

interface CacheEntry {
  data: unknown;
  expiresAt: number;
}

const getResponseCache = new Map<string, CacheEntry>();
const getInFlight = new Map<string, Promise<unknown>>();

function isCacheableGet(endpoint: string): boolean {
  if (endpoint.startsWith('/auth/')) return false;
  if (
    endpoint.startsWith('/health') ||
    endpoint.startsWith('/ready') ||
    endpoint.startsWith('/metrics')
  ) {
    return false;
  }
  if (endpoint.includes('/attempts')) return false;
  return true;
}

export function clearApiCache(): void {
  getResponseCache.clear();
  getInFlight.clear();
}

function makeCacheKey(endpoint: string, headers?: HeadersInit): string {
  if (!headers) return endpoint;
  const h = new Headers(headers);
  const tenant = h.get('X-Tenant-Id') ?? '';
  return tenant ? `${endpoint}|t:${tenant}` : endpoint;
}

export class ApiError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, code: string, statusCode: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include', // Ensure cookies (lp_sid) are always sent
  });

  let data: ApiResponse<T>;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      'An unexpected response format was received from the server',
      'PARSE_ERROR',
      response.status
    );
  }

  if (!response.ok || !data.success) {
    const error = data.error || {
      message: response.statusText || 'Request failed',
      code: 'REQUEST_FAILED',
    };
    throw new ApiError(error.message, error.code, response.status, error.details);
  }

  return data.data as T;
}

async function cachedGet<T>(endpoint: string, headers?: HeadersInit): Promise<T> {
  const cacheable = isCacheableGet(endpoint);
  const key = makeCacheKey(endpoint, headers);

  if (cacheable) {
    const cached = getResponseCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
  }

  // Deduplicate identical concurrent GET requests (prevents React StrictMode double-fetches)
  const existing = getInFlight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = request<T>(endpoint, { method: 'GET', headers })
    .then((data) => {
      if (cacheable) {
        if (getResponseCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = getResponseCache.keys().next().value;
          if (oldestKey !== undefined) getResponseCache.delete(oldestKey);
        }
        getResponseCache.set(key, { data, expiresAt: Date.now() + GET_CACHE_TTL_MS });
      }
      return data;
    })
    .finally(() => {
      getInFlight.delete(key);
    });

  getInFlight.set(key, promise);
  return promise;
}

async function mutatingRequest<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  endpoint: string,
  body?: unknown,
  headers?: HeadersInit
): Promise<T> {
  const result = await request<T>(endpoint, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  // Immediately invalidate cached GET responses so subsequent reads reflect the mutation
  clearApiCache();
  return result;
}

export const api = {
  get: <T>(endpoint: string, headers?: HeadersInit) => cachedGet<T>(endpoint, headers),

  post: <T>(endpoint: string, body?: unknown, headers?: HeadersInit) =>
    mutatingRequest<T>('POST', endpoint, body, headers),

  put: <T>(endpoint: string, body?: unknown, headers?: HeadersInit) =>
    mutatingRequest<T>('PUT', endpoint, body, headers),

  patch: <T>(endpoint: string, body?: unknown, headers?: HeadersInit) =>
    mutatingRequest<T>('PATCH', endpoint, body, headers),

  delete: <T>(endpoint: string, headers?: HeadersInit) =>
    mutatingRequest<T>('DELETE', endpoint, undefined, headers),
};
