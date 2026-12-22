import { Building2, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { listPlatformUsers } from '../../services/classApi';
import { PlatformUserItem, Tenant } from '../../types';

type OwnerMode = 'NEW_USER' | 'EXISTING_USER';

export const CreateTenantPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, refreshAuth } = useAuth();
  const { success, error } = useToast();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [timezone, setTimezone] = useState('UTC');

  const [ownerMode, setOwnerMode] = useState<OwnerMode>('NEW_USER');
  const [existingUsers, setExistingUsers] = useState<PlatformUserItem[]>([]);
  const [selectedOwnerUserId, setSelectedOwnerUserId] = useState('');
  const [existingOwnerEmail, setExistingOwnerEmail] = useState('');

  const [ownerFirstName, setOwnerFirstName] = useState('');
  const [ownerLastName, setOwnerLastName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('Owner1234!');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!user?.isPlatformAdmin) return;
    listPlatformUsers()
      .then((res) => setExistingUsers(res.users.filter((u) => !u.isPlatformAdmin)))
      .catch(() => setExistingUsers([]));
  }, [user?.isPlatformAdmin]);

  if (!user?.isPlatformAdmin) {
    return <Navigate to="/forbidden" replace />;
  }

  const handleNameChange = (val: string) => {
    setName(val);
    const generatedSlug = val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    setSlug(generatedSlug);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
      const payload: Record<string, unknown> = {
        name,
        slug,
        timezone,
      };

      if (ownerMode === 'NEW_USER') {
        payload.owner = {
          email: ownerEmail.trim(),
          firstName: ownerFirstName.trim(),
          lastName: ownerLastName.trim(),
          password: ownerPassword,
        };
      } else if (selectedOwnerUserId) {
        payload.ownerUserId = selectedOwnerUserId;
      } else if (existingOwnerEmail.trim()) {
        payload.owner = {
          email: existingOwnerEmail.trim(),
        };
      } else {
        throw new Error('Please select an existing user or enter their account email');
      }

      const res = await api.post<{ tenant: Tenant; message: string }>('/tenants', payload);

      await refreshAuth();
      success(res.message || 'Organization created and assigned to TENANT_OWNER!');
      navigate('/platform');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create organization';
      setErrorMessage(msg);
      error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Create New School Organization
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Provision an isolated multi-tenant workspace and assign its dedicated Organization Owner (`TENANT_OWNER`).
        </p>
      </div>

      <div className="mb-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-brand-600" />
        <span>
          <strong>Six-Role Model:</strong> Platform Admin (`isPlatformAdmin`) remains strictly at the platform level.
          Each school organization is assigned directly to a <strong>TENANT_OWNER</strong>, who can then create
          Administrators (`TENANT_ADMIN`), Teachers (`TEACHER`), Students (`STUDENT`), and Parents / Guardians
          (`PARENT_GUARDIAN`).
        </span>
      </div>

      <Card>
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
              {errorMessage}
            </div>
          )}

          <Input
            label="School / Organization Name"
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="e.g. Greenwood International School"
            required
          />

          <Input
            label="URL Identifier (Slug)"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            placeholder="greenwood-international"
            helperText="Lowercase letters, numbers, and hyphens only."
            required
          />

          <Select
            label="Default Timezone"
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

          <div className="border-t border-slate-100 pt-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Assign Organization Owner (`TENANT_OWNER`)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign the school directly to a new owner account or an existing registered user.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setOwnerMode('NEW_USER')}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs font-medium transition-all ${
                  ownerMode === 'NEW_USER'
                    ? 'border-brand-600 bg-brand-50/50 text-slate-900 ring-1 ring-brand-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserPlus className="h-4 w-4 text-brand-600 shrink-0" />
                <div>
                  <div className="font-semibold">Create New Owner Account</div>
                  <div className="text-[11px] text-slate-500">Provision fresh credentials</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setOwnerMode('EXISTING_USER')}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs font-medium transition-all ${
                  ownerMode === 'EXISTING_USER'
                    ? 'border-brand-600 bg-brand-50/50 text-slate-900 ring-1 ring-brand-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <div>
                  <div className="font-semibold">Assign Existing User</div>
                  <div className="text-[11px] text-slate-500">Select or enter existing account</div>
                </div>
              </button>
            </div>

            {ownerMode === 'NEW_USER' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Owner First Name"
                    value={ownerFirstName}
                    onChange={(e) => setOwnerFirstName(e.target.value)}
                    placeholder="e.g. Rajesh"
                    required
                  />
                  <Input
                    label="Owner Last Name"
                    value={ownerLastName}
                    onChange={(e) => setOwnerLastName(e.target.value)}
                    placeholder="e.g. Verma"
                    required
                  />
                </div>
                <Input
                  label="Owner Email"
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@school.edu"
                  required
                />
                <Input
                  label="Initial Password"
                  type="text"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  helperText="Minimum 6 characters. The owner will be prompted to update on first login."
                  required
                />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                {existingUsers.length > 0 && (
                  <Select
                    label="Select Registered User"
                    value={selectedOwnerUserId}
                    onChange={(e) => {
                      setSelectedOwnerUserId(e.target.value);
                      if (e.target.value) setExistingOwnerEmail('');
                    }}
                    options={[
                      { value: '', label: '-- Or enter email manually below --' },
                      ...existingUsers.map((u) => ({
                        value: u.id,
                        label: `${u.firstName} ${u.lastName} (${u.email})`,
                      })),
                    ]}
                  />
                )}
                {!selectedOwnerUserId && (
                  <Input
                    label="Existing User Email"
                    type="email"
                    value={existingOwnerEmail}
                    onChange={(e) => setExistingOwnerEmail(e.target.value)}
                    placeholder="existing.user@school.edu"
                    helperText="Must match an active registered user account."
                    required={!selectedOwnerUserId}
                  />
                )}
              </div>
            )}
          </div>

          <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/platform')}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={isLoading}>
              <Building2 className="h-4 w-4 mr-2" /> Create & Assign Owner
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};
