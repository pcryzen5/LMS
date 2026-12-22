import { CheckSquare, Square, Trash2, UserPlus, Users } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  bulkEnrollCourseStudents,
  listCourseStudents,
  listFilteredStudents,
  removeStudentFromCourse,
} from '../../services/learningApi';
import { CourseStudentRecord, TenantMember } from '../../types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SearchInput } from '../ui/SearchInput';
import { Select } from '../ui/Select';

const CLASS_NUMBERS = Array.from({ length: 10 }, (_, idx) => String(idx + 1));
const DIVISIONS_A_TO_Z = Array.from({ length: 26 }, (_, idx) => String.fromCharCode(65 + idx));

interface CourseStudentAssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  course: {
    id: string;
    title: string;
    gradeId?: string | null;
    classId?: string | null;
  } | null;
  onUpdated?: () => void | Promise<void>;
}

export const CourseStudentAssignModal: React.FC<CourseStudentAssignModalProps> = ({
  isOpen,
  onClose,
  tenantId,
  course,
  onUpdated,
}) => {
  const { success, error: showError } = useToast();

  const [classFilter, setClassFilter] = useState<string>('');
  const [divisionFilter, setDivisionFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filteredStudents, setFilteredStudents] = useState<TenantMember[]>([]);
  const [enrolledStudents, setEnrolledStudents] = useState<CourseStudentRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadingEnrolled, setLoadingEnrolled] = useState(false);
  const [isEnrolling, setIsEnrolling] = useState(false);

  const loadCandidates = useCallback(async () => {
    if (!isOpen || !tenantId || !course) return;
    setLoadingCandidates(true);
    try {
      const students = await listFilteredStudents(tenantId, {
        classNumber: classFilter || undefined,
        division: divisionFilter || undefined,
        search: searchTerm || undefined,
      });
      setFilteredStudents(students.filter((s) => s.isActive));
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to load students');
    } finally {
      setLoadingCandidates(false);
    }
  }, [isOpen, tenantId, course, classFilter, divisionFilter, searchTerm, showError]);

  const loadEnrolled = useCallback(async () => {
    if (!isOpen || !course) return;
    setLoadingEnrolled(true);
    try {
      const res = await listCourseStudents(course.id);
      setEnrolledStudents(res.students);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to load enrolled students');
    } finally {
      setLoadingEnrolled(false);
    }
  }, [isOpen, course, showError]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds([]);
    void loadEnrolled();
  }, [isOpen, course?.id, loadEnrolled]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const enrolledIdSet = useMemo(
    () => new Set(enrolledStudents.map((s) => s.studentUserId)),
    [enrolledStudents]
  );

  const filteredIds = useMemo(
    () => filteredStudents.map((s) => s.user.id),
    [filteredStudents]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedSet.has(id));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const toggleStudent = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleBulkEnroll = async () => {
    if (!course || selectedIds.length === 0) return;
    setIsEnrolling(true);
    try {
      const res = await bulkEnrollCourseStudents(course.id, {
        studentUserIds: selectedIds,
      });
      success(
        `Enrolled ${res.newlyEnrolledCount} student${res.newlyEnrolledCount === 1 ? '' : 's'}${
          res.alreadyEnrolledCount > 0 ? ` (${res.alreadyEnrolledCount} already enrolled)` : ''
        }`
      );
      setSelectedIds([]);
      await loadEnrolled();
      if (onUpdated) await onUpdated();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to assign selected students');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleRemoveStudent = async (studentUserId: string) => {
    if (!course) return;
    try {
      await removeStudentFromCourse(course.id, studentUserId);
      success('Student removed from course');
      await loadEnrolled();
      if (onUpdated) await onUpdated();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to remove student');
    }
  };

  return (
    <Modal
      isOpen={isOpen && Boolean(course)}
      onClose={onClose}
      maxWidth="2xl"
      title={course ? `Assign Students — ${course.title}` : 'Assign Students'}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            size="sm"
            variant="green"
            disabled={selectedIds.length === 0}
            isLoading={isEnrolling}
            onClick={handleBulkEnroll}
          >
            <UserPlus className="h-3.5 w-3.5 mr-1.5" />
            Enroll Selected ({selectedIds.length})
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1.2fr] gap-3">
            <Select
              label="Filter by Class (1–10)"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              options={[
                { value: '', label: 'All Classes (1–10)' },
                ...CLASS_NUMBERS.map((num) => ({ value: num, label: `Class ${num}` })),
              ]}
            />
            <Select
              label="Filter by Division (A–Z)"
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              options={[
                { value: '', label: 'All Divisions (A–Z)' },
                ...DIVISIONS_A_TO_Z.map((div) => ({ value: div, label: `Division ${div}` })),
              ]}
            />
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5 whitespace-nowrap">
                Search Student
              </label>
              <SearchInput
                placeholder="Name or email..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onClear={() => setSearchTerm('')}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-600">
              Showing <strong>{filteredStudents.length}</strong> matching student
              {filteredStudents.length === 1 ? '' : 's'}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={filteredStudents.length === 0}
              onClick={handleToggleSelectAll}
            >
              {allFilteredSelected ? (
                <>
                  <Square className="h-3.5 w-3.5 mr-1.5" /> Deselect All ({filteredStudents.length})
                </>
              ) : (
                <>
                  <CheckSquare className="h-3.5 w-3.5 mr-1.5" /> Select All ({filteredStudents.length})
                </>
              )}
            </Button>
          </div>

          {loadingCandidates ? (
            <p className="text-xs text-slate-500 py-2">Loading students...</p>
          ) : filteredStudents.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              No active students match the selected Class / Division filter.
            </p>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {filteredStudents.map((st) => {
                const checked = selectedSet.has(st.user.id);
                const alreadyEnrolled = enrolledIdSet.has(st.user.id);
                return (
                  <label
                    key={st.user.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(st.user.id)}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {st.user.firstName} {st.user.lastName}
                        </div>
                        <div className="text-slate-500 truncate">{st.user.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {st.classNumber ? (
                        <Badge variant="blue" size="sm">
                          Class {st.classNumber}
                          {st.division ? `-${st.division}` : ''}
                        </Badge>
                      ) : st.grade ? (
                        <Badge variant="gray" size="sm">{st.grade.name}</Badge>
                      ) : null}
                      {alreadyEnrolled && (
                        <Badge variant="green" size="sm">Enrolled</Badge>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Enrolled Students ({enrolledStudents.length})
          </h4>
          {loadingEnrolled ? (
            <p className="text-xs text-slate-500">Loading enrolled students...</p>
          ) : enrolledStudents.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              No students assigned to this course yet.
            </p>
          ) : (
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {enrolledStudents.map((st) => (
                <div
                  key={st.enrollmentId}
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {st.firstName} {st.lastName}
                    </div>
                    <div className="text-slate-500">{st.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {st.classNumber ? (
                      <Badge variant="blue" size="sm">
                        Class {st.classNumber}
                        {st.division ? ` • Division ${st.division}` : ''}
                      </Badge>
                    ) : st.grade ? (
                      <Badge variant="gray" size="sm">{st.grade.name}</Badge>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleRemoveStudent(st.studentUserId)}
                      className="text-red-500 hover:text-red-700 p-1"
                      title="Remove student from course"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
