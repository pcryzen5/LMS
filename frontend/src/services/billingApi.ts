import { PaginationMeta } from '../types';
import { api } from './api';

export type AccessState = 'FULL' | 'GRACE' | 'READ_ONLY' | 'NONE';
export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';

export interface ResolvedEntitlements {
  numeric: Record<string, number | null>; // null = unlimited
  features: Record<string, boolean>;
}

export interface UsageLine {
  used: number;
  limit: number | null;
}

export interface BillingProviderStatus {
  provider: 'unconfigured' | 'mock';
  mode: 'unconfigured' | 'mock_local_only';
  isLiveGateway: false;
  checkoutAvailable: false;
  message: string;
}

export interface TenantSubscriptionResponse {
  subscription: {
    hasSubscription: boolean;
    status: SubscriptionStatus | null;
    accessState: AccessState;
    plan: { id: string; slug: string; name: string } | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    gracePeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  };
  entitlements: ResolvedEntitlements;
  usage: {
    students: UsageLine;
    teachers: UsageLine;
    courses: UsageLine;
    videoAssets: UsageLine;
    videoUploadsToday: UsageLine;
  };
  provider: BillingProviderStatus;
}

export interface PlanRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isActive: boolean;
  entitlements: ResolvedEntitlements;
  subscriberCount: number;
}

export interface PlatformSubscriptionRow {
  tenant: { id: string; name: string; slug: string; isActive: boolean };
  plan: { slug: string; name: string };
  status: SubscriptionStatus;
  accessState: AccessState;
  currentPeriodEnd: string;
  gracePeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  provider: string | null;
}

export interface BillingEventRow {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  tenantId: string | null;
  status: 'RECEIVED' | 'PROCESSED' | 'IGNORED' | 'FAILED';
  error: string | null;
  receivedAt: string;
  processedAt: string | null;
}

export const getMySubscription = (): Promise<TenantSubscriptionResponse> =>
  api.get<TenantSubscriptionResponse>('/billing/subscription');

export const startCheckout = (): Promise<never> => api.post<never>('/billing/checkout', {});

export const listPlatformPlans = (): Promise<{ plans: PlanRecord[] }> =>
  api.get<{ plans: PlanRecord[] }>('/platform/plans');

export const updatePlatformPlan = (
  planId: string,
  body: {
    isActive?: boolean;
    entitlements?: Array<{ key: string; limitValue?: number | null; enabled?: boolean }>;
  }
): Promise<{ plan: PlanRecord }> => api.patch<{ plan: PlanRecord }>(`/platform/plans/${planId}`, body);

export const listPlatformSubscriptions = (
  page = 1
): Promise<{ subscriptions: PlatformSubscriptionRow[]; pagination: PaginationMeta }> =>
  api.get(`/platform/subscriptions?page=${page}&limit=20`);

export const assignTenantSubscription = (
  tenantId: string,
  body: {
    planSlug: string;
    status: SubscriptionStatus;
    currentPeriodEnd: string;
    gracePeriodEnd?: string | null;
  }
): Promise<unknown> => api.put(`/platform/tenants/${tenantId}/subscription`, body);

export const listBillingEvents = (
  page = 1
): Promise<{ events: BillingEventRow[]; pagination: PaginationMeta }> =>
  api.get(`/platform/billing-events?page=${page}&limit=20`);
