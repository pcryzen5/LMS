import {
  AlertTriangle,
  CheckCircle,
  Edit2,
  Mail,
  RotateCcw,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SearchInput } from '../../components/ui/SearchInput';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { GradeLevel, TenantMember, TenantRole } from '../../types';

type CreatableRole = 'TENANT_ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT_GUARDIAN';

const CLASS_NUMBERS = Array.from({ length: 10 }, (_, idx) => String(idx + 1));
const DIVISIONS_A_TO_Z = Array.from({ length: 26 }, (_, idx) => String.fromCharCode(65 + idx));

function inferClassNumberFromGradeName(name?: string | null): string {
  if (!name) return '';
  const match = name.match(/(?:Grade|Class)\s*(10|[1-9])\b/i);
  return match ? match[1] : '';
}

export const TenantMembersPage: React.FC = () => {
  const { user: currentUser, activeTenant } = useAuth();
  const { success, error } = useToast();

  const [members, setMembers] = useState<TenantMember[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // Create User Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState('');
  const [createFirstName, setCreateFirstName] = useState('');
  const [createLastName, setCreateLastName] = useState('');
  const [createPassword, setCreatePassword] = useState('Student1234!');
  const [createRole, setCreateRole] = useState<CreatableRole>('STUDENT');
  const [createGradeId, setCreateGradeId] = useState<string>('');
  const [createClassNumber, setCreateClassNumber] = useState<string>('1');
  const [createDivision, setCreateDivision] = useState<string>('A');
  const [sendEnrollmentEmail, setSendEnrollmentEmail] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Edit User Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TenantMember | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRole, setEditRole] = useState<CreatableRole>('STUDENT');
  const [editGradeId, setEditGradeId] = useState<string>('');
  const [editClassNumber, setEditClassNumber] = useState<string>('1');
  const [editDivision, setEditDivision] = useState<string>('A');
  const [editIsActive, setEditIsActive] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);

  // Delete Member Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [memberToDelete, setMemberToDelete] = useState<TenantMember | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Invite Modal State
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CreatableRole>('STUDENT');
  const [isInviting, setIsInviting] = useState(false);

  const isOwner = activeTenant?.role === 'TENANT_OWNER';
  const isAdmin = activeTenant?.role === 'TENANT_ADMIN';
  const isTeacher = activeTenant?.role === 'TEACHER';
  const isOwnerOrAdmin = isOwner || isAdmin;
  // Strict 6-Role Rule: ONLY TENANT_OWNER and TENANT_ADMIN can create users.
  const canCreateUsers = isOwnerOrAdmin;

  const isGradeCoordinator = isAdmin && Boolean(activeTenant?.gradeId);
  const lockedGradeId = isGradeCoordinator ? activeTenant!.gradeId! : null;
  const lockedGradeObj = lockedGradeId ? grades.find((g) => g.id === lockedGradeId) : null;
  const lockedClassNumber = lockedGradeObj
    ? (lockedGradeObj.orderIndex >= 1 && lockedGradeObj.orderIndex <= 10
        ? String(lockedGradeObj.orderIndex)
        : inferClassNumberFromGradeName(lockedGradeObj.name)) || null
    : null;

  const activeTenantId = activeTenant?.id;
  const fetchSeqRef = useRef(0);

  const fetchMembers = useCallback(async () => {
    if (!activeTenantId) return;
    const seq = ++fetchSeqRef.current;
    setIsLoading(true);

    try {
      const [membersData, gradesData] = await Promise.all([
        api.get<TenantMember[]>(`/tenants/${activeTenantId}/members`),
        api.get<GradeLevel[]>(`/tenants/${activeTenantId}/grades`).catch(() => []),
      ]);
      if (seq !== fetchSeqRef.current) return;
      setMembers(membersData);
      setGrades(gradesData);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      error(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [activeTenantId, error]);

  useEffect(() => {
    fetchMembers();
    return () => {
      fetchSeqRef.current += 1;
    };
  }, [fetchMembers]);

  const creatableRoleOptions = [
    { value: 'STUDENT', label: 'Student — Segregated by Class (1–10) & Division (A–Z)' },
    { value: 'TEACHER', label: 'Teacher — Teach assigned classes/subjects and grade work' },
    {
      value: 'PARENT_GUARDIAN',
      label: 'Parent / Guardian — Consented read-only access to linked student progress',
    },
    ...(isOwner
      ? [
          {
            value: 'TENANT_ADMIN',
            label: 'Administrator — Manage teachers, students, classes, and subjects',
          },
        ]
      : []),
  ];

  const canModifyMember = (target: TenantMember): boolean => {
    if (isOwner) return true;
    if (isAdmin) {
      return target.role !== 'TENANT_OWNER' && target.role !== 'TENANT_ADMIN';
    }
    return false;
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;

    const effectiveStudentClassNum = lockedClassNumber || createClassNumber;
    if (createRole === 'STUDENT' && (!effectiveStudentClassNum || !createDivision)) {
      error('Please select both Class (1–10) and Division (A–Z) for the student login');
      return;
    }

    setIsCreating(true);
    try {
      const payload: Record<string, unknown> = {
        email: createEmail,
        firstName: createFirstName,
        lastName: createLastName,
        password: createPassword,
        role: createRole,
        mustChangePassword: true,
      };

      if (createRole === 'STUDENT') {
        payload.classNumber = Number(effectiveStudentClassNum);
        payload.division = createDivision;
        payload.sendEnrollmentEmail = sendEnrollmentEmail;
        if (lockedGradeId) {
          payload.gradeId = lockedGradeId;
        }
      } else if (createRole === 'TEACHER' || createRole === 'TENANT_ADMIN') {
        const effGrade = lockedGradeId || createGradeId || undefined;
        if (effGrade) payload.gradeId = effGrade;
      }

      const newMember = await api.post<TenantMember>(
        `/tenants/${activeTenant.id}/members`,
        payload
      );

      setMembers((prev) => [...prev, newMember]);
      success(
        createRole === 'STUDENT'
          ? `Student ${createFirstName} ${createLastName} created in Class ${effectiveStudentClassNum} - Division ${createDivision}!`
          : `User ${createFirstName} ${createLastName} created successfully!`
      );
      setCreateModalOpen(false);
      setCreateEmail('');
      setCreateFirstName('');
      setCreateLastName('');
      setCreatePassword('Student1234!');
      setCreateRole('STUDENT');
      setCreateGradeId('');
      setCreateClassNumber('1');
      setCreateDivision('A');
      setSendEnrollmentEmail(false);
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setIsCreating(false);
    }
  };

  const openEditModal = (member: TenantMember) => {
    setEditingMember(member);
    setEditFirstName(member.user.firstName);
    setEditLastName(member.user.lastName);
    setEditEmail(member.user.email);
    setEditPassword('');
    setEditGradeId(member.gradeId || '');
    const inferredNum = member.classNumber
      ? String(member.classNumber)
      : inferClassNumberFromGradeName(member.grade?.name) || '1';
    setEditClassNumber(inferredNum);
    setEditDivision(member.division || 'A');
    setEditRole(
      member.role === 'TENANT_OWNER' ? 'TENANT_ADMIN' : (member.role as CreatableRole)
    );
    setEditIsActive(member.isActive);
    setEditModalOpen(true);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant || !editingMember) return;

    setIsUpdating(true);
    try {
      const updatePayload: Record<string, unknown> = {
        firstName: editFirstName,
        lastName: editLastName,
        email: editEmail,
        isActive: editIsActive,
      };

      if (editPassword && editPassword.trim().length > 0) {
        updatePayload.password = editPassword.trim();
      }

      if (editingMember.role !== 'TENANT_OWNER') {
        updatePayload.role = editRole;
      }

      if (editRole === 'STUDENT' && editingMember.role !== 'TENANT_OWNER') {
        const effClassNum = lockedClassNumber || editClassNumber;
        updatePayload.classNumber = Number(effClassNum);
        updatePayload.division = editDivision;
        if (lockedGradeId) {
          updatePayload.gradeId = lockedGradeId;
        }
      } else {
        updatePayload.gradeId = editGradeId ? editGradeId : null;
      }

      const res = await api.patch<{ member: TenantMember }>(
        `/tenants/${activeTenant.id}/members/${editingMember.id}`,
        updatePayload
      );

      setMembers((prev) =>
        prev.map((m) =>
          m.id === editingMember.id
            ? {
                ...m,
                role: (editingMember.role === 'TENANT_OWNER'
                  ? 'TENANT_OWNER'
                  : editRole) as TenantRole,
                isActive: editIsActive,
                gradeId: res.member.gradeId,
                classNumber: res.member.classNumber,
                division: res.member.division,
                grade: res.member.grade,
                user: {
                  ...m.user,
                  firstName: editFirstName,
                  lastName: editLastName,
                  email: editEmail,
                },
              }
            : m
        )
      );

      success('Member details updated successfully!');
      setEditModalOpen(false);
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to update member');
    } finally {
      setIsUpdating(false);
    }
  };

  const openDeleteModal = (member: TenantMember) => {
    setMemberToDelete(member);
    setDeleteModalOpen(true);
  };

  const handleDeleteUser = async () => {
    if (!activeTenant || !memberToDelete) return;

    setIsDeleting(true);
    try {
      await api.delete(`/tenants/${activeTenant.id}/members/${memberToDelete.id}`);
      setMembers((prev) => prev.filter((m) => m.id !== memberToDelete.id));
      success('User removed from organization successfully!');
      setDeleteModalOpen(false);
      setMemberToDelete(null);
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to remove member');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;

    setIsInviting(true);
    try {
      const res = await api.post<{ message: string }>(`/tenants/${activeTenant.id}/invitations`, {
        email: inviteEmail,
        role: inviteRole,
      });

      success(res.message);
      setInviteModalOpen(false);
      setInviteEmail('');
      setInviteRole('STUDENT');
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to send invitation');
    } finally {
      setIsInviting(false);
    }
  };

  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      m.user.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      `${m.user.firstName} ${m.user.lastName}`.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesRole = roleFilter === 'ALL' || m.role === roleFilter;

    const effectiveMemberClass = m.classNumber
      ? String(m.classNumber)
      : inferClassNumberFromGradeName(m.grade?.name);
    const matchesClass = classFilter === 'ALL' || effectiveMemberClass === classFilter;

    const matchesDivision =
      divisionFilter === 'ALL' || (m.division || '').toUpperCase() === divisionFilter;

    return matchesSearch && matchesRole && matchesClass && matchesDivision;
  });

  const roleCounts = members.reduce<Record<string, number>>((acc, m) => {
    acc[m.role] = (acc[m.role] || 0) + 1;
    return acc;
  }, {});

  const hasActiveFilters = Boolean(
    searchTerm.trim() || roleFilter !== 'ALL' || classFilter !== 'ALL' || divisionFilter !== 'ALL'
  );

  const resetFilters = () => {
    setSearchTerm('');
    setRoleFilter('ALL');
    setClassFilter('ALL');
    setDivisionFilter('ALL');
  };

  const quickRoleTabs: Array<{ value: string; label: string; count: number }> = [
    { value: 'ALL', label: 'All Users', count: members.length },
    { value: 'STUDENT', label: 'Students', count: roleCounts.STUDENT ?? 0 },
    { value: 'TEACHER', label: 'Teachers', count: roleCounts.TEACHER ?? 0 },
    { value: 'PARENT_GUARDIAN', label: 'Parents', count: roleCounts.PARENT_GUARDIAN ?? 0 },
    { value: 'TENANT_ADMIN', label: 'Admins', count: roleCounts.TENANT_ADMIN ?? 0 },
    { value: 'TENANT_OWNER', label: 'Owners', count: roleCounts.TENANT_OWNER ?? 0 },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumbs
        items={[{ label: isTeacher ? 'Assigned Class Students' : 'Users & Roles Management' }]}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Users className="h-6 w-6 text-brandGreen-600" />
            {isTeacher ? 'Assigned Class Students' : 'Users & Student Segregation'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isTeacher
              ? 'Read-only roster strictly scoped to students enrolled in classes and subjects assigned to you.'
              : isOwner
              ? 'Manage Administrators, Teachers, Parents / Guardians, and Students segregated by Class (1–10) & Division (A–Z).'
              : 'Create and manage Teachers, Parents / Guardians, and Students segregated by Class (1–10) & Division (A–Z).'}
          </p>
        </div>
        {canCreateUsers && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setInviteModalOpen(true)}>
              <Mail className="h-4 w-4 mr-1.5" /> Invite Link
            </Button>
            <Button variant="green" size="sm" onClick={() => setCreateModalOpen(true)}>
              <UserPlus className="h-4 w-4 mr-1.5" /> Add User / Student
            </Button>
          </div>
        )}
      </div>

      {/* Quick Role Summary Tabs for School Admins */}
      {!isTeacher && !isLoading && (
        <div className="flex flex-wrap items-center gap-2">
          {quickRoleTabs.map((tab) => {
            const active = roleFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setRoleFilter(tab.value)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <Card>
        <div className="flex flex-col gap-3 mb-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={isTeacher ? 'sm:col-span-2' : 'lg:col-span-2'}>
              <SearchInput
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onClear={() => setSearchTerm('')}
                placeholder="Search by name or email..."
              />
            </div>
            <Select
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Classes (1–10)' },
                ...CLASS_NUMBERS.map((num) => ({
                  value: num,
                  label: `Class ${num}`,
                })),
              ]}
            />
            <Select
              aria-label="Filter by division"
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Divisions (A–Z)' },
                ...DIVISIONS_A_TO_Z.map((div) => ({
                  value: div,
                  label: `Division ${div}`,
                })),
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Showing <strong className="text-slate-800">{filteredMembers.length}</strong> of{' '}
              <strong className="text-slate-800">{members.length}</strong>{' '}
              {isTeacher ? 'assigned students' : 'organization members'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 font-medium text-brand-600 hover:text-brand-700"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear all filters
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            <CardSkeleton />
          </div>
        ) : filteredMembers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title={isTeacher ? 'No assigned students match filter' : 'No users found'}
            description={
              searchTerm || classFilter !== 'ALL' || divisionFilter !== 'ALL'
                ? 'No users match the selected search, Class (1–10), or Division (A–Z) filter.'
                : isTeacher
                ? 'Students enrolled in your assigned classes will appear here automatically.'
                : 'Create teachers, students, and parents to get started.'
            }
            actionLabel={canCreateUsers ? 'Add User / Student' : undefined}
            onAction={canCreateUsers ? () => setCreateModalOpen(true) : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400 bg-slate-50/50">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Class & Division</th>
                  <th className="px-4 py-3">Joined Date</th>
                  <th className="px-4 py-3">Status</th>
                  {isOwnerOrAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((m) => {
                  const displayClassNum =
                    m.classNumber || inferClassNumberFromGradeName(m.grade?.name);
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-full bg-gradient-to-tr from-brand-100 to-brandGreen-100 text-slate-800 border border-brandGreen-200/60 flex items-center justify-center font-bold text-xs flex-shrink-0">
                            {m.user.firstName ? m.user.firstName[0].toUpperCase() : 'U'}
                            {m.user.lastName ? m.user.lastName[0].toUpperCase() : ''}
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900">
                              {m.user.firstName} {m.user.lastName}
                              {m.user.id === currentUser?.id && (
                                <span className="ml-2 text-xs font-normal text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full border border-brand-200">
                                  You
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500">{m.user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge
                          variant={
                            m.role === 'TENANT_OWNER'
                              ? 'purple'
                              : m.role === 'TENANT_ADMIN'
                              ? 'blue'
                              : m.role === 'TEACHER'
                              ? 'yellow'
                              : m.role === 'PARENT_GUARDIAN'
                              ? 'green'
                              : 'gray'
                          }
                        >
                          {m.role === 'PARENT_GUARDIAN'
                            ? 'PARENT / GUARDIAN'
                            : m.role.replace('TENANT_', '')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        {m.role === 'STUDENT' && (displayClassNum || m.division || m.grade) ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {displayClassNum ? (
                              <span className="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 border border-sky-200">
                                Class {displayClassNum}
                              </span>
                            ) : m.grade ? (
                              <span className="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 border border-sky-200">
                                {m.grade.name}
                              </span>
                            ) : null}
                            {m.division && (
                              <span className="inline-flex items-center rounded-md bg-brandTeal-50/90 px-2 py-0.5 text-xs font-semibold text-brandTeal-700 border border-brandTeal-200/80">
                                Division {m.division}
                              </span>
                            )}
                          </div>
                        ) : m.grade ? (
                          <span className="text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
                            {m.grade.name}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500">
                        {new Date(m.joinedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3.5">
                        {m.isActive ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-brandGreen-600 font-medium">
                            <CheckCircle className="h-3.5 w-3.5" /> Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 font-medium">
                            <XCircle className="h-3.5 w-3.5" /> Inactive
                          </span>
                        )}
                      </td>
                      {isOwnerOrAdmin && (
                        <td className="px-4 py-3.5 text-right">
                          {canModifyMember(m) ? (
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 text-xs"
                                onClick={() => openEditModal(m)}
                              >
                                <Edit2 className="h-3.5 w-3.5 mr-1" /> Edit
                              </Button>
                              {m.role !== 'TENANT_OWNER' && m.user.id !== currentUser?.id && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 px-2.5 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200"
                                  onClick={() => openDeleteModal(m)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Owner-managed</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* CREATE USER MODAL */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={createRole === 'STUDENT' ? 'Create Student Login (Class 1–10 & Division A–Z)' : 'Add New User to Organization'}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCreateModalOpen(false)}
              disabled={isCreating}
            >
              Cancel
            </Button>
            <Button size="sm" variant="green" onClick={handleCreateUser} isLoading={isCreating}>
              <UserPlus className="h-3.5 w-3.5 mr-1.5" />{' '}
              {createRole === 'STUDENT' ? 'Create Student Login' : 'Create User'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <Select
            label="Organization Role"
            value={createRole}
            onChange={(e) => {
              const nextRole = e.target.value as CreatableRole;
              setCreateRole(nextRole);
              if (nextRole !== 'STUDENT') {
                setSendEnrollmentEmail(false);
              }
            }}
            options={creatableRoleOptions}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="First Name"
              type="text"
              value={createFirstName}
              onChange={(e) => setCreateFirstName(e.target.value)}
              placeholder="e.g. Aarav"
              required
            />
            <Input
              label="Last Name"
              type="text"
              value={createLastName}
              onChange={(e) => setCreateLastName(e.target.value)}
              placeholder="e.g. Patel"
              required
            />
          </div>

          <Input
            label="Login Email Address"
            type="email"
            value={createEmail}
            onChange={(e) => setCreateEmail(e.target.value)}
            placeholder="student@school.edu"
            required
          />

          <Input
            label="Initial Password"
            type="password"
            value={createPassword}
            onChange={(e) => setCreatePassword(e.target.value)}
            placeholder="Min 4 chars (e.g. Student1234!)"
            helperText="User will be prompted to update password upon first login."
            required
          />

          {/* REQUIRED CLASS (1–10) & DIVISION (A–Z) SEGREGATION FOR STUDENT LOGINS */}
          {createRole === 'STUDENT' && (
            <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Student Class & Division Segregation
                </span>
                <Badge variant="blue" size="sm">
                  Class {lockedClassNumber || createClassNumber} • Division {createDivision}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Class (1–10)"
                  value={lockedClassNumber || createClassNumber}
                  disabled={Boolean(lockedClassNumber)}
                  onChange={(e) => setCreateClassNumber(e.target.value)}
                  options={CLASS_NUMBERS.map((num) => ({
                    value: num,
                    label: `Class ${num}`,
                  }))}
                  required
                />
                <Select
                  label="Division (A–Z)"
                  value={createDivision}
                  onChange={(e) => setCreateDivision(e.target.value)}
                  options={DIVISIONS_A_TO_Z.map((div) => ({
                    value: div,
                    label: `Division ${div}`,
                  }))}
                  required
                />
              </div>
              <p className="text-[11px] text-slate-600">
                Automatically assigns the student to <strong>Class {lockedClassNumber || createClassNumber} — Division {createDivision}</strong> so classes, teachers, and courses stay segregated by class and division.
              </p>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={sendEnrollmentEmail}
                  onChange={(e) => setSendEnrollmentEmail(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
                <span>Also send class-joining email with login details</span>
              </label>
            </div>
          )}

          {(createRole === 'TEACHER' || createRole === 'TENANT_ADMIN') && grades.length > 0 && (
            <Select
              label={
                createRole === 'TENANT_ADMIN'
                  ? 'Grade Scope (Leave blank for School-wide Administrator)'
                  : 'Optional Homeroom Grade'
              }
              value={lockedGradeId || createGradeId}
              disabled={Boolean(lockedGradeId)}
              onChange={(e) => setCreateGradeId(e.target.value)}
              options={[
                ...(lockedGradeId
                  ? []
                  : [
                      {
                        value: '',
                        label:
                          createRole === 'TENANT_ADMIN'
                            ? 'All Grades (School-wide Administrator)'
                            : 'No Specific Homeroom Grade (Assigned per Class/Subject)',
                      },
                    ]),
                ...grades.map((g) => ({
                  value: g.id,
                  label: `${g.name}${g.code ? ` (${g.code})` : ''}`,
                })),
              ]}
            />
          )}
        </form>
      </Modal>

      {/* EDIT USER MODAL */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Edit User Details"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditModalOpen(false)}
              disabled={isUpdating}
            >
              Cancel
            </Button>
            <Button size="sm" variant="green" onClick={handleUpdateUser} isLoading={isUpdating}>
              <UserCheck className="h-3.5 w-3.5 mr-1.5" /> Save Changes
            </Button>
          </>
        }
      >
        <form onSubmit={handleUpdateUser} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="First Name"
              type="text"
              value={editFirstName}
              onChange={(e) => setEditFirstName(e.target.value)}
              required
            />
            <Input
              label="Last Name"
              type="text"
              value={editLastName}
              onChange={(e) => setEditLastName(e.target.value)}
              required
            />
          </div>

          <Input
            label="Email Address"
            type="email"
            value={editEmail}
            onChange={(e) => setEditEmail(e.target.value)}
            required
          />

          <Input
            label="Set New Password (Optional)"
            type="password"
            value={editPassword}
            onChange={(e) => setEditPassword(e.target.value)}
            placeholder="Leave empty to keep existing password"
          />

          {editingMember?.role !== 'TENANT_OWNER' && (
            <Select
              label="Organization Role"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as CreatableRole)}
              options={[
                { value: 'STUDENT', label: 'Student' },
                { value: 'TEACHER', label: 'Teacher' },
                { value: 'PARENT_GUARDIAN', label: 'Parent / Guardian' },
                ...(isOwner ? [{ value: 'TENANT_ADMIN', label: 'Administrator' }] : []),
              ]}
            />
          )}

          {editRole === 'STUDENT' && editingMember?.role !== 'TENANT_OWNER' && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <Select
                label="Class (1–10)"
                value={lockedClassNumber || editClassNumber}
                disabled={Boolean(lockedClassNumber)}
                onChange={(e) => setEditClassNumber(e.target.value)}
                options={CLASS_NUMBERS.map((num) => ({
                  value: num,
                  label: `Class ${num}`,
                }))}
                required
              />
              <Select
                label="Division (A–Z)"
                value={editDivision}
                onChange={(e) => setEditDivision(e.target.value)}
                options={DIVISIONS_A_TO_Z.map((div) => ({
                  value: div,
                  label: `Division ${div}`,
                }))}
                required
              />
            </div>
          )}

          {(editRole === 'TEACHER' || editRole === 'TENANT_ADMIN') && grades.length > 0 && (
            <Select
              label={
                editRole === 'TENANT_ADMIN'
                  ? 'Grade Scope (Leave blank for School-wide Administrator)'
                  : 'Assigned Grade Level'
              }
              value={lockedGradeId || editGradeId}
              disabled={Boolean(lockedGradeId)}
              onChange={(e) => setEditGradeId(e.target.value)}
              options={[
                ...(lockedGradeId
                  ? []
                  : [
                      {
                        value: '',
                        label:
                          editRole === 'TENANT_ADMIN'
                            ? 'All Grades (School-wide Administrator)'
                            : 'General / No Specific Grade',
                      },
                    ]),
                ...grades.map((g) => ({
                  value: g.id,
                  label: `${g.name}${g.code ? ` (${g.code})` : ''}`,
                })),
              ]}
            />
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Account Status</label>
            <div className="flex items-center gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="radio"
                  name="userStatus"
                  checked={editIsActive}
                  onChange={() => setEditIsActive(true)}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <span className="text-slate-800 font-medium">Active</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="radio"
                  name="userStatus"
                  checked={!editIsActive}
                  onChange={() => setEditIsActive(false)}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <span className="text-slate-800 font-medium">Inactive</span>
              </label>
            </div>
          </div>
        </form>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Confirm User Removal"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteModalOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={handleDeleteUser}
              isLoading={isDeleting}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Remove User
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-3 p-3 bg-red-50 text-red-800 rounded-lg border border-red-200">
          <AlertTriangle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div className="text-xs">
            <p className="font-semibold text-sm">Are you sure you want to remove this user?</p>
            <p className="mt-1">
              <strong>
                {memberToDelete?.user.firstName} {memberToDelete?.user.lastName}
              </strong>{' '}
              ({memberToDelete?.user.email}) will lose access to this organization.
            </p>
          </div>
        </div>
      </Modal>

      {/* INVITE MEMBER MODAL */}
      <Modal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title="Invite Member via Email"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setInviteModalOpen(false)}
              disabled={isInviting}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={handleSendInvite} isLoading={isInviting}>
              <Mail className="h-3.5 w-3.5 mr-1.5" /> Send Invitation
            </Button>
          </>
        }
      >
        <form onSubmit={handleSendInvite} className="space-y-4">
          <Input
            label="Email Address"
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teacher@school.edu"
            helperText="An expiring, single-use invitation link will be dispatched."
            required
          />
          <Select
            label="Organization Role"
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as CreatableRole)}
            options={creatableRoleOptions}
          />
        </form>
      </Modal>
    </div>
  );
};
