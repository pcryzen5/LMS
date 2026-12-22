import { ScrollText } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Table';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { AuditEvent } from '../../types';

export const AuditLogsPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { error } = useToast();

  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const fetchAuditEvents = (page = 1) => {
    setIsLoading(true);

    const headers: HeadersInit = activeTenant ? { 'X-Tenant-Id': activeTenant.id } : {};

    api
      .get<{
        events: AuditEvent[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/audit?page=${page}&limit=15`, headers)
      .then((data) => {
        setEvents(data.events);
        setCurrentPage(data.pagination.page);
        setTotalPages(data.pagination.totalPages);
        setTotalCount(data.pagination.total);
      })
      .catch((err) => error(err instanceof Error ? err.message : 'Failed to load audit events'))
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    fetchAuditEvents(currentPage);
  }, [activeTenant, currentPage]);

  const getActionBadgeVariant = (action: string) => {
    if (action.includes('LOGIN') || action.includes('REGISTER')) return 'blue';
    if (action.includes('CREATED') || action.includes('INVITED')) return 'green';
    if (action.includes('UPDATED') || action.includes('SWITCHED')) return 'yellow';
    if (action.includes('FAILED') || action.includes('DELETED')) return 'red';
    return 'gray';
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: 'Audit Trail' }]} />

      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Security & Audit Logs</h1>
        <p className="mt-1 text-sm text-slate-500">
          Traceable timeline of security events, administrative changes, and membership mutations.
        </p>
      </div>

      <Card>
        {isLoading ? (
          <div className="space-y-3">
            <CardSkeleton />
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-6 w-6" />}
            title="No audit events recorded"
            description="Audit events will appear here as members interact with the organization."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400 bg-slate-50/50">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={getActionBadgeVariant(ev.action)}>
                        {ev.action.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {ev.user ? (
                        <span className="font-medium text-slate-900">{ev.user.email}</span>
                      ) : (
                        <span className="text-slate-400">System / Anonymous</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">
                      {ev.entityType} {ev.entityId ? `(#${ev.entityId.slice(0, 8)})` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-400">
                      {ev.ipAddress || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalCount}
              onPageChange={(p) => setCurrentPage(p)}
            />
          </div>
        )}
      </Card>
    </div>
  );
};
