import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../context/ToastContext';
import {
  assignTenantSubscription,
  BillingEventRow,
  listBillingEvents,
  listPlatformPlans,
  listPlatformSubscriptions,
  PlanRecord,
  PlatformSubscriptionRow,
  SubscriptionStatus,
  updatePlatformPlan,
} from '../../services/billingApi';

const NUMERIC_KEYS: Array<{ key: string; label: string }> = [
  { key: 'max_students', label: 'Max students' },
  { key: 'max_teachers', label: 'Max teachers' },
  { key: 'max_courses', label: 'Max courses' },
  { key: 'max_video_assets', label: 'Max video assets' },
  { key: 'max_video_uploads_per_day', label: 'Video uploads / day' },
];
const FEATURE_KEYS: Array<{ key: string; label: string }> = [
  { key: 'feature_ai_tutor', label: 'AI tutor' },
  { key: 'feature_coding_labs', label: 'Coding labs' },
];
const STATUSES: SubscriptionStatus[] = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'];

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const PlatformBillingPage: React.FC = () => {
  const { success, error: showError } = useToast();
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [subs, setSubs] = useState<PlatformSubscriptionRow[]>([]);
  const [events, setEvents] = useState<BillingEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editPlan, setEditPlan] = useState<PlanRecord | null>(null);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [features, setFeatures] = useState<Record<string, boolean>>({});

  const [editSub, setEditSub] = useState<PlatformSubscriptionRow | null>(null);
  const [subPlan, setSubPlan] = useState('');
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>('ACTIVE');
  const [subEnd, setSubEnd] = useState('');
  const [subGrace, setSubGrace] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [p, s, e] = await Promise.all([listPlatformPlans(), listPlatformSubscriptions(1), listBillingEvents(1)]);
      setPlans(p.plans);
      setSubs(s.subscriptions);
      setEvents(e.events);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load billing data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openPlan = (plan: PlanRecord) => {
    setEditPlan(plan);
    setLimits(
      Object.fromEntries(
        NUMERIC_KEYS.map(({ key }) => [key, plan.entitlements.numeric[key] === null ? '' : String(plan.entitlements.numeric[key] ?? '')])
      )
    );
    setFeatures(Object.fromEntries(FEATURE_KEYS.map(({ key }) => [key, Boolean(plan.entitlements.features[key])])));
  };

  const savePlan = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editPlan) return;
    setBusy(true);
    try {
      const entitlements: Array<{ key: string; limitValue?: number | null; enabled?: boolean }> = [
        ...NUMERIC_KEYS.map(({ key }) => ({
          key,
          limitValue: limits[key] === '' ? null : Number(limits[key]),
          enabled: true,
        })),
        ...FEATURE_KEYS.map(({ key }) => ({ key, enabled: features[key] })),
      ];
      if (entitlements.some((e) => e.limitValue !== null && e.limitValue !== undefined && (!Number.isInteger(e.limitValue) || e.limitValue < 0))) {
        showError('Limits must be whole numbers ≥ 0 (leave blank for unlimited).');
        return;
      }
      await updatePlatformPlan(editPlan.id, { entitlements });
      success(`Plan "${editPlan.name}" updated. Enforcement applies immediately.`);
      setEditPlan(null);
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setBusy(false);
    }
  };

  const openSub = (row: PlatformSubscriptionRow) => {
    setEditSub(row);
    setSubPlan(row.plan.slug);
    setSubStatus(row.status);
    setSubEnd(toLocalInput(new Date(row.currentPeriodEnd)));
    setSubGrace(row.gracePeriodEnd ? toLocalInput(new Date(row.gracePeriodEnd)) : '');
  };

  const saveSub = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editSub) return;
    setBusy(true);
    try {
      await assignTenantSubscription(editSub.tenant.id, {
        planSlug: subPlan,
        status: subStatus,
        currentPeriodEnd: new Date(subEnd).toISOString(),
        gracePeriodEnd: subGrace ? new Date(subGrace).toISOString() : null,
      });
      success(`Subscription updated for ${editSub.tenant.name}.`);
      setEditSub(null);
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update subscription');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (loadError) {
    return <ErrorState title="Could not load billing data" message={loadError} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Plans &amp; Subscriptions</h1>
        <p className="text-sm text-slate-600">
          Platform administration. No payment gateway is connected; subscriptions here are assigned manually and no
          prices are stored.
        </p>
      </div>

      <Card title="Plans">
        {plans.length === 0 ? (
          <EmptyState title="No plans" description="Run the seed or create plans via the API." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-2 pr-4">Plan</th>
                  <th className="pr-4">Students</th>
                  <th className="pr-4">Teachers</th>
                  <th className="pr-4">Courses</th>
                  <th className="pr-4">Subscribers</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="py-2 pr-4 font-medium">
                      {p.name} <span className="text-xs text-slate-400">({p.slug})</span>{' '}
                      {!p.isActive && <Badge variant="gray">inactive</Badge>}
                    </td>
                    <td>{p.entitlements.numeric.max_students ?? '∞'}</td>
                    <td>{p.entitlements.numeric.max_teachers ?? '∞'}</td>
                    <td>{p.entitlements.numeric.max_courses ?? '∞'}</td>
                    <td>{p.subscriberCount}</td>
                    <td className="text-right">
                      <Button size="sm" variant="outline" onClick={() => openPlan(p)}>
                        Edit limits
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Tenant subscriptions">
        {subs.length === 0 ? (
          <EmptyState title="No subscriptions" description="Tenants appear here once they have a subscription." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-2 pr-4">Organization</th>
                  <th className="pr-4">Plan</th>
                  <th className="pr-4">Status</th>
                  <th className="pr-4">Access</th>
                  <th className="pr-4">Period ends</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.tenant.id} className="border-t">
                    <td className="py-2 pr-4 font-medium">{s.tenant.name}</td>
                    <td className="pr-4">{s.plan.name}</td>
                    <td className="pr-4">
                      <Badge variant="blue">{s.status}</Badge>
                    </td>
                    <td className="pr-4">
                      <Badge variant={s.accessState === 'FULL' ? 'green' : s.accessState === 'GRACE' ? 'yellow' : 'red'}>
                        {s.accessState}
                      </Badge>
                    </td>
                    <td className="pr-4">{new Date(s.currentPeriodEnd).toLocaleDateString()}</td>
                    <td className="text-right">
                      <Button size="sm" variant="outline" onClick={() => openSub(s)}>
                        Change
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent billing webhook events">
        {events.length === 0 ? (
          <EmptyState title="No webhook events" description="No billing provider has delivered events yet." />
        ) : (
          <ul className="divide-y text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge variant={e.status === 'PROCESSED' ? 'green' : e.status === 'FAILED' ? 'red' : 'gray'}>{e.status}</Badge>
                <span className="font-mono text-xs">{e.eventType}</span>
                <span className="text-slate-500">{e.provider}</span>
                <span className="ml-auto text-xs text-slate-400">{new Date(e.receivedAt).toLocaleString()}</span>
                {e.error && <span className="w-full text-xs text-red-600">{e.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal isOpen={Boolean(editPlan)} onClose={() => setEditPlan(null)} title={`Edit limits – ${editPlan?.name ?? ''}`}>
        <form onSubmit={savePlan} className="space-y-3">
          {NUMERIC_KEYS.map(({ key, label }) => (
            <Input
              key={key}
              label={`${label} (blank = unlimited)`}
              type="number"
              min={0}
              value={limits[key] ?? ''}
              onChange={(e) => setLimits((l) => ({ ...l, [key]: e.target.value }))}
            />
          ))}
          {FEATURE_KEYS.map(({ key, label }) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(features[key])}
                onChange={(e) => setFeatures((f) => ({ ...f, [key]: e.target.checked }))}
              />
              {label} included
            </label>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditPlan(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={busy}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(editSub)} onClose={() => setEditSub(null)} title={`Subscription – ${editSub?.tenant.name ?? ''}`}>
        <form onSubmit={saveSub} className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Plan</span>
            <select className="w-full rounded-lg border px-3 py-2" value={subPlan} onChange={(e) => setSubPlan(e.target.value)}>
              {plans.filter((p) => p.isActive || p.slug === subPlan).map((p) => (
                <option key={p.id} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Status</span>
            <select
              className="w-full rounded-lg border px-3 py-2"
              value={subStatus}
              onChange={(e) => setSubStatus(e.target.value as SubscriptionStatus)}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <Input label="Current period ends" type="datetime-local" value={subEnd} onChange={(e) => setSubEnd(e.target.value)} required />
          <Input label="Grace period ends (optional)" type="datetime-local" value={subGrace} onChange={(e) => setSubGrace(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditSub(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={busy}>
              Save
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
