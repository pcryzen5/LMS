import {
  Building2,
  CheckCircle2,
  CreditCard,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SearchInput } from '../../components/ui/SearchInput';
import { Skeleton } from '../../components/ui/Skeleton';
import { Pagination } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  getPlatformOverview,
  listPlatformTenants,
  updatePlatformTenantStatus,
} from '../../services/phase5Api';
import { PaginationMeta, PlatformOverviewResponse, PlatformTenantItem } from '../../types';

type StatusFilter = 'ALL' | 'ACTIVE' | 'SUSPENDED';

export const PlatformAdminPage: React.FC = () => {
  const { user } = useAuth();
  const { success, error: showError } = useToast();

  const [overview, setOverview] = useState<PlatformOverviewResponse | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTenant, setSelectedTenant] = useState<PlatformTenantItem | null>(null);
  const [reason, setReason] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [ov, listRes] = await Promise.all([
        getPlatformOverview(),
        listPlatformTenants({ page, limit: 20 }),
      ]);
      setOverview(ov);
      setTenants(listRes.tenants);
      setPagination(listRes.pagination);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Platform Admin Portal');
    } finally {
      setIsLoading(false);
    }
  }, [page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenant) return;
    if (reason.trim().length < 3) {
      showError('Please provide a reason of at least 3 characters for the audit log.');
      return;
    }
    setIsUpdating(true);
    try {
      const targetStatus = !selectedTenant.isActive;
      await updatePlatformTenantStatus(selectedTenant.id, {
        isActive: targetStatus,
        reason: reason.trim(),
      });
      success(
        `${selectedTenant.name} ${targetStatus ? 'activated' : 'suspended'} successfully.`
      );
      setSelectedTenant(null);
      setReason('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update organization status');
    } finally {
      setIsUpdating(false);
    }
  };

  if (!user?.isPlatformAdmin) {
    return (
      <ErrorState
        title="Platform Administrator Access Required"
        message="This portal is restricted to audited platform administrators."
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError || !overview) {
    return (
      <ErrorState
        title="Platform Portal Error"
        message={loadError || 'Unable to load platform overview.'}
        onRetry={loadData}
      />
    );
  }

  const filteredTenants = tenants.filter((t) => {
    if (statusFilter === 'ACTIVE' && !t.isActive) return false;
    if (statusFilter === 'SUSPENDED' && t.isActive) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      return t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumbs items={[{ label: 'Platform Administration' }]} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Platform Administration
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Least-privilege multi-tenant overview, school provisioning, and audited access controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/platform/billing">
            <Button variant="outline" size="sm">
              <CreditCard className="h-4 w-4 mr-1.5" /> Plans &amp; Billing
            </Button>
          </Link>
          <Link to="/tenants/create">
            <Button variant="green" size="sm">
              <Plus className="h-4 w-4 mr-1.5" /> Create Organization
            </Button>
          </Link>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl glass-surface px-4 py-3 text-xs text-ink-secondary">
        <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-brandBlue-600" />
        <span>
          <strong className="text-ink-primary">Least-Privilege Boundary:</strong> Platform operators monitor aggregate metrics and
          organization states only. All status toggles require an audit reason. Private student
          submissions and quiz answer keys are never exposed here.
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Organizations
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{overview.totalTenants}</p>
              <p className="mt-1 text-xs text-slate-500">
                {overview.activeTenants} active · {overview.inactiveTenants} suspended
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600">
              <Building2 className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Total Users
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{overview.totalUsers}</p>
              <p className="mt-1 text-xs text-slate-500">{overview.totalEnrollments} enrollments</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Courses &amp; Certs
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{overview.totalCourses}</p>
              <p className="mt-1 text-xs text-slate-500">{overview.totalCertificates} certificates</p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Audit Events
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.totalAuditEvents}
              </p>
              <p className="mt-1 text-xs text-slate-500">Across all tenants</p>
            </div>
            <div className="p-2.5 rounded-xl bg-brandTeal-50/90 border border-brandTeal-200/70 text-brandTeal-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Registered Organizations"
        subtitle="Filter by name, slug, or active status to manage tenant access"
      >
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 max-w-md">
            <SearchInput
              placeholder="Search organizations by name or slug..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClear={() => setSearchTerm('')}
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['ALL', 'ACTIVE', 'SUSPENDED'] as StatusFilter[]).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === status
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {status === 'ALL' ? 'All' : status === 'ACTIVE' ? 'Active' : 'Suspended'}
              </button>
            ))}
          </div>
        </div>

        {filteredTenants.length === 0 ? (
          <EmptyState
            title="No matching organizations"
            description={
              searchTerm || statusFilter !== 'ALL'
                ? 'Try clearing your search or status filter.'
                : 'No tenant workspaces exist in PostgreSQL yet.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="pb-3 pr-4">Organization</th>
                    <th className="pb-3 pr-4">Slug &amp; Timezone</th>
                    <th className="pb-3 pr-4">Members</th>
                    <th className="pb-3 pr-4">Courses</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTenants.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 pr-4 font-semibold text-slate-900">{t.name}</td>
                      <td className="py-3.5 pr-4 text-xs text-slate-500">
                        <span className="font-mono">{t.slug}</span> · {t.timezone}
                      </td>
                      <td className="py-3.5 pr-4 text-slate-700">{t.memberCount}</td>
                      <td className="py-3.5 pr-4 text-slate-700">{t.courseCount}</td>
                      <td className="py-3.5 pr-4">
                        <Badge variant={t.isActive ? 'green' : 'red'} size="sm">
                          {t.isActive ? 'Active' : 'Suspended'}
                        </Badge>
                      </td>
                      <td className="py-3.5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedTenant(t);
                            setReason('');
                          }}
                        >
                          {t.isActive ? (
                            <>
                              <PauseCircle className="mr-1.5 h-4 w-4 text-red-600" />
                              Suspend
                            </>
                          ) : (
                            <>
                              <PlayCircle className="mr-1.5 h-4 w-4 text-emerald-600" />
                              Activate
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

      <Modal
        isOpen={Boolean(selectedTenant)}
        onClose={() => setSelectedTenant(null)}
        title={
          selectedTenant
            ? `${selectedTenant.isActive ? 'Suspend' : 'Activate'} ${selectedTenant.name}`
            : 'Update Organization Status'
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSelectedTenant(null)}>
              Cancel
            </Button>
            <Button
              variant={selectedTenant?.isActive ? 'danger' : 'primary'}
              onClick={handleToggleTenant}
              isLoading={isUpdating}
            >
              Confirm {selectedTenant?.isActive ? 'Suspension' : 'Activation'}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleToggleTenant} className="space-y-4">
          <p className="text-sm text-slate-600">
            This audited action changes <strong>{selectedTenant?.name}</strong>&apos;s active access
            state.
          </p>
          <Input
            label="Audit Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Scheduled maintenance or compliance hold review"
            required
          />
        </form>
      </Modal>
    </div>
  );
};
