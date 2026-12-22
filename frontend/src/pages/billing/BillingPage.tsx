import { AlertTriangle, CreditCard, Info } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Skeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../context/ToastContext';
import {
  AccessState,
  getMySubscription,
  startCheckout,
  TenantSubscriptionResponse,
  UsageLine,
} from '../../services/billingApi';
import { ApiError } from '../../services/api';

const accessLabels: Record<AccessState, { label: string; variant: 'green' | 'yellow' | 'red' | 'gray' }> = {
  FULL: { label: 'Active access', variant: 'green' },
  GRACE: { label: 'Payment overdue – grace period', variant: 'yellow' },
  READ_ONLY: { label: 'Read-only', variant: 'red' },
  NONE: { label: 'No subscription (read-only)', variant: 'red' },
};

const featureLabels: Record<string, string> = {
  feature_ai_tutor: 'AI tutor',
  feature_coding_labs: 'Coding labs',
};

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

const UsageRow: React.FC<{ label: string; line: UsageLine }> = ({ label, line }) => {
  const unlimited = line.limit === null;
  const percent = unlimited || !line.limit ? 0 : (line.used / line.limit) * 100;
  const full = !unlimited && line.limit !== null && line.used >= line.limit;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className={full ? 'font-semibold text-red-600' : 'text-slate-600'}>
          {line.used} / {unlimited ? 'Unlimited' : line.limit}
        </span>
      </div>
      {!unlimited && <ProgressBar percent={percent} />}
      {full && <p className="text-xs text-red-600">Limit reached – new additions are blocked until the plan is changed.</p>}
    </div>
  );
};

export const BillingPage: React.FC = () => {
  const { error: showError } = useToast();
  const [data, setData] = useState<TenantSubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | Error | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await getMySubscription());
    } catch (err) {
      setLoadError(err instanceof Error ? err : new Error('Failed to load subscription'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCheckout = async () => {
    setCheckoutBusy(true);
    try {
      await startCheckout();
    } catch (err) {
      // Expected today: 503 BILLING_PROVIDER_UNCONFIGURED. Show the server's honest message.
      showError(err instanceof Error ? err.message : 'Checkout is unavailable');
    } finally {
      setCheckoutBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (loadError || !data) {
    const denied = loadError instanceof ApiError && loadError.statusCode === 403;
    return (
      <ErrorState
        title={denied ? 'Access denied' : 'Could not load subscription'}
        message={
          denied
            ? 'Only organization owners and administrators can view billing and usage.'
            : loadError?.message ?? 'Unknown error'
        }
        onRetry={denied ? undefined : load}
      />
    );
  }

  const { subscription, usage, entitlements, provider } = data;
  const access = accessLabels[subscription.accessState];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Subscription &amp; Usage</h1>
        <p className="text-sm text-slate-600">Your plan, limits and current usage for this organization.</p>
      </div>

      {subscription.accessState === 'GRACE' && (
        <div role="alert" className="flex gap-2 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            Payment is overdue. You can keep working until {fmtDate(subscription.gracePeriodEnd)}, after which the
            organization becomes read-only. Your data is never deleted.
          </span>
        </div>
      )}
      {(subscription.accessState === 'READ_ONLY' || subscription.accessState === 'NONE') && (
        <div role="alert" className="flex gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            This organization is read-only: creating courses, members, uploads and assessments is disabled. Existing
            data remains available to read.
          </span>
        </div>
      )}

      <Card title="Current plan">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div>
            <dt className="text-slate-500">Plan</dt>
            <dd className="font-semibold text-slate-900">{subscription.plan?.name ?? 'None assigned'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Status</dt>
            <dd className="flex gap-2">
              <Badge variant="blue">{subscription.status ?? 'NONE'}</Badge>
              <Badge variant={access.variant}>{access.label}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Current period ends</dt>
            <dd className="font-medium">{fmtDate(subscription.currentPeriodEnd)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Grace period ends</dt>
            <dd className="font-medium">{fmtDate(subscription.gracePeriodEnd)}</dd>
          </div>
        </dl>
      </Card>

      <Card title="Usage vs plan limits">
        <div className="space-y-4">
          <UsageRow label="Students" line={usage.students} />
          <UsageRow label="Teachers" line={usage.teachers} />
          <UsageRow label="Courses" line={usage.courses} />
          <UsageRow label="Video assets" line={usage.videoAssets} />
          <UsageRow label="Video uploads today (UTC)" line={usage.videoUploadsToday} />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Students and teachers count active members only. Counts come from the database, not the browser.
        </p>
      </Card>

      <Card title="Included features">
        <ul className="flex flex-wrap gap-2">
          {Object.entries(entitlements.features).map(([key, enabled]) => (
            <li key={key}>
              <Badge variant={enabled ? 'green' : 'gray'}>
                {featureLabels[key] ?? key}: {enabled ? 'included' : 'not included'}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Billing gateway">
        <div className="flex gap-2 text-sm text-slate-700">
          <Info className="h-5 w-5 shrink-0 text-slate-500" />
          <div className="space-y-2">
            <p>
              <strong>
                {provider.mode === 'mock_local_only'
                  ? 'Local mock adapter (development only)'
                  : 'No billing gateway configured'}
              </strong>
              . {provider.message}
            </p>
            <p className="text-xs text-slate-500">
              Online payment is not available. Contact your platform administrator to change plans.
            </p>
            <Button variant="outline" size="sm" onClick={handleCheckout} isLoading={checkoutBusy}>
              <CreditCard className="mr-2 h-4 w-4" />
              Change plan online
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
