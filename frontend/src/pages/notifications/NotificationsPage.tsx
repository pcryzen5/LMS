import { useLiveQuery } from '@neon/realtime-react';
import { Bell, CheckCheck, ExternalLink, MailCheck, Radio, Settings2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Skeleton } from '../../components/ui/Skeleton';
import { Pagination } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { realtimeClient, type SealedNotificationsQuery } from '../../services/neonRealtime';
import {
  fetchSealedNotifications,
  getNotificationPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from '../../services/phase5Api';
import {
  NotificationPreferences,
  NotificationRecord,
  PaginationMeta,
} from '../../types';

function normalizeLiveNotificationRow(row: NotificationRecord): NotificationRecord {
  const rawCreated = row.createdAt as unknown;
  const rawRead = row.readAt as unknown;
  return {
    ...row,
    createdAt: rawCreated instanceof Date ? rawCreated.toISOString() : String(rawCreated),
    readAt:
      rawRead instanceof Date
        ? rawRead.toISOString()
        : rawRead === null || rawRead === undefined
          ? null
          : String(rawRead),
  };
}

const LiveNotificationsSync: React.FC<{
  sealedQuery: SealedNotificationsQuery;
  onSync: (rows: NotificationRecord[]) => void;
}> = ({ sealedQuery, onSync }) => {
  const { data, status } = useLiveQuery(sealedQuery, {
    refreshQuery: fetchSealedNotifications,
  });

  useEffect(() => {
    if (data) {
      onSync(data.map(normalizeLiveNotificationRow));
    }
  }, [data, onSync]);

  if (status === 'live') {
    return (
      <Badge variant="green" size="sm">
        <Radio className="mr-1 h-3 w-3" />
        Live
      </Badge>
    );
  }
  if (status === 'stale' || status === 'connecting') {
    return (
      <Badge variant="gray" size="sm">
        Syncing…
      </Badge>
    );
  }
  return null;
};

export const NotificationsPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [sealedQuery, setSealedQuery] = useState<SealedNotificationsQuery | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleLiveSync = useCallback(
    (rows: NotificationRecord[]) => {
      if (page !== 1) return;
      setUnreadCount(rows.filter((r) => !r.isRead).length);
      const visible = unreadOnly ? rows.filter((r) => !r.isRead) : rows;
      setNotifications(visible.slice(0, 15));
    },
    [page, unreadOnly]
  );

  useEffect(() => {
    if (!realtimeClient || !activeTenant?.id) {
      setSealedQuery(null);
      return;
    }
    let cancelled = false;
    fetchSealedNotifications()
      .then((sq) => {
        if (!cancelled) setSealedQuery(sq);
      })
      .catch(() => {
        if (!cancelled) setSealedQuery(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTenant?.id]);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [notifRes, prefsRes] = await Promise.all([
        listNotifications({ page, limit: 15, unreadOnly }),
        getNotificationPreferences(),
      ]);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      setPagination(notifRes.pagination);
      setPrefs(prefsRes);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [page, unreadOnly]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleMarkRead = async (notificationId: string) => {
    try {
      const updated = await markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? updated : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to mark notification read');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await markAllNotificationsRead();
      success(`Marked ${res.updatedCount} notification(s) as read`);
      await loadAll();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to mark all notifications read');
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs) return;
    setIsSavingPrefs(true);
    try {
      const saved = await updateNotificationPreferences({
        inAppEnabled: prefs.inAppEnabled,
        emailEnabled: prefs.emailEnabled,
        assessmentAlerts: prefs.assessmentAlerts,
        certificateAlerts: prefs.certificateAlerts,
      });
      setPrefs(saved);
      success('Notification preferences updated');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to save preferences');
    } finally {
      setIsSavingPrefs(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorState message={loadError} onRetry={loadAll} />;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            Notifications
            {realtimeClient && sealedQuery && (
              <LiveNotificationsSync sealedQuery={sealedQuery} onSync={handleLiveSync} />
            )}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tenant-scoped alerts and announcements for <span className="font-medium">{activeTenant?.name}</span> ·{' '}
            <span className="font-semibold text-brand-700">{unreadCount} unread</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={unreadOnly ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setPage(1);
              setUnreadOnly((v) => !v);
            }}
          >
            {unreadOnly ? 'Showing Unread Only' : 'Filter Unread'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0}
          >
            <CheckCheck className="mr-1.5 h-4 w-4" />
            Mark All Read
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Inbox">
            {notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-6 w-6 text-slate-500" />}
                title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
                description="Grades, issued certificates, and teacher announcements appear here."
              />
            ) : (
              <>
                <div className="divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`py-4 first:pt-0 last:pb-0 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between ${
                        n.isRead ? 'opacity-80' : ''
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {!n.isRead && (
                            <span className="h-2 w-2 rounded-full bg-brand-600" aria-label="Unread" />
                          )}
                          <span className="font-semibold text-sm text-slate-900">{n.title}</span>
                          <Badge variant="blue" size="sm">
                            {n.type}
                          </Badge>
                          {n.emailDeliveryStatus !== 'NOT_APPLICABLE' && (
                            <Badge variant="gray" size="sm">
                              Email: {n.emailDeliveryStatus}
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-slate-600">{n.message}</p>
                        <div className="flex items-center gap-4 text-xs text-slate-500">
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                          {n.linkUrl && (
                            <Link
                              to={n.linkUrl}
                              className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                            >
                              Open <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                      {!n.isRead && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleMarkRead(n.id)}
                          className="shrink-0"
                        >
                          Mark Read
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-4">
                  <Pagination
                    currentPage={pagination.page}
                    totalPages={Math.max(1, pagination.totalPages)}
                    totalItems={pagination.total}
                    onPageChange={setPage}
                  />
                </div>
              </>
            )}
          </Card>
        </div>

        <div>
          <Card
            className="bg-white"
            title="Notification Preferences"
            action={<Settings2 className="h-4 w-4 text-slate-400" />}
          >
            {prefs && (
              <form onSubmit={handleSavePreferences} className="space-y-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.inAppEnabled}
                    onChange={(e) => setPrefs({ ...prefs, inAppEnabled: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">In-App Inbox Alerts</span>
                    <span className="block text-xs text-slate-500">
                      Show alerts inside your LearnSphere notification feed.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.emailEnabled}
                    onChange={(e) => setPrefs({ ...prefs, emailEnabled: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">Email Notifications</span>
                    <span className="block text-xs text-slate-500">
                      Dispatch email notifications via the configured provider adapter.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.assessmentAlerts}
                    onChange={(e) => setPrefs({ ...prefs, assessmentAlerts: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      Assessment & Grade Alerts
                    </span>
                    <span className="block text-xs text-slate-500">
                      Notify when quiz results are released or assignments are graded.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.certificateAlerts}
                    onChange={(e) => setPrefs({ ...prefs, certificateAlerts: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">Certificate Issuance</span>
                    <span className="block text-xs text-slate-500">
                      Notify when a verified course completion certificate is issued.
                    </span>
                  </span>
                </label>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex items-start gap-2">
                  <MailCheck className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" />
                  <span>
                    Local / staging environments without live email credentials log delivery attempts locally (<code>LOGGED_LOCAL</code>) instead of sending external emails.
                  </span>
                </div>

                <Button type="submit" className="w-full" isLoading={isSavingPrefs}>
                  Save Preferences
                </Button>
              </form>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
