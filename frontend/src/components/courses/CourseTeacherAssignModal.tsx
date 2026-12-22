import { CheckCircle2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { replaceCourseTeachers } from '../../services/learningApi';
import { CourseTeacherSummary, TenantMember } from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface CourseTeacherAssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  course: {
    id: string;
    title: string;
    teachers?: CourseTeacherSummary[];
  } | null;
  availableTeachers?: TenantMember[];
  onUpdated?: () => void | Promise<void>;
}

export const CourseTeacherAssignModal: React.FC<CourseTeacherAssignModalProps> = ({
  isOpen,
  onClose,
  tenantId,
  course,
  availableTeachers,
  onUpdated,
}) => {
  const { success, error: showError } = useToast();
  const [teachers, setTeachers] = useState<TenantMember[]>(availableTeachers ?? []);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadingTeachers, setLoadingTeachers] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !course) return;
    setSelectedIds((course.teachers ?? []).map((t) => t.id));
    if (availableTeachers && availableTeachers.length > 0) {
      setTeachers(availableTeachers);
      return;
    }
    setLoadingTeachers(true);
    api
      .get<TenantMember[]>(`/tenants/${tenantId}/members?role=TEACHER`)
      .then((rows) => setTeachers(rows.filter((m) => m.isActive)))
      .catch((err) => showError(err instanceof Error ? err.message : 'Failed to load teachers'))
      .finally(() => setLoadingTeachers(false));
  }, [isOpen, course, availableTeachers, tenantId, showError]);

  const toggleTeacher = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    if (!course) return;
    setIsSaving(true);
    try {
      await replaceCourseTeachers(course.id, {
        teacherUserIds: selectedIds,
        syncClassSubject: true,
      });
      success('Course teachers updated');
      onClose();
      if (onUpdated) await onUpdated();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update course teachers');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen && Boolean(course)}
      onClose={onClose}
      title={course ? `Assign Teachers — ${course.title}` : 'Assign Teachers'}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="green" isLoading={isSaving} onClick={handleSave}>
            <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Save Teachers ({selectedIds.length})
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-slate-600">
          Only teachers assigned to this course (or its classroom subject) will see and manage it in
          their Courses view.
        </p>
        {loadingTeachers ? (
          <p className="text-xs text-slate-500">Loading teachers...</p>
        ) : teachers.length === 0 ? (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
            No active TEACHER accounts found. Add teachers in Members first.
          </p>
        ) : (
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
            {teachers.map((t) => {
              const checked = selectedIds.includes(t.user.id);
              return (
                <label
                  key={t.user.id}
                  className="flex items-center justify-between px-3 py-2.5 text-sm hover:bg-slate-50 cursor-pointer"
                >
                  <div>
                    <div className="font-medium text-slate-900">
                      {t.user.firstName} {t.user.lastName}
                    </div>
                    <div className="text-xs text-slate-500">{t.user.email}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTeacher(t.user.id)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600"
                  />
                </label>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
