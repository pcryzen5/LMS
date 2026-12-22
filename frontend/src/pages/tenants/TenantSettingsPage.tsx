import { Building2, Palette, Save, SlidersHorizontal } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { Tenant } from '../../types';

interface PolicyToggleProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const PolicyToggleRow: React.FC<PolicyToggleProps> = ({
  id,
  label,
  description,
  checked,
  onChange,
}) => (
  <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
    <div className="space-y-0.5">
      <label htmlFor={id} className="text-sm font-semibold text-slate-900 cursor-pointer block">
        {label}
      </label>
      <p className="text-xs text-slate-500 leading-relaxed">{description}</p>
    </div>
    <label htmlFor={id} className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <div className="w-11 h-6 bg-slate-300 rounded-full peer peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-checked:bg-brandGreen-500 after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full shadow-inner" />
    </label>
  </div>
);

export const TenantSettingsPage: React.FC = () => {
  const { activeTenant, refreshAuth } = useAuth();
  const { success, error } = useToast();

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [name, setName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#0d74d6');
  const [timezone, setTimezone] = useState('UTC');
  const [allowSelfEnrollment, setAllowSelfEnrollment] = useState(true);
  const [enableAiTutor, setEnableAiTutor] = useState(false);
  const [enableGuardianPortal, setEnableGuardianPortal] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!activeTenant) return;

    setIsLoading(true);
    api
      .get<{ tenant: Tenant }>(`/tenants/${activeTenant.id}`)
      .then((data) => {
        setTenant(data.tenant);
        setName(data.tenant.name);
        setTimezone(data.tenant.timezone || 'UTC');
        if (data.tenant.settings) {
          setPrimaryColor(data.tenant.settings.primaryColor || '#0d74d6');
          setAllowSelfEnrollment(data.tenant.settings.allowSelfEnrollment);
          setEnableAiTutor(Boolean(data.tenant.settings.enableAiTutor));
          setEnableGuardianPortal(Boolean(data.tenant.settings.enableGuardianPortal));
        }
      })
      .catch((err) =>
        error(err instanceof Error ? err.message : 'Failed to load organization settings')
      )
      .finally(() => setIsLoading(false));
  }, [activeTenant, error]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;

    setIsSaving(true);
    try {
      await api.patch(`/tenants/${activeTenant.id}/settings`, {
        name,
        timezone,
        primaryColor,
        allowSelfEnrollment,
        enableAiTutor,
        enableGuardianPortal,
      });

      await refreshAuth();
      success('Organization settings updated successfully');
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<Building2 className="h-8 w-8" />}
        title="No Active Organization"
        description="Select an organization from the sidebar switcher to configure settings."
      />
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 animate-fade-in">
      <Breadcrumbs items={[{ label: 'Organization Settings' }]} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Organization Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure school identity, timezone, brand accent color, and feature access policies.
          </p>
        </div>
        <Button type="submit" variant="green" isLoading={isSaving}>
          <Save className="h-4 w-4 mr-2" /> Save Changes
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* General Information */}
          <Card
            title="Organization Profile & Locale"
            subtitle="Core workspace metadata displayed across portals and certificates"
            action={<Building2 className="h-4 w-4 text-slate-400" />}
          >
            <div className="space-y-4">
              <Input
                label="Organization Display Name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Stable Slug Identifier
                  </label>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                    <span className="font-mono text-xs truncate">{tenant?.slug || ''}</span>
                    <Badge variant="gray" size="sm">
                      Read-only
                    </Badge>
                  </div>
                </div>

                <Select
                  label="Primary Timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  options={[
                    { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
                    { value: 'America/New_York', label: 'America/New York (Eastern)' },
                    { value: 'America/Chicago', label: 'America/Chicago (Central)' },
                    { value: 'America/Los_Angeles', label: 'America/Los Angeles (Pacific)' },
                    { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
                    { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
                    { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST)' },
                  ]}
                />
              </div>
            </div>
          </Card>

          {/* Feature & Access Policies */}
          <Card
            title="Feature & Access Policies"
            subtitle="Server-enforced capabilities for learners, teachers, and parents"
            action={<SlidersHorizontal className="h-4 w-4 text-slate-400" />}
          >
            <div className="space-y-3">
              <PolicyToggleRow
                id="allowSelfEnrollment"
                label="Allow Student Self-Enrollment"
                description="When enabled, students can self-enroll in authorized courses matching their grade/class. Admins can still bulk-enroll students regardless of this toggle."
                checked={allowSelfEnrollment}
                onChange={setAllowSelfEnrollment}
              />

              <PolicyToggleRow
                id="enableGuardianPortal"
                label="Enable Parent / Guardian Portal"
                description="Allow verified, consent-granted Parent / Guardian accounts to view linked student progress, released grades, and certificates."
                checked={enableGuardianPortal}
                onChange={setEnableGuardianPortal}
              />

              <PolicyToggleRow
                id="enableAiTutor"
                label="Enable AI Study Tutor (Quota & Server-Gated)"
                description="Allow students and teachers to launch scoped AI Tutor study chats (requires an AI provider API key configured on the server)."
                checked={enableAiTutor}
                onChange={setEnableAiTutor}
              />
            </div>
          </Card>
        </div>

        {/* Right Column: Branding Preview */}
        <Card
          title="Brand Appearance"
          subtitle="Accent color applied to workspace elements"
          action={<Palette className="h-4 w-4 text-slate-400" />}
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div
                className="px-4 py-3 text-white flex items-center justify-between"
                style={{ backgroundColor: primaryColor }}
              >
                <span className="text-xs font-bold truncate">
                  {name || activeTenant.name}
                </span>
                <span className="text-[10px] uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                  Preview
                </span>
              </div>
              <div className="p-3.5 bg-slate-50 text-xs text-slate-600">
                Sample school banner showing how your selected accent color contrasts with white
                header text.
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Primary Brand Color
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  aria-label="Pick primary brand color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-10 w-14 cursor-pointer rounded-xl border border-slate-300 p-1 bg-white"
                />
                <input
                  type="text"
                  aria-label="Primary brand color hex code"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <Button type="submit" variant="green" className="w-full" isLoading={isSaving}>
                <Save className="h-4 w-4 mr-2" /> Save Settings
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </form>
  );
};
