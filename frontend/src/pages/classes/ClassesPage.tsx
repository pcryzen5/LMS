import {
  BookOpen,
  CheckCircle2,
  CheckSquare,
  GraduationCap,
  Layers,
  Mail,
  Plus,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CourseStudentAssignModal } from '../../components/courses/CourseStudentAssignModal';
import { CourseTeacherAssignModal } from '../../components/courses/CourseTeacherAssignModal';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { SearchInput } from '../../components/ui/SearchInput';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  bootstrapGrades,
  bootstrapSubjects,
  bulkEnrollStudentsInClass,
  createClass,
  createSubject,
  deleteClass,
  deleteSubject,
  enrollStudentByEmail,
  enrollStudentInClass,
  listClasses,
  listClassStudents,
  listSubjects,
  removeStudentFromClass,
  replaceSubjectTeachers,
} from '../../services/classApi';
import { createCourse } from '../../services/learningApi';
import {
  ClassroomCourseItem,
  ClassStudentRecord,
  GradeLevel,
  SchoolClassSummary,
  SubjectItem,
  TenantMember,
} from '../../types';

type ActiveTab = 'CLASSES' | 'GRADES' | 'SUBJECTS';
type EnrollMode = 'MANUAL' | 'BULK' | 'EMAIL';

const CLASS_NUMBERS = Array.from({ length: 10 }, (_, idx) => String(idx + 1));
const DIVISIONS_A_TO_Z = Array.from({ length: 26 }, (_, idx) => String.fromCharCode(65 + idx));

export const ClassesPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const role = activeTenant?.role;
  const isOwnerOrAdmin = role === 'TENANT_OWNER' || role === 'TENANT_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isStudent = role === 'STUDENT';

  const [tab, setTab] = useState<ActiveTab>('CLASSES');
  const [classes, setClasses] = useState<SchoolClassSummary[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TenantMember[]>([]);
  const [allStudents, setAllStudents] = useState<TenantMember[]>([]);
  const [gradeFilter, setGradeFilter] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isBootstrappingGrades, setIsBootstrappingGrades] = useState(false);
  const [isBootstrappingSubjects, setIsBootstrappingSubjects] = useState(false);

  // Create Class Modal
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [className, setClassName] = useState('');
  const [classSection, setClassSection] = useState('A');
  const [classGradeId, setClassGradeId] = useState('');
  const [classAcademicYear, setClassAcademicYear] = useState('2026-2027');
  const [classDescription, setClassDescription] = useState('');
  const [isCreatingClass, setIsCreatingClass] = useState(false);

  // Create Grade Modal
  const [createGradeOpen, setCreateGradeOpen] = useState(false);
  const [gradeName, setGradeName] = useState('');
  const [gradeCode, setGradeCode] = useState('');
  const [gradeOrderIndex, setGradeOrderIndex] = useState('1');
  const [isCreatingGrade, setIsCreatingGrade] = useState(false);

  // Create Subject Modal
  const [createSubjectOpen, setCreateSubjectOpen] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [subjectCode, setSubjectCode] = useState('');
  const [subjectDescription, setSubjectDescription] = useState('');
  const [isCreatingSubject, setIsCreatingSubject] = useState(false);

  // Subject-Teacher Assignment Modal
  const [assignClass, setAssignClass] = useState<SchoolClassSummary | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [createCourseIfMissing, setCreateCourseIfMissing] = useState(true);
  const [isSavingTeachers, setIsSavingTeachers] = useState(false);

  // Class Roster & Enrollment Modal
  const [rosterClass, setRosterClass] = useState<SchoolClassSummary | null>(null);
  const [rosterStudents, setRosterStudents] = useState<ClassStudentRecord[]>([]);
  const [isRosterLoading, setIsRosterLoading] = useState(false);
  const [enrollMode, setEnrollMode] = useState<EnrollMode>('MANUAL');
  const [selectedStudentUserId, setSelectedStudentUserId] = useState('');
  const [manualSendEmail, setManualSendEmail] = useState(false);
  const [bulkClassFilter, setBulkClassFilter] = useState('');
  const [bulkDivisionFilter, setBulkDivisionFilter] = useState('');
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkSelectedStudentIds, setBulkSelectedStudentIds] = useState<string[]>([]);
  const [emailFirstName, setEmailFirstName] = useState('');
  const [emailLastName, setEmailLastName] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [emailTempPassword, setEmailTempPassword] = useState('Student1234!');
  const [isEnrolling, setIsEnrolling] = useState(false);

  // Create Classroom Course Modal
  const [courseModalClass, setCourseModalClass] = useState<SchoolClassSummary | null>(null);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubjectId, setCourseSubjectId] = useState('');
  const [courseSummary, setCourseSummary] = useState('');
  const [courseStatus, setCourseStatus] = useState<'PUBLISHED' | 'DRAFT'>('PUBLISHED');
  const [courseTeacherIds, setCourseTeacherIds] = useState<string[]>([]);
  const [courseAutoEnrollClass, setCourseAutoEnrollClass] = useState(false);
  const [isCreatingCourse, setIsCreatingCourse] = useState(false);

  // Course-level Teacher & Student Assignment Modals
  const [courseTeachersTarget, setCourseTeachersTarget] = useState<ClassroomCourseItem | null>(null);
  const [courseStudentsTarget, setCourseStudentsTarget] = useState<{
    id: string;
    title: string;
    gradeId?: string | null;
    classId?: string | null;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [classesData, gradesData, subjectsData, membersData] = await Promise.all([
        listClasses(activeTenant.id),
        api.get<GradeLevel[]>(`/tenants/${activeTenant.id}/grades`).catch(() => []),
        listSubjects(activeTenant.id).catch(() => []),
        isOwnerOrAdmin
          ? api.get<TenantMember[]>(`/tenants/${activeTenant.id}/members`).catch(() => [])
          : Promise.resolve([]),
      ]);
      setClasses(classesData);
      setGrades(gradesData);
      setSubjects(subjectsData);
      if (isOwnerOrAdmin) {
        setTeachers(membersData.filter((m) => m.role === 'TEACHER' && m.isActive));
        setAllStudents(membersData.filter((m) => m.role === 'STUDENT' && m.isActive));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load classrooms');
    } finally {
      setIsLoading(false);
    }
  }, [activeTenant, isOwnerOrAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleBootstrapGrades = async () => {
    if (!activeTenant) return;
    setIsBootstrappingGrades(true);
    try {
      const res = await bootstrapGrades(activeTenant.id);
      success(`Configured ${res.count} school grades (Grades 1–10)`);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to setup Grades 1–10');
    } finally {
      setIsBootstrappingGrades(false);
    }
  };

  const handleBootstrapSubjects = async () => {
    if (!activeTenant) return;
    setIsBootstrappingSubjects(true);
    try {
      const res = await bootstrapSubjects(activeTenant.id);
      success(`Configured ${res.count} core school subjects`);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to setup 5 core subjects');
    } finally {
      setIsBootstrappingSubjects(false);
    }
  };

  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;
    setIsCreatingGrade(true);
    try {
      await api.post(`/tenants/${activeTenant.id}/grades`, {
        name: gradeName.trim(),
        code: gradeCode.trim() || undefined,
        orderIndex: Number(gradeOrderIndex) || 0,
      });
      success(`Grade "${gradeName}" created`);
      setCreateGradeOpen(false);
      setGradeName('');
      setGradeCode('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create grade');
    } finally {
      setIsCreatingGrade(false);
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;
    setIsCreatingSubject(true);
    try {
      await createSubject(activeTenant.id, {
        name: subjectName.trim(),
        code: subjectCode.trim().toUpperCase(),
        description: subjectDescription.trim() || undefined,
      });
      success(`Subject "${subjectName}" created`);
      setCreateSubjectOpen(false);
      setSubjectName('');
      setSubjectCode('');
      setSubjectDescription('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create subject');
    } finally {
      setIsCreatingSubject(false);
    }
  };

  const handleDeleteSubject = async (subjectId: string) => {
    if (!activeTenant) return;
    try {
      await deleteSubject(activeTenant.id, subjectId);
      success('Subject removed');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete subject');
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant || !classGradeId) {
      showError('Please select a grade level for the classroom');
      return;
    }
    setIsCreatingClass(true);
    try {
      await createClass(activeTenant.id, {
        name: className.trim(),
        section: classSection.trim() || undefined,
        gradeId: classGradeId,
        academicYear: classAcademicYear.trim() || undefined,
        description: classDescription.trim() || undefined,
      });
      success(`Classroom "${className}" created!`);
      setCreateClassOpen(false);
      setClassName('');
      setClassDescription('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create class');
    } finally {
      setIsCreatingClass(false);
    }
  };

  const handleDeleteClass = async (cls: SchoolClassSummary) => {
    if (!activeTenant) return;
    try {
      await deleteClass(activeTenant.id, cls.id);
      success(`Classroom "${cls.name}" deleted`);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete classroom');
    }
  };

  const openAssignModal = (cls: SchoolClassSummary) => {
    setAssignClass(cls);
    const defaultSubj = subjects[0]?.id || '';
    setSelectedSubjectId(defaultSubj);
    const existingGroup = cls.subjectAssignments.find((g) => g.subject.id === defaultSubj);
    setSelectedTeacherIds(existingGroup ? existingGroup.teachers.map((t) => t.id) : []);
    setCreateCourseIfMissing(true);
  };

  const handleSelectSubjectForAssignment = (subjId: string) => {
    setSelectedSubjectId(subjId);
    if (!assignClass) return;
    const existingGroup = assignClass.subjectAssignments.find((g) => g.subject.id === subjId);
    setSelectedTeacherIds(existingGroup ? existingGroup.teachers.map((t) => t.id) : []);
  };

  const toggleTeacherSelection = (teacherId: string) => {
    setSelectedTeacherIds((prev) =>
      prev.includes(teacherId) ? prev.filter((id) => id !== teacherId) : [...prev, teacherId]
    );
  };

  const handleSaveSubjectTeachers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant || !assignClass || !selectedSubjectId) return;
    setIsSavingTeachers(true);
    try {
      await replaceSubjectTeachers(activeTenant.id, assignClass.id, selectedSubjectId, {
        teacherUserIds: selectedTeacherIds,
        createCourseIfMissing,
      });
      success('Subject teachers updated for classroom');
      setAssignClass(null);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to assign subject teachers');
    } finally {
      setIsSavingTeachers(false);
    }
  };

  const openRosterModal = async (cls: SchoolClassSummary) => {
    if (!activeTenant) return;
    setRosterClass(cls);
    setIsRosterLoading(true);
    setSelectedStudentUserId('');
    setBulkSelectedStudentIds([]);
    setBulkClassFilter('');
    setBulkDivisionFilter(cls.section ? cls.section.toUpperCase() : '');
    setBulkSearch('');
    setEmailFirstName('');
    setEmailLastName('');
    setEmailAddress('');
    try {
      const res = await listClassStudents(activeTenant.id, cls.id);
      setRosterStudents(res.students);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to load class roster');
      setRosterStudents([]);
    } finally {
      setIsRosterLoading(false);
    }
  };

  const bulkFilteredStudents = useMemo(() => {
    return allStudents.filter((st) => {
      if (bulkClassFilter && String(st.classNumber ?? '') !== bulkClassFilter) return false;
      if (bulkDivisionFilter && (st.division || '').toUpperCase() !== bulkDivisionFilter) return false;
      if (bulkSearch.trim()) {
        const q = bulkSearch.trim().toLowerCase();
        const text = `${st.user.firstName} ${st.user.lastName} ${st.user.email}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [allStudents, bulkClassFilter, bulkDivisionFilter, bulkSearch]);

  const bulkFilteredIds = useMemo(
    () => bulkFilteredStudents.map((s) => s.user.id),
    [bulkFilteredStudents]
  );

  const allBulkFilteredSelected =
    bulkFilteredIds.length > 0 && bulkFilteredIds.every((id) => bulkSelectedStudentIds.includes(id));

  const toggleBulkSelectAll = () => {
    if (allBulkFilteredSelected) {
      const filteredSet = new Set(bulkFilteredIds);
      setBulkSelectedStudentIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setBulkSelectedStudentIds((prev) => Array.from(new Set([...prev, ...bulkFilteredIds])));
    }
  };

  const handleBulkClassEnroll = async () => {
    if (!activeTenant || !rosterClass || bulkSelectedStudentIds.length === 0) return;
    setIsEnrolling(true);
    try {
      const res = await bulkEnrollStudentsInClass(activeTenant.id, rosterClass.id, {
        studentUserIds: bulkSelectedStudentIds,
        syncGrade: true,
      });
      success(
        `Added ${res.newlyEnrolledCount} student${res.newlyEnrolledCount === 1 ? '' : 's'} to ${rosterClass.name}`
      );
      setBulkSelectedStudentIds([]);
      const refreshed = await listClassStudents(activeTenant.id, rosterClass.id);
      setRosterStudents(refreshed.students);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to bulk-enroll students');
    } finally {
      setIsEnrolling(false);
    }
  };

  const openCreateCourseModal = (cls: SchoolClassSummary) => {
    setCourseModalClass(cls);
    const defaultSubject = subjects[0]?.id || '';
    setCourseSubjectId(defaultSubject);
    const subjObj = subjects.find((s) => s.id === defaultSubject);
    setCourseTitle(subjObj ? `${cls.name} — ${subjObj.name}` : `${cls.name} Course`);
    setCourseSummary('');
    setCourseStatus('PUBLISHED');
    setCourseTeacherIds([]);
    setCourseAutoEnrollClass(false);
  };

  const handleCreateClassroomCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseModalClass || !courseTitle.trim()) return;
    setIsCreatingCourse(true);
    try {
      const baseSlug = `${courseModalClass.classCode}-${courseTitle}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 44);
      const uniqueSlug = `${baseSlug || 'course'}-${Date.now().toString(36).slice(-5)}`;
      const subjObj = subjects.find((s) => s.id === courseSubjectId);
      const created = await createCourse({
        title: courseTitle.trim(),
        slug: uniqueSlug,
        summary: courseSummary.trim() || `${courseTitle.trim()} curriculum stream`,
        category: subjObj?.name || 'Subject',
        targetGrade: courseModalClass.grade.name,
        gradeId: courseModalClass.gradeId,
        classId: courseModalClass.id,
        subjectId: courseSubjectId || null,
        status: courseStatus,
        teacherUserIds: courseTeacherIds,
        enrollClassStudents: courseAutoEnrollClass,
      });
      success(`Course "${created.title}" created in ${courseModalClass.name}!`);
      setCourseModalClass(null);
      await loadData();
      setCourseStudentsTarget({
        id: created.id,
        title: created.title,
        gradeId: courseModalClass.gradeId,
        classId: courseModalClass.id,
      });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create course in classroom');
    } finally {
      setIsCreatingCourse(false);
    }
  };

  const handleManualEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant || !rosterClass || !selectedStudentUserId) {
      showError('Select a student to add to this classroom');
      return;
    }
    setIsEnrolling(true);
    try {
      const res = await enrollStudentInClass(activeTenant.id, rosterClass.id, {
        studentUserId: selectedStudentUserId,
        sendInviteEmail: manualSendEmail,
        syncGrade: true,
      });
      success(
        res.emailDelivery?.sent
          ? `Student enrolled and class-joining email sent (${res.emailDelivery.provider})`
          : 'Student manually added to classroom'
      );
      setSelectedStudentUserId('');
      const refreshed = await listClassStudents(activeTenant.id, rosterClass.id);
      setRosterStudents(refreshed.students);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to enroll student');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleEmailEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant || !rosterClass || !emailAddress.trim()) return;
    setIsEnrolling(true);
    try {
      const res = await enrollStudentByEmail(activeTenant.id, rosterClass.id, {
        email: emailAddress.trim(),
        firstName: emailFirstName.trim() || undefined,
        lastName: emailLastName.trim() || undefined,
        password: emailTempPassword || undefined,
        syncGrade: true,
      });
      success(
        `Class-joining email dispatched to ${res.student.email} (${
          res.emailDelivery?.provider || 'email adapter'
        })`
      );
      setEmailFirstName('');
      setEmailLastName('');
      setEmailAddress('');
      const refreshed = await listClassStudents(activeTenant.id, rosterClass.id);
      setRosterStudents(refreshed.students);
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to enroll student by email');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleRemoveFromRoster = async (studentUserId: string) => {
    if (!activeTenant || !rosterClass) return;
    try {
      await removeStudentFromClass(activeTenant.id, rosterClass.id, studentUserId);
      success('Student removed from classroom');
      setRosterStudents((prev) => prev.filter((s) => s.studentUserId !== studentUserId));
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to remove student');
    }
  };

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<Layers className="h-8 w-8" />}
        title="No Active Organization"
        description="Select a school workspace from the sidebar switcher to view classrooms."
      />
    );
  }

  if (role === 'PARENT_GUARDIAN') {
    return (
      <ErrorState
        title="Guardian Portal Access Only"
        message="Parent / Guardian accounts view linked student summaries through the Guardian Portal."
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (loadError) {
    return <ErrorState message={loadError} onRetry={loadData} />;
  }

  const visibleClasses = classes.filter((c) => {
    const matchesGrade = !gradeFilter || c.gradeId === gradeFilter;
    const matchesDivision =
      !divisionFilter || (c.section || '').toUpperCase() === divisionFilter;
    return matchesGrade && matchesDivision;
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumbs items={[{ label: 'Classes, Grades & Subjects' }]} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <GraduationCap className="h-6 w-6 text-brand-600" />
            {isTeacher
              ? 'My Assigned Classrooms & Subjects'
              : isStudent
              ? 'My Classrooms'
              : 'School Classrooms, Grades & Subjects'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isTeacher
              ? 'Strictly scoped to classrooms and subjects assigned to you by your school administrator.'
              : isStudent
              ? 'Classrooms and subject streams in which you are actively enrolled.'
              : 'Configure Grades (1–10), Subjects, Google Classroom-style sections, multi-teacher subject assignments, and student enrollments.'}
          </p>
        </div>

        {isOwnerOrAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {grades.length < 10 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleBootstrapGrades}
                isLoading={isBootstrappingGrades}
              >
                <Sparkles className="h-4 w-4 mr-1.5" /> Setup Grades 1–10
              </Button>
            )}
            {subjects.length < 5 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleBootstrapSubjects}
                isLoading={isBootstrappingSubjects}
              >
                <Sparkles className="h-4 w-4 mr-1.5" /> Setup 5 Core Subjects
              </Button>
            )}
            <Button
              size="sm"
              variant="green"
              onClick={() => {
                setClassGradeId(grades[0]?.id || '');
                setCreateClassOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" /> Create Classroom
            </Button>
          </div>
        )}
      </div>

      {isOwnerOrAdmin && (
        <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setTab('CLASSES')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'CLASSES'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Classrooms ({classes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('GRADES')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'GRADES'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Grades ({grades.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('SUBJECTS')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'SUBJECTS'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Subjects ({subjects.length})
          </button>
        </div>
      )}

      {/* TAB 1: CLASSROOMS */}
      {tab === 'CLASSES' && (
        <div className="space-y-4">
          {grades.length > 0 && (
            <div className="flex flex-wrap gap-3">
              <div className="w-56">
                <Select
                  label="Filter by Class / Grade"
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Classes (1–10)' },
                    ...grades.map((g) => ({ value: g.id, label: g.name })),
                  ]}
                />
              </div>
              <div className="w-56">
                <Select
                  label="Filter by Division (A–Z)"
                  value={divisionFilter}
                  onChange={(e) => setDivisionFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Divisions (A–Z)' },
                    ...DIVISIONS_A_TO_Z.map((div) => ({
                      value: div,
                      label: `Division ${div}`,
                    })),
                  ]}
                />
              </div>
            </div>
          )}

          {visibleClasses.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="h-7 w-7" />}
              title={
                isTeacher
                  ? 'No classes assigned to you yet'
                  : isStudent
                  ? 'Not enrolled in any classroom yet'
                  : 'No classrooms created yet'
              }
              description={
                isOwnerOrAdmin
                  ? 'Setup Grades 1–10 and 5 Core Subjects, then create your first classroom section.'
                  : 'Contact your school administrator for classroom assignment.'
              }
              actionLabel={isOwnerOrAdmin ? 'Create Classroom' : undefined}
              onAction={
                isOwnerOrAdmin
                  ? () => {
                      setClassGradeId(grades[0]?.id || '');
                      setCreateClassOpen(true);
                    }
                  : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {visibleClasses.map((cls) => (
                <Card key={cls.id} variant="interactive" className="flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <Badge variant="blue">{cls.grade.name}</Badge>
                          {cls.section && <Badge variant="gray">Section {cls.section}</Badge>}
                          <span className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                            Code: {cls.classCode}
                          </span>
                        </div>
                        <h2 className="text-lg font-bold text-slate-900">{cls.name}</h2>
                        {cls.description && (
                          <p className="text-xs text-slate-500 mt-0.5">{cls.description}</p>
                        )}
                      </div>
                      <div className="text-right text-xs text-slate-500 shrink-0">
                        <div className="font-semibold text-slate-800">
                          {cls.studentCount} students
                        </div>
                        <div>{cls.courseCount} courses</div>
                      </div>
                    </div>

                    {isTeacher && cls.mySubjects && cls.mySubjects.length > 0 && (
                      <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 px-3 py-2">
                        <div className="text-[11px] font-semibold uppercase text-emerald-800">
                          My Assigned Subjects
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {cls.mySubjects.map((s) => (
                            <Badge key={s.id} variant="green" size="sm">
                              {s.name} ({s.code})
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="border-t border-slate-100 pt-2.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">
                        Subject — Teacher Assignments
                      </p>
                      {cls.subjectAssignments.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          No subject teachers assigned yet.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {cls.subjectAssignments.map((group) => (
                            <div
                              key={group.subject.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                            >
                              <span className="font-semibold text-slate-800">
                                {group.subject.name}
                              </span>
                              <span className="text-slate-600">
                                {group.teachers
                                  .map((t) => `${t.firstName} ${t.lastName}`)
                                  .join(', ')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-slate-100 pt-2.5">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Courses / Subjects ({cls.courses?.length ?? cls.courseCount})
                        </p>
                        {isOwnerOrAdmin && (
                          <button
                            type="button"
                            onClick={() => openCreateCourseModal(cls)}
                            className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add Course
                          </button>
                        )}
                      </div>
                      {!cls.courses || cls.courses.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          No courses in this classroom yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {cls.courses.map((course) => (
                            <div
                              key={course.id}
                              className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <Link
                                  to={`/courses/${course.id}`}
                                  className="font-semibold text-slate-900 hover:text-brand-600"
                                >
                                  {course.title}
                                </Link>
                                <div className="flex items-center gap-1.5">
                                  {course.subject && (
                                    <Badge variant="teal" size="sm">
                                      {course.subject.code}
                                    </Badge>
                                  )}
                                  <Badge
                                    variant={course.status === 'PUBLISHED' ? 'green' : 'yellow'}
                                    size="sm"
                                  >
                                    {course.status}
                                  </Badge>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span>
                                  Teachers:{' '}
                                  {course.teachers && course.teachers.length > 0
                                    ? course.teachers
                                        .map((t) => `${t.firstName} ${t.lastName}`)
                                        .join(', ')
                                    : 'Unassigned'}
                                  {' · '}
                                  {course.enrolledCount ?? 0} students
                                </span>
                                {isOwnerOrAdmin && (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setCourseTeachersTarget(course)}
                                      className="font-semibold text-slate-700 hover:text-brand-600"
                                    >
                                      Teachers
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCourseStudentsTarget({
                                          id: course.id,
                                          title: course.title,
                                          gradeId: cls.gradeId,
                                          classId: cls.id,
                                        })
                                      }
                                      className="font-semibold text-brand-600 hover:text-brand-700"
                                    >
                                      Assign Students
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {isOwnerOrAdmin && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAssignModal(cls)}
                          >
                            <Layers className="h-3.5 w-3.5 mr-1" /> Subject Teachers
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openRosterModal(cls)}
                          >
                            <UserPlus className="h-3.5 w-3.5 mr-1" /> Students ({cls.studentCount})
                          </Button>
                        </>
                      )}
                      {isTeacher && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openRosterModal(cls)}
                        >
                          <Users className="h-3.5 w-3.5 mr-1" /> Class Roster ({cls.studentCount})
                        </Button>
                      )}
                      {(isStudent || isTeacher) && (
                        <Link to="/catalog">
                          <Button size="sm" variant="outline">
                            <BookOpen className="h-3.5 w-3.5 mr-1" /> Classroom Courses
                          </Button>
                        </Link>
                      )}
                    </div>
                    {isOwnerOrAdmin && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50"
                        onClick={() => handleDeleteClass(cls)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: GRADES (1–10) */}
      {isOwnerOrAdmin && tab === 'GRADES' && (
        <Card
          title="School Grades (1–10)"
          subtitle="Grade levels organize classrooms, courses, and grade-scoped coordinators"
        >
          <div className="mb-4 flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleBootstrapGrades}
              isLoading={isBootstrappingGrades}
            >
              <Sparkles className="h-4 w-4 mr-1.5" /> Bootstrap Grades 1–10
            </Button>
            <Button size="sm" onClick={() => setCreateGradeOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Grade
            </Button>
          </div>
          {grades.length === 0 ? (
            <EmptyState
              title="No grades configured"
              description="Click Bootstrap Grades 1–10 to populate standard school grades immediately."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {grades.map((g) => (
                <div
                  key={g.id}
                  className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{g.name}</span>
                      {g.code && <Badge variant="blue" size="sm">{g.code}</Badge>}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {g._count?.schoolClasses ?? 0} classes · {g._count?.memberships ?? 0} members
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: SUBJECTS */}
      {isOwnerOrAdmin && tab === 'SUBJECTS' && (
        <Card
          title="School Subjects"
          subtitle="Assign one or multiple teachers per subject inside each classroom"
        >
          <div className="mb-4 flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleBootstrapSubjects}
              isLoading={isBootstrappingSubjects}
            >
              <Sparkles className="h-4 w-4 mr-1.5" /> Bootstrap 5 Core Subjects
            </Button>
            <Button size="sm" onClick={() => setCreateSubjectOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Subject
            </Button>
          </div>
          {subjects.length === 0 ? (
            <EmptyState
              title="No subjects configured"
              description="Click Bootstrap 5 Core Subjects (Math, Science, English, Social Studies, Computer & IT) to get started."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {subjects.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl glass-surface p-4 flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-ink-primary">{s.name}</span>
                      <Badge variant="teal" size="sm">{s.code}</Badge>
                    </div>
                    {s.description && (
                      <p className="text-xs text-slate-500 mt-1">{s.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSubject(s.id)}
                    className="text-slate-400 hover:text-red-600 p-1"
                    title="Delete Subject"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* CREATE CLASS MODAL */}
      <Modal
        isOpen={createClassOpen}
        onClose={() => setCreateClassOpen(false)}
        title="Create Google Classroom-Style Section"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateClassOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="green" onClick={handleCreateClass} isLoading={isCreatingClass}>
              Create Classroom
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateClass} className="space-y-4">
          {grades.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Please setup at least one Grade first (use the &ldquo;Setup Grades 1–10&rdquo; button).
            </p>
          ) : (
            <Select
              label="Grade Level"
              value={classGradeId}
              onChange={(e) => setClassGradeId(e.target.value)}
              options={[
                { value: '', label: 'Select Grade...' },
                ...grades.map((g) => ({ value: g.id, label: g.name })),
              ]}
              required
            />
          )}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Input
                label="Classroom Name"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="e.g. Class 5 - Division A"
                required
              />
            </div>
            <Select
              label="Division (A–Z)"
              value={classSection}
              onChange={(e) => setClassSection(e.target.value)}
              options={DIVISIONS_A_TO_Z.map((div) => ({
                value: div,
                label: `Division ${div}`,
              }))}
            />
          </div>
          <Input
            label="Academic Year"
            value={classAcademicYear}
            onChange={(e) => setClassAcademicYear(e.target.value)}
            placeholder="2026-2027"
          />
          <Input
            label="Description (Optional)"
            value={classDescription}
            onChange={(e) => setClassDescription(e.target.value)}
            placeholder="Homeroom & core 5-subject classroom"
          />
        </form>
      </Modal>

      {/* CREATE GRADE MODAL */}
      <Modal
        isOpen={createGradeOpen}
        onClose={() => setCreateGradeOpen(false)}
        title="Create Grade Level"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateGradeOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreateGrade} isLoading={isCreatingGrade}>
              Save Grade
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateGrade} className="space-y-4">
          <Input
            label="Grade Name"
            value={gradeName}
            onChange={(e) => setGradeName(e.target.value)}
            placeholder="e.g. Grade 5"
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Code"
              value={gradeCode}
              onChange={(e) => setGradeCode(e.target.value)}
              placeholder="G5"
            />
            <Input
              label="Sort Order"
              type="number"
              value={gradeOrderIndex}
              onChange={(e) => setGradeOrderIndex(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      {/* CREATE SUBJECT MODAL */}
      <Modal
        isOpen={createSubjectOpen}
        onClose={() => setCreateSubjectOpen(false)}
        title="Add School Subject"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateSubjectOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreateSubject} isLoading={isCreatingSubject}>
              Save Subject
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateSubject} className="space-y-4">
          <Input
            label="Subject Name"
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
            placeholder="e.g. Mathematics"
            required
          />
          <Input
            label="Subject Code"
            value={subjectCode}
            onChange={(e) => setSubjectCode(e.target.value.toUpperCase())}
            placeholder="e.g. MATH"
            required
          />
          <Input
            label="Description (Optional)"
            value={subjectDescription}
            onChange={(e) => setSubjectDescription(e.target.value)}
            placeholder="Core subject description"
          />
        </form>
      </Modal>

      {/* ASSIGN MULTIPLE TEACHERS PER SUBJECT MODAL */}
      <Modal
        isOpen={Boolean(assignClass)}
        onClose={() => setAssignClass(null)}
        title={assignClass ? `Assign Subject Teachers — ${assignClass.name}` : 'Assign Teachers'}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setAssignClass(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="green"
              onClick={handleSaveSubjectTeachers}
              isLoading={isSavingTeachers}
              disabled={!selectedSubjectId}
            >
              <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Save Subject Teachers
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveSubjectTeachers} className="space-y-4">
          {subjects.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              No subjects exist yet. Click &ldquo;Setup 5 Core Subjects&rdquo; first.
            </p>
          ) : (
            <Select
              label="Select Subject"
              value={selectedSubjectId}
              onChange={(e) => handleSelectSubjectForAssignment(e.target.value)}
              options={subjects.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.code})`,
              }))}
            />
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Select One or Multiple Teachers for this Subject
            </label>
            {teachers.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                No active `TEACHER` accounts found. Add teachers in Users & Roles first.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {teachers.map((t) => {
                  const checked = selectedTeacherIds.includes(t.user.id);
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
                        onChange={() => toggleTeacherSelection(t.user.id)}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={createCourseIfMissing}
              onChange={(e) => setCreateCourseIfMissing(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
            />
            <span>
              Automatically create a published classroom course for this subject if none exists yet
            </span>
          </label>
        </form>
      </Modal>

      {/* CLASS ROSTER & MANUAL / EMAIL ENROLLMENT MODAL */}
      <Modal
        isOpen={Boolean(rosterClass)}
        onClose={() => setRosterClass(null)}
        title={rosterClass ? `Classroom Roster — ${rosterClass.name}` : 'Classroom Roster'}
        footer={
          <Button variant="outline" size="sm" onClick={() => setRosterClass(null)}>
            Close
          </Button>
        }
      >
        <div className="space-y-5">
          {isOwnerOrAdmin && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEnrollMode('MANUAL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    enrollMode === 'MANUAL'
                      ? 'bg-brand-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  Manual Add Student
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollMode('BULK')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    enrollMode === 'BULK'
                      ? 'bg-brand-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  Bulk Add (Class & Division)
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollMode('EMAIL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    enrollMode === 'EMAIL'
                      ? 'bg-brand-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  Send Class-Joining Email
                </button>
              </div>

              {enrollMode === 'MANUAL' ? (
                <form onSubmit={handleManualEnroll} className="space-y-3">
                  <Select
                    label="Select School Student"
                    value={selectedStudentUserId}
                    onChange={(e) => setSelectedStudentUserId(e.target.value)}
                    options={[
                      { value: '', label: 'Choose a student...' },
                      ...allStudents.map((s) => ({
                        value: s.user.id,
                        label: `${s.user.firstName} ${s.user.lastName}${
                          s.classNumber
                            ? ` (Class ${s.classNumber}${s.division ? `-${s.division}` : ''})`
                            : ''
                        } (${s.user.email})`,
                      })),
                    ]}
                    required
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={manualSendEmail}
                      onChange={(e) => setManualSendEmail(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-brand-600"
                    />
                    <span>Also send class-joining email notification</span>
                  </label>
                  <Button type="submit" size="sm" variant="green" isLoading={isEnrolling}>
                    <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Add Student to Class
                  </Button>
                </form>
              ) : enrollMode === 'BULK' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Select
                      label="Class (1–10)"
                      value={bulkClassFilter}
                      onChange={(e) => setBulkClassFilter(e.target.value)}
                      options={[
                        { value: '', label: 'All Classes' },
                        ...CLASS_NUMBERS.map((n) => ({ value: n, label: `Class ${n}` })),
                      ]}
                    />
                    <Select
                      label="Division (A–Z)"
                      value={bulkDivisionFilter}
                      onChange={(e) => setBulkDivisionFilter(e.target.value)}
                      options={[
                        { value: '', label: 'All Divisions' },
                        ...DIVISIONS_A_TO_Z.map((d) => ({ value: d, label: `Division ${d}` })),
                      ]}
                    />
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Search
                      </label>
                      <SearchInput
                        placeholder="Name or email"
                        value={bulkSearch}
                        onChange={(e) => setBulkSearch(e.target.value)}
                        onClear={() => setBulkSearch('')}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-600">
                      Matching students: <strong>{bulkFilteredStudents.length}</strong>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={bulkFilteredStudents.length === 0}
                      onClick={toggleBulkSelectAll}
                    >
                      {allBulkFilteredSelected ? (
                        <>
                          <Square className="h-3.5 w-3.5 mr-1" /> Deselect All (
                          {bulkFilteredStudents.length})
                        </>
                      ) : (
                        <>
                          <CheckSquare className="h-3.5 w-3.5 mr-1" /> Select All (
                          {bulkFilteredStudents.length})
                        </>
                      )}
                    </Button>
                  </div>

                  {bulkFilteredStudents.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">
                      No students match the selected Class / Division filter.
                    </p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {bulkFilteredStudents.map((st) => (
                        <label
                          key={st.user.id}
                          className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={bulkSelectedStudentIds.includes(st.user.id)}
                              onChange={() =>
                                setBulkSelectedStudentIds((prev) =>
                                  prev.includes(st.user.id)
                                    ? prev.filter((id) => id !== st.user.id)
                                    : [...prev, st.user.id]
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300 text-brand-600"
                            />
                            <div>
                              <div className="font-semibold text-slate-900">
                                {st.user.firstName} {st.user.lastName}
                              </div>
                              <div className="text-slate-500">{st.user.email}</div>
                            </div>
                          </div>
                          {st.classNumber && (
                            <Badge variant="blue" size="sm">
                              Class {st.classNumber}
                              {st.division ? `-${st.division}` : ''}
                            </Badge>
                          )}
                        </label>
                      ))}
                    </div>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant="green"
                    disabled={bulkSelectedStudentIds.length === 0}
                    isLoading={isEnrolling}
                    onClick={handleBulkClassEnroll}
                  >
                    <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Enroll Selected (
                    {bulkSelectedStudentIds.length})
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleEmailEnroll} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Input
                      label="First Name"
                      value={emailFirstName}
                      onChange={(e) => setEmailFirstName(e.target.value)}
                      placeholder="Aarav"
                      required
                    />
                    <Input
                      label="Last Name"
                      value={emailLastName}
                      onChange={(e) => setEmailLastName(e.target.value)}
                      placeholder="Patel"
                      required
                    />
                  </div>
                  <Input
                    label="Student Email"
                    type="email"
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    placeholder="student@school.edu"
                    required
                  />
                  <Input
                    label="Temporary Login Password"
                    type="text"
                    value={emailTempPassword}
                    onChange={(e) => setEmailTempPassword(e.target.value)}
                    helperText="Sent via email adapter (logged cleanly without exposing secrets in server logs)."
                    required
                  />
                  <Button type="submit" size="sm" isLoading={isEnrolling}>
                    <Mail className="h-3.5 w-3.5 mr-1.5" /> Enroll & Send Class Email
                  </Button>
                </form>
              )}
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Enrolled Students ({rosterStudents.length})
            </h4>
            {isRosterLoading ? (
              <p className="text-xs text-slate-500">Loading class roster...</p>
            ) : rosterStudents.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                No students enrolled in this classroom yet.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {rosterStudents.map((st) => (
                  <div
                    key={st.enrollmentId}
                    className="flex items-center justify-between px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {st.firstName} {st.lastName}
                      </div>
                      <div className="text-slate-500">{st.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={st.enrollmentMethod === 'EMAIL_INVITE' ? 'blue' : 'gray'}
                        size="sm"
                      >
                        {st.enrollmentMethod === 'EMAIL_INVITE' ? 'Email Invite' : 'Manual'}
                      </Badge>
                      {isOwnerOrAdmin && (
                        <button
                          type="button"
                          onClick={() => handleRemoveFromRoster(st.studentUserId)}
                          className="text-red-500 hover:text-red-700 p-1"
                          title="Remove from class"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* CREATE COURSE IN CLASSROOM MODAL */}
      <Modal
        isOpen={Boolean(courseModalClass)}
        onClose={() => setCourseModalClass(null)}
        title={courseModalClass ? `Add Course to ${courseModalClass.name}` : 'Create Course'}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCourseModalClass(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="green"
              onClick={handleCreateClassroomCourse}
              isLoading={isCreatingCourse}
              disabled={!courseTitle.trim()}
            >
              <BookOpen className="h-3.5 w-3.5 mr-1.5" /> Create Course & Assign Students
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateClassroomCourse} className="space-y-4">
          {subjects.length > 0 && (
            <Select
              label="Subject"
              value={courseSubjectId}
              onChange={(e) => {
                const sid = e.target.value;
                setCourseSubjectId(sid);
                const subjObj = subjects.find((s) => s.id === sid);
                if (courseModalClass && subjObj) {
                  setCourseTitle(`${courseModalClass.name} — ${subjObj.name}`);
                }
              }}
              options={[
                { value: '', label: 'General / No Subject' },
                ...subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
              ]}
            />
          )}
          <Input
            label="Course Title"
            value={courseTitle}
            onChange={(e) => setCourseTitle(e.target.value)}
            placeholder="e.g. Grade 5 - Section A — Mathematics"
            required
          />
          <Input
            label="Summary (Optional)"
            value={courseSummary}
            onChange={(e) => setCourseSummary(e.target.value)}
            placeholder="Short overview of topics covered"
          />
          <Select
            label="Publication Status"
            value={courseStatus}
            onChange={(e) => setCourseStatus(e.target.value as 'PUBLISHED' | 'DRAFT')}
            options={[
              { value: 'PUBLISHED', label: 'Published (visible to assigned teachers & enrolled students)' },
              { value: 'DRAFT', label: 'Draft (admin & assigned teachers only)' },
            ]}
          />
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Assign Teachers to This Course
            </label>
            {teachers.length === 0 ? (
              <p className="text-xs text-slate-500">No active teachers found.</p>
            ) : (
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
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
                      checked={courseTeacherIds.includes(t.user.id)}
                      onChange={() =>
                        setCourseTeacherIds((prev) =>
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
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={courseAutoEnrollClass}
              onChange={(e) => setCourseAutoEnrollClass(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
            />
            <span>
              Automatically enroll all current students of this classroom (leave unchecked to
              select specific students by Class &amp; Division next)
            </span>
          </label>
        </form>
      </Modal>

      {activeTenant && (
        <>
          <CourseTeacherAssignModal
            isOpen={Boolean(courseTeachersTarget)}
            onClose={() => setCourseTeachersTarget(null)}
            tenantId={activeTenant.id}
            course={courseTeachersTarget}
            availableTeachers={teachers}
            onUpdated={loadData}
          />
          <CourseStudentAssignModal
            isOpen={Boolean(courseStudentsTarget)}
            onClose={() => setCourseStudentsTarget(null)}
            tenantId={activeTenant.id}
            course={courseStudentsTarget}
            onUpdated={loadData}
          />
        </>
      )}
    </div>
  );
};
