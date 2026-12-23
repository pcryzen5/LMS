import { Tenant, TenantMembership, TenantSettings, User } from '@prisma/client';

/**
 * Bounded, short-TTL in-memory cache + single-flight deduplication
 * for read-only hot-path auth/tenancy lookups (single-process deployments).
 * Always invalidated immediately on auth/membership/tenant mutations.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 500;
const SESSION_TTL_MS = 10_000;
const TEACHER_SCOPE_TTL_MS = 10_000;

export type CachedMembershipWithTenant = TenantMembership & {
  tenant: Tenant & { settings?: TenantSettings | null };
};

export interface CachedSessionBundle {
  id: string;
  tokenHash: string;
  userId: string;
  activeTenantId: string | null;
  expiresAt: Date;
  user: User;
  memberships: CachedMembershipWithTenant[];
}

const sessionCache = new Map<string, CacheEntry<CachedSessionBundle | null>>();
const sessionInFlight = new Map<string, Promise<CachedSessionBundle | null>>();

const teacherScopeCache = new Map<string, CacheEntry<unknown>>();
const teacherScopeInFlight = new Map<string, Promise<unknown>>();

function setBounded<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export async function getCachedSession(
  tokenHash: string,
  loader: () => Promise<CachedSessionBundle | null>
): Promise<CachedSessionBundle | null> {
  const now = Date.now();
  const cached = sessionCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const inflight = sessionInFlight.get(tokenHash);
  if (inflight) {
    return inflight;
  }

  const promise = loader()
    .then((bundle) => {
      // Only cache valid active sessions briefly; never cache misses for long
      if (bundle) {
        setBounded(sessionCache, tokenHash, bundle, SESSION_TTL_MS);
      } else {
        sessionCache.delete(tokenHash);
      }
      return bundle;
    })
    .finally(() => {
      sessionInFlight.delete(tokenHash);
    });

  sessionInFlight.set(tokenHash, promise);
  return promise;
}

export function invalidateSessionCache(tokenHash?: string | null): void {
  if (!tokenHash) return;
  sessionCache.delete(tokenHash);
}

export function invalidateSessionsForUser(userId?: string | null): void {
  if (!userId) return;
  for (const [key, entry] of sessionCache.entries()) {
    if (entry.value?.userId === userId) {
      sessionCache.delete(key);
    }
  }
}

export function invalidateAllAuthCaches(): void {
  sessionCache.clear();
  teacherScopeCache.clear();
}

export async function getCachedTeacherScope<T>(
  key: string,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const cached = teacherScopeCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }

  const inflight = teacherScopeInFlight.get(key);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = loader()
    .then((value) => {
      setBounded(teacherScopeCache, key, value, TEACHER_SCOPE_TTL_MS);
      return value;
    })
    .finally(() => {
      teacherScopeInFlight.delete(key);
    });

  teacherScopeInFlight.set(key, promise);
  return promise;
}

export function invalidateTeacherScopeCache(tenantId?: string, teacherUserId?: string): void {
  if (!tenantId) {
    teacherScopeCache.clear();
    return;
  }
  if (teacherUserId) {
    teacherScopeCache.delete(`${tenantId}:${teacherUserId}`);
    return;
  }
  const prefix = `${tenantId}:`;
  for (const key of teacherScopeCache.keys()) {
    if (key.startsWith(prefix)) {
      teacherScopeCache.delete(key);
    }
  }
}
