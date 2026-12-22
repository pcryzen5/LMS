import { AlertTriangle, CheckCircle, Link2, ShieldCheck, UserPlus, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { Pagination } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  createGuardianLink,
  listGuardianLinks,
  updateGuardianLink,
} from '../../services/phase5Api';
import { GuardianLinkRecord, PaginationMeta, TenantMember } from '../../types';

export const GuardianLinksPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [links, setLinks] = useState<GuardianLinkRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [guardians, setGuardians] = useState<TenantMember[]>([]);
  const [students, setStudents] = useState<TenantMember[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create link modal
  const [modalOpen, setModalOpen] = useState(false);
  const [guardianUserId, setGuardianUserId] = useState('');
  const [studentUserId, setStudentUserId] = useState('');
  const [relationship, setRelationship] = useState('PARENT');
  const [consentGranted, setConsentGranted] = useState(true);
  const [verifyImmediately, setVerifyImmediately] = useState(true);
  const [canViewProgress, setCanViewProgress] = useState(true);
  const [canViewReleasedGrades, setCanViewReleasedGrades] = useState(true);
  const [canViewCertificates, setCanViewCertificates] = useState(true);
  const [notes, setNotes] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [linksRes, membersRes] = await Promise.all([
        listGuardianLinks({ page, limit: 20 }),
        api.get<TenantMember[]>(`/tenants/${activeTenant.id}/members`).catch(() => []),
      ]);
      setLinks(linksRes.links);
      setPagination(linksRes.pagination);
      setGuardians(membersRes.filter((m) => m.role === 'PARENT_GUARDIAN' && m.isActive));
      setStudents(membersRes.filter((m) => m.role === 'STUDENT' && m.isActive));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load guardian links');
    } finally {
      setIsLoading(false);
    }
  }, [activeTenant, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardianUserId || !studentUserId) {
      showError('Select both a parent/guardian account and a student account');
      return;
    }
    setIsCreating(true);
    try {
      await createGuardianLink({
        guardianUserId,
        studentUserId,
        relationship: relationship.trim() || 'PARENT',
        consentGranted,
        verifyImmediately: consentGranted ? verifyImmediately : false,
        canViewProgress,
        canViewReleasedGrades,
        canViewCertificates,
        notes: notes.trim() || undefined,
      });
      success('Guardian link created successfully');
      setModalOpen(false);
      setNotes('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create guardian link');
    } finally {
      setIsCreating(false);
    }
  };

  const handleStatusUpdate = async (
    link: GuardianLinkRecord,
    payload: {
      status?: 'PENDING' | 'VERIFIED' | 'REVOKED';
      consentGranted?: boolean;
    }
  ) => {
    try {
      await updateGuardianLink(link.id, payload);
      success('Guardian link updated');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update guardian link');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorState message={loadError} onRetry={loadData} />;
  }

  const portalDisabled = activeTenant && !activeTenant.settings?.enableGuardianPortal;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Guardian Links & Consent Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Verify parent/guardian relationships and record explicit consent before exposing limited student progress.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <UserPlus className="mr-1.5 h-4 w-4" /> Link Guardian to Student
        </Button>
      </div>

      {portalDisabled && activeTenant && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            The Guardian Portal feature is currently disabled for <strong>{activeTenant.name}</strong>. Enable it in{' '}
            <Link to={`/tenants/${activeTenant.id}/settings`} className="font-semibold underline">
              Organization Settings
            </Link>{' '}
            so verified guardians can log in and view approved student summaries.
          </div>
        </div>
      )}

      <Card title="Registered Guardian Links">
        {links.length === 0 ? (
          <EmptyState
            icon={<Link2 className="h-6 w-6 text-slate-500" />}
            title="No guardian links yet"
            description="Create a verified, consented link between a PARENT_GUARDIAN member and a student."
            actionLabel="Link Guardian to Student"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="pb-3 pr-4">Guardian</th>
                    <th className="pb-3 pr-4">Student</th>
                    <th className="pb-3 pr-4">Status & Consent</th>
                    <th className="pb-3 pr-4">Approved Scopes</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {links.map((link) => (
                    <tr key={link.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">
                          {link.guardian
                            ? `${link.guardian.firstName} ${link.guardian.lastName}`
                            : link.guardianUserId}
                        </div>
                        <div className="text-xs text-slate-500">
                          {link.guardian?.email} · {link.relationship}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">
                          {link.student
                            ? `${link.student.firstName} ${link.student.lastName}`
                            : link.studentUserId}
                        </div>
                        <div className="text-xs text-slate-500">{link.student?.email}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge
                            variant={
                              link.status === 'VERIFIED'
                                ? 'green'
                                : link.status === 'REVOKED'
                                ? 'red'
                                : 'yellow'
                            }
                            size="sm"
                          >
                            {link.status}
                          </Badge>
                          <Badge variant={link.consentGranted ? 'blue' : 'gray'} size="sm">
                            {link.consentGranted ? 'Consent Granted' : 'No Consent'}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {[
                          link.canViewProgress && 'Progress',
                          link.canViewReleasedGrades && 'Released Grades',
                          link.canViewCertificates && 'Certificates',
                        ]
                          .filter(Boolean)
                          .join(', ') || 'None'}
                      </td>
                      <td className="py-3 text-right space-x-2">
                        {link.status !== 'VERIFIED' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              handleStatusUpdate(link, {
                                status: 'VERIFIED',
                                consentGranted: true,
                              })
                            }
                          >
                            <CheckCircle className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                            Verify & Consent
                          </Button>
                        )}
                        {link.status !== 'REVOKED' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleStatusUpdate(link, { status: 'REVOKED' })}
                          >
                            <XCircle className="mr-1 h-3.5 w-3.5 text-red-600" />
                            Revoke
                          </Button>
                        )}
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
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Link Guardian to Student"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} isLoading={isCreating}>
              <ShieldCheck className="mr-1.5 h-4 w-4" />
              Save Link
            </Button>
          </div>
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {guardians.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              No active members with the <code>PARENT_GUARDIAN</code> role exist yet. Create one in Users & Roles first.
            </p>
          ) : (
            <Select
              label="Parent / Guardian Member"
              value={guardianUserId}
              onChange={(e) => setGuardianUserId(e.target.value)}
              options={[
                { value: '', label: 'Select a Parent / Guardian...' },
                ...guardians.map((g) => ({
                  value: g.user.id,
                  label: `${g.user.firstName} ${g.user.lastName} (${g.user.email})`,
                })),
              ]}
              required
            />
          )}

          <Select
            label="Student Member"
            value={studentUserId}
            onChange={(e) => setStudentUserId(e.target.value)}
            options={[
              { value: '', label: 'Select a Student...' },
              ...students.map((s) => ({
                value: s.user.id,
                label: `${s.user.firstName} ${s.user.lastName} (${s.grade?.name || 'No Grade'})`,
              })),
            ]}
            required
          />

          <Input
            label="Relationship"
            value={relationship}
            onChange={(e) => setRelationship(e.target.value)}
            placeholder="e.g., MOTHER, FATHER, GUARDIAN"
            required
          />

          <div className="space-y-2 border-t border-slate-100 pt-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => {
                  setConsentGranted(e.target.checked);
                  if (!e.target.checked) setVerifyImmediately(false);
                }}
              />
              <span>Parental/Guardian Consent Granted</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!consentGranted}
                checked={verifyImmediately}
                onChange={(e) => setVerifyImmediately(e.target.checked)}
              />
              <span>Verify Link Immediately</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={canViewProgress}
                onChange={(e) => setCanViewProgress(e.target.checked)}
              />
              <span>Allow Viewing Course Progress</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={canViewReleasedGrades}
                onChange={(e) => setCanViewReleasedGrades(e.target.checked)}
              />
              <span>Allow Viewing Released Quiz & Assignment Grades</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={canViewCertificates}
                onChange={(e) => setCanViewCertificates(e.target.checked)}
              />
              <span>Allow Viewing Issued Certificates</span>
            </label>
          </div>

          <Input
            label="Verification Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Verified via school admissions record"
          />
        </form>
      </Modal>
    </div>
  );
};
