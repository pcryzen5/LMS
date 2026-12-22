import {
  AiChatResponse,
  AiConversationRecord,
  AiTutorStatusResponse,
  AnalyticsOverviewResponse,
  CourseAnalyticsRow,
  GuardianLinkRecord,
  GuardianLinkStatus,
  GuardianStudentListItem,
  GuardianStudentSummary,
  NotificationChannel,
  NotificationPreferences,
  NotificationRecord,
  PaginationMeta,
  PlatformOverviewResponse,
  PlatformTenantItem,
  StudentAnalyticsRow,
  TeacherOverviewResponse,
} from '../types';
import { api, ApiError } from './api';
import type { SealedNotificationsQuery } from './neonRealtime';

const API_BASE_URL = '/api/v1';

// -------------------------------------------------------------
// TEACHER PORTAL
// -------------------------------------------------------------

export const getTeacherOverview = (params?: {
  page?: number;
  limit?: number;
  classId?: string;
  mineOnly?: boolean;
}): Promise<TeacherOverviewResponse> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.classId) qs.set('classId', params.classId);
  if (params?.mineOnly) qs.set('mineOnly', 'true');
  const query = qs.toString();
  return api.get<TeacherOverviewResponse>(`/portals/teacher/overview${query ? `?${query}` : ''}`);
};

// -------------------------------------------------------------
// GUARDIAN PORTAL & ADMIN GUARDIAN LINKS
// -------------------------------------------------------------

export const listGuardianStudents = (): Promise<GuardianStudentListItem[]> => {
  return api.get<GuardianStudentListItem[]>('/portals/guardian/students');
};

export const getGuardianStudentSummary = (studentId: string): Promise<GuardianStudentSummary> => {
  return api.get<GuardianStudentSummary>(`/portals/guardian/students/${studentId}`);
};

export const listGuardianLinks = (params?: {
  page?: number;
  limit?: number;
}): Promise<{ links: GuardianLinkRecord[]; pagination: PaginationMeta }> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return api.get(`/portals/guardian/links${query ? `?${query}` : ''}`);
};

export const createGuardianLink = (payload: {
  guardianUserId: string;
  studentUserId: string;
  relationship?: string;
  verifyImmediately?: boolean;
  consentGranted?: boolean;
  canViewProgress?: boolean;
  canViewReleasedGrades?: boolean;
  canViewCertificates?: boolean;
  notes?: string;
}): Promise<GuardianLinkRecord> => {
  return api.post<GuardianLinkRecord>('/portals/guardian/links', payload);
};

export const updateGuardianLink = (
  linkId: string,
  payload: {
    status?: GuardianLinkStatus;
    consentGranted?: boolean;
    canViewProgress?: boolean;
    canViewReleasedGrades?: boolean;
    canViewCertificates?: boolean;
    relationship?: string;
    notes?: string;
  }
): Promise<GuardianLinkRecord> => {
  return api.patch<GuardianLinkRecord>(`/portals/guardian/links/${linkId}`, payload);
};

// -------------------------------------------------------------
// TENANT ADMIN ANALYTICS & SAFE CSV EXPORT
// -------------------------------------------------------------

export const getAnalyticsOverview = (): Promise<AnalyticsOverviewResponse> => {
  return api.get<AnalyticsOverviewResponse>('/analytics/overview');
};

export const getCourseAnalytics = (params?: {
  page?: number;
  limit?: number;
}): Promise<{ items: CourseAnalyticsRow[]; pagination: PaginationMeta }> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return api.get(`/analytics/courses${query ? `?${query}` : ''}`);
};

export const getStudentAnalytics = (params?: {
  page?: number;
  limit?: number;
  gradeId?: string;
  search?: string;
}): Promise<{ items: StudentAnalyticsRow[]; pagination: PaginationMeta }> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.gradeId) qs.set('gradeId', params.gradeId);
  if (params?.search) qs.set('search', params.search);
  const query = qs.toString();
  return api.get(`/analytics/students${query ? `?${query}` : ''}`);
};

export const downloadAnalyticsCsv = async (type: 'courses' | 'students'): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/analytics/export.csv?type=${type}`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!response.ok) {
    throw new ApiError('Failed to export CSV report', 'EXPORT_FAILED', response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `analytics-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

// -------------------------------------------------------------
// PLATFORM ADMIN PORTAL
// -------------------------------------------------------------

export const getPlatformOverview = (): Promise<PlatformOverviewResponse> => {
  return api.get<PlatformOverviewResponse>('/platform/overview');
};

export const listPlatformTenants = (params?: {
  page?: number;
  limit?: number;
}): Promise<{ tenants: PlatformTenantItem[]; pagination: PaginationMeta }> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return api.get(`/platform/tenants${query ? `?${query}` : ''}`);
};

export const updatePlatformTenantStatus = (
  tenantId: string,
  payload: { isActive: boolean; reason: string }
): Promise<{ id: string; name: string; slug: string; isActive: boolean }> => {
  return api.patch(`/platform/tenants/${tenantId}/status`, payload);
};

// -------------------------------------------------------------
// NOTIFICATIONS & PREFERENCES & ANNOUNCEMENTS
// -------------------------------------------------------------

export const listNotifications = (params?: {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}): Promise<{
  notifications: NotificationRecord[];
  unreadCount: number;
  pagination: PaginationMeta;
}> => {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.unreadOnly) qs.set('unreadOnly', 'true');
  const query = qs.toString();
  return api.get(`/notifications${query ? `?${query}` : ''}`);
};

export const markNotificationRead = (notificationId: string): Promise<NotificationRecord> => {
  return api.patch<NotificationRecord>(`/notifications/${notificationId}/read`, {});
};

export const markAllNotificationsRead = (): Promise<{ updatedCount: number }> => {
  return api.post<{ updatedCount: number }>('/notifications/read-all', {});
};

export const getNotificationPreferences = (): Promise<NotificationPreferences> => {
  return api.get<NotificationPreferences>('/notifications/preferences');
};

export const updateNotificationPreferences = (payload: {
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
  assessmentAlerts?: boolean;
  certificateAlerts?: boolean;
}): Promise<NotificationPreferences> => {
  return api.patch<NotificationPreferences>('/notifications/preferences', payload);
};

export const sendAnnouncement = (payload: {
  title: string;
  message: string;
  channel?: NotificationChannel;
  gradeId?: string;
  courseId?: string;
  linkUrl?: string;
  dedupeKey?: string;
}): Promise<{ recipientCount: number; createdCount: number; skippedDuplicates: number }> => {
  return api.post('/notifications/announcements', payload);
};

export const fetchSealedNotifications = async (): Promise<SealedNotificationsQuery> => {
  const res = await api.post<{ sealedQuery: SealedNotificationsQuery; realtimeUrl: string }>(
    '/notifications/live',
    {}
  );
  return res.sealedQuery;
};

// -------------------------------------------------------------
// AI TUTOR
// -------------------------------------------------------------

export const getAiTutorStatus = (): Promise<AiTutorStatusResponse> => {
  return api.get<AiTutorStatusResponse>('/ai-tutor/status');
};

export const listAiConversations = (): Promise<AiConversationRecord[]> => {
  return api.get<AiConversationRecord[]>('/ai-tutor/conversations');
};

export const getAiConversation = (conversationId: string): Promise<AiConversationRecord> => {
  return api.get<AiConversationRecord>(`/ai-tutor/conversations/${conversationId}`);
};

export const deleteAiConversation = (conversationId: string): Promise<{ message: string }> => {
  return api.delete<{ message: string }>(`/ai-tutor/conversations/${conversationId}`);
};

export const chatWithAiTutor = (payload: {
  message: string;
  courseId?: string;
  lessonId?: string;
  conversationId?: string;
}): Promise<AiChatResponse> => {
  return api.post<AiChatResponse>('/ai-tutor/chat', payload);
};
