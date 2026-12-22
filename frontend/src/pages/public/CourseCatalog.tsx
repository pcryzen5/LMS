import { BookOpen, Plus, UserPlus, Users } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CourseStudentAssignModal } from '../../components/courses/CourseStudentAssignModal';
import { CourseTeacherAssignModal } from '../../components/courses/CourseTeacherAssignModal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { listClasses, listSubjects } from '../../services/classApi';
import { CourseSummary, createCourse, listCourses } from '../../services/learningApi';
import { SchoolClassSummary, SubjectItem, TenantMember } from '../../types';

export const CourseCatalog: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const role = activeTenant?.role;
  const isOwnerOrAdmin = role === 'TENANT_OWNER' || role === 'TENANT_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isStudent = role === 'STUDENT';

  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [classes, setClasses] = useState<SchoolClassSummary[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TenantMember[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Course Modal (TENANT_ADMIN / TENANT_OWNER)
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<'PUBLISHED' | 'DRAFT'>('PUBLISHED');
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [autoEnrollClassStudents, setAutoEnrollClassStudents] = useState(false);
  const [creating, setCreating] = useState(false);

  // Assignment Modals
  const [teacherAssignCourse, setTeacherAssignCourse] = useState<CourseSummary | null>(null);
  const [studentAssignCourse, setStudentAssignCourse] = useState<CourseSummary | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [coursesData, classesData, subjectsData, teachersData] = await Promise.all([
        listCourses(activeTenant.id),
        isOwnerOrAdmin ? listClasses(activeTenant.id).catch(() => []) : Promise.resolve([]),
        isOwnerOrAdmin ? listSubjects(activeTenant.id).catch(() => []) : Promise.resolve([]),
        isOwnerOrAdmin
          ? api.get<TenantMember[]>(`/tenants/${activeTenant.id}/members?role=TEACHER`).catch(() => [])
          : Promise.resolve([]),
      ]);
      setCourses(coursesData);
      setClasses(classesData);
      setSubjects(subjectsData);
      setTeachers(teachersData.filter((m) => m.isActive));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load courses');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, isOwnerOrAdmin]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const cls = classes.find((c) => c.id === selectedClassId);
      const subj = subjects.find((s) => s.id === selectedSubjectId);
      const baseSlug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 44);
      const uniqueSlug = `${baseSlug || 'course'}-${Date.now().toString(36).slice(-5)}`;

      const created = await createCourse({
        title: title.trim(),
        slug: uniqueSlug,
        summary: summary.trim() || undefined,
        category: subj?.name || 'Subject',
        targetGrade: cls?.grade.name || 'School Course',
        gradeId: cls?.gradeId ?? null,
        classId: selectedClassId || null,
        subjectId: selectedSubjectId || null,
        status: selectedStatus,
        teacherUserIds: selectedTeacherIds,
        enrollClassStudents: autoEnrollClassStudents,
      });
      success(`Course "${created.title}" created!`);
      setCreateOpen(false);
      setTitle('');
      setSummary('');
      setSelectedTeacherIds([]);
      await loadCatalog();
      setStudentAssignCourse({
        id: created.id,
        title: created.title,
        description: created.description || created.summary || '',
        status: created.status,
        gradeId: created.gradeId ?? cls?.gradeId ?? null,
        classId: created.classId ?? (selectedClassId || null),
      });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create course');
    } finally {
      setCreating(false);
    }
  };

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<BookOpen className="h-8 w-8" />}
        title="No Active Organization"
        description="Select an active organization from the sidebar switcher before viewing courses."
      />
    );
  }

  const visibleCourses = courses.filter((c) => {
    if (classFilter && c.classId !== classFilter) return false;
    if (subjectFilter && c.subjectId !== subjectFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isStudent
              ? 'My Courses'
              : isTeacher
              ? 'My Assigned Courses'
              : 'School Courses & Subjects'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isStudent
              ? 'Courses and classroom subjects you are enrolled in for your Class & Division.'
              : isTeacher
              ? 'Courses and classroom subjects assigned to you.'
              : 'Manage courses inside classrooms, assign teachers, and enroll students by Class (1–10) & Division (A–Z).'}
          </p>
        </div>

        {isOwnerOrAdmin && (
          <Button
            size="sm"
            variant="green"
            onClick={() => {
              setSelectedClassId(classes[0]?.id || '');
              setSelectedSubjectId(subjects[0]?.id || '');
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4 mr-1.5" /> Create Course
          </Button>
        )}
      </div>

      {isOwnerOrAdmin && (classes.length > 0 || subjects.length > 0) && (
        <div className="flex flex-wrap gap-3">
          {classes.length > 0 && (
            <div className="w-64">
              <Select
                label="Filter by Classroom"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Classrooms' },
                  ...classes.map((cls) => ({
                    value: cls.id,
                    label: `${cls.name} (${cls.grade.name})`,
                  })),
                ]}
              />
            </div>
          )}
          {subjects.length > 0 && (
            <div className="w-56">
              <Select
                label="Filter by Subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Subjects' },
                  ...subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                ]}
              />
            </div>
          )}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}

      {!loading && errorMsg && <ErrorState message={errorMsg} onRetry={loadCatalog} />}

      {!loading && !errorMsg && visibleCourses.length === 0 && (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title={
            isStudent
              ? 'No Enrolled Courses Yet'
              : isTeacher
              ? 'No Courses Assigned Yet'
              : 'No Courses Found'
          }
          description={
            isStudent
              ? 'Only courses you have been assigned to or enrolled in appear here. Contact your school administrator if a subject is missing.'
              : isTeacher
              ? 'Only courses assigned to you by your school administrator appear here.'
              : 'Create a course inside a classroom and assign teachers and students.'
          }
          actionLabel={isOwnerOrAdmin ? 'Create Course' : undefined}
          onAction={isOwnerOrAdmin ? () => setCreateOpen(true) : undefined}
        />
      )}

      {!loading && !errorMsg && visibleCourses.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleCourses.map((c) => (
            <Card key={c.id} variant="interactive" className="flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {c.grade && <Badge variant="blue">{c.grade.name}</Badge>}
                  {c.schoolClass && (
                    <Badge variant="gray">
                      {c.schoolClass.name}
                    </Badge>
                  )}
                  {c.subject && (
                    <Badge variant="teal">
                      {c.subject.name} ({c.subject.code})
                    </Badge>
                  )}
                  {!c.subject && c.category && <Badge variant="gray">{c.category}</Badge>}
                  {!isStudent && (
                    <Badge variant={c.status === 'PUBLISHED' ? 'green' : 'yellow'}>
                      {c.status}
                    </Badge>
                  )}
                </div>

                <h2 className="text-lg font-semibold text-slate-900">{c.title}</h2>
                <p className="text-sm text-slate-600 line-clamp-3">
                  {c.description || c.summary}
                </p>

                {c.teachers && c.teachers.length > 0 && (
                  <p className="text-xs text-slate-500">
                    <strong>Teachers:</strong>{' '}
                    {c.teachers.map((t) => `${t.firstName} ${t.lastName}`).join(', ')}
                  </p>
                )}

                {isStudent && c.progress && (
                  <div className="pt-1">
                    <ProgressBar percent={c.progress.percentWatched} />
                    <p className="text-xs text-slate-500 mt-1">
                      {c.progress.completedLessons}/{c.progress.totalLessons} lessons (
                      {c.progress.percentWatched}%)
                    </p>
                  </div>
                )}

                {!isStudent && c.enrolledCount !== undefined && (
                  <p className="text-xs text-slate-500">
                    <strong>{c.enrolledCount}</strong> enrolled student
                    {c.enrolledCount === 1 ? '' : 's'}
                  </p>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                {isOwnerOrAdmin ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTeacherAssignCourse(c)}
                    >
                      <Users className="h-3.5 w-3.5 mr-1" /> Teachers
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setStudentAssignCourse(c)}
                    >
                      <UserPlus className="h-3.5 w-3.5 mr-1" /> Students
                    </Button>
                  </div>
                ) : (
                  <Badge variant={c.progress?.completed ? 'green' : 'blue'}>
                    {isTeacher
                      ? 'Assigned'
                      : c.progress?.completed
                      ? 'Completed'
                      : 'Enrolled'}
                  </Badge>
                )}

                <Link to={`/courses/${c.id}`}>
                  <Button size="sm" variant="outline">
                    Open Course
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Course Modal for Admin/Owner */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Course / Subject Stream"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="green"
              onClick={handleCreateCourse}
              isLoading={creating}
              disabled={!title.trim()}
            >
              Create Course &amp; Assign Students
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateCourse} className="space-y-4">
          {classes.length > 0 && (
            <Select
              label="Classroom (Optional)"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              options={[
                { value: '', label: 'School-wide / No specific classroom' },
                ...classes.map((cls) => ({
                  value: cls.id,
                  label: `${cls.name} (${cls.grade.name})`,
                })),
              ]}
            />
          )}
          {subjects.length > 0 && (
            <Select
              label="Subject (Optional)"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              options={[
                { value: '', label: 'Select Subject...' },
                ...subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
              ]}
            />
          )}
          <Input
            label="Course Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Class 5 Division A — Mathematics"
            required
          />
          <Input
            label="Summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Course objectives and syllabus overview"
          />
          <Select
            label="Status"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as 'PUBLISHED' | 'DRAFT')}
            options={[
              { value: 'PUBLISHED', label: 'Published' },
              { value: 'DRAFT', label: 'Draft' },
            ]}
          />
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Assign Teachers
            </label>
            {teachers.length === 0 ? (
              <p className="text-xs text-slate-500">No active teachers found.</p>
            ) : (
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {teachers.map((t) => (
                  <label
                    key={t.user.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <span>
                      {t.user.firstName} {t.user.lastName} ({t.user.email})
                    </span>
                    <input
                      type="checkbox"
                      checked={selectedTeacherIds.includes(t.user.id)}
                      onChange={() =>
                        setSelectedTeacherIds((prev) =>
                          prev.includes(t.user.id)
                            ? prev.filter((id) => id !== t.user.id)
                            : [...prev, t.user.id]
                        )
                      }
                      className="h-4 w-4 rounded border-slate-300 text-brand-600"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
          {selectedClassId && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoEnrollClassStudents}
                onChange={(e) => setAutoEnrollClassStudents(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>Auto-enroll existing classroom students</span>
            </label>
          )}
        </form>
      </Modal>

      <CourseTeacherAssignModal
        isOpen={Boolean(teacherAssignCourse)}
        onClose={() => setTeacherAssignCourse(null)}
        tenantId={activeTenant.id}
        course={teacherAssignCourse}
        availableTeachers={teachers}
        onUpdated={loadCatalog}
      />

      <CourseStudentAssignModal
        isOpen={Boolean(studentAssignCourse)}
        onClose={() => setStudentAssignCourse(null)}
        tenantId={activeTenant.id}
        course={studentAssignCourse}
        onUpdated={loadCatalog}
      />
    </div>
  );
};
