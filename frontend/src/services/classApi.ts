import {
  ClassStudentRecord,
  GradeLevel,
  PlatformUserItem,
  SchoolClassDetail,
  SchoolClassSummary,
  SubjectItem,
} from '../types';
import { api } from './api';

export const listPlatformUsers = (search?: string): Promise<{ users: PlatformUserItem[] }> => {
  const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return api.get<{ users: PlatformUserItem[] }>(`/platform/users${qs}`);
};

export const bootstrapGrades = (
  tenantId: string
): Promise<{ grades: GradeLevel[]; count: number }> => {
  return api.post(`/tenants/${tenantId}/grades/bootstrap`, {});
};

export const listSubjects = (
  tenantId: string,
  params?: { gradeId?: string; assignedOnly?: boolean }
): Promise<SubjectItem[]> => {
  const qs = new URLSearchParams();
  if (params?.gradeId) qs.set('gradeId', params.gradeId);
  if (params?.assignedOnly) qs.set('assignedOnly', 'true');
  const query = qs.toString();
  return api.get<SubjectItem[]>(`/tenants/${tenantId}/subjects${query ? `?${query}` : ''}`);
};

export const createSubject = (
  tenantId: string,
  payload: { name: string; code: string; description?: string; gradeId?: string | null }
): Promise<SubjectItem> => {
  return api.post<SubjectItem>(`/tenants/${tenantId}/subjects`, payload);
};

export const bootstrapSubjects = (
  tenantId: string
): Promise<{ subjects: SubjectItem[]; count: number }> => {
  return api.post(`/tenants/${tenantId}/subjects/bootstrap`, {});
};

export const deleteSubject = (
  tenantId: string,
  subjectId: string
): Promise<{ message: string }> => {
  return api.delete(`/tenants/${tenantId}/subjects/${subjectId}`);
};

export const listClasses = (
  tenantId: string,
  params?: { gradeId?: string }
): Promise<SchoolClassSummary[]> => {
  const qs = params?.gradeId ? `?gradeId=${encodeURIComponent(params.gradeId)}` : '';
  return api.get<SchoolClassSummary[]>(`/tenants/${tenantId}/classes${qs}`);
};

export const createClass = (
  tenantId: string,
  payload: {
    name: string;
    section?: string;
    gradeId: string;
    academicYear?: string;
    description?: string;
    classCode?: string;
    createSubjectCourses?: boolean;
    subjectAssignments?: Array<{ subjectId: string; teacherUserIds: string[] }>;
  }
): Promise<SchoolClassSummary> => {
  return api.post<SchoolClassSummary>(`/tenants/${tenantId}/classes`, payload);
};

export const getClassDetail = (
  tenantId: string,
  classId: string
): Promise<SchoolClassDetail> => {
  return api.get<SchoolClassDetail>(`/tenants/${tenantId}/classes/${classId}`);
};

export const deleteClass = (tenantId: string, classId: string): Promise<{ message: string }> => {
  return api.delete(`/tenants/${tenantId}/classes/${classId}`);
};

export const replaceSubjectTeachers = (
  tenantId: string,
  classId: string,
  subjectId: string,
  payload: { teacherUserIds: string[]; createCourseIfMissing?: boolean }
): Promise<{
  classId: string;
  subjectId: string;
  teachers: Array<{ id: string; firstName: string; lastName: string; email: string }>;
}> => {
  return api.put(`/tenants/${tenantId}/classes/${classId}/subjects/${subjectId}/teachers`, payload);
};

export const listClassStudents = (
  tenantId: string,
  classId: string
): Promise<{
  classId: string;
  className: string;
  section?: string | null;
  grade: { id: string; name: string };
  students: ClassStudentRecord[];
}> => {
  return api.get(`/tenants/${tenantId}/classes/${classId}/students`);
};

export const enrollStudentInClass = (
  tenantId: string,
  classId: string,
  payload: {
    studentUserId?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    password?: string;
    sendInviteEmail?: boolean;
    syncGrade?: boolean;
  }
): Promise<{
  enrollment: { id: string; enrollmentMethod: string };
  student: { id: string; email: string; firstName: string; lastName: string };
  emailDelivery?: { sent: boolean; provider: string; loggedLocally: boolean; deliveredLive: boolean } | null;
}> => {
  return api.post(`/tenants/${tenantId}/classes/${classId}/enrollments`, payload);
};

export const enrollStudentByEmail = (
  tenantId: string,
  classId: string,
  payload: {
    studentUserId?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    password?: string;
    syncGrade?: boolean;
  }
): Promise<{
  enrollment: { id: string; enrollmentMethod: string };
  student: { id: string; email: string; firstName: string; lastName: string };
  emailDelivery?: { sent: boolean; provider: string; loggedLocally: boolean; deliveredLive: boolean } | null;
}> => {
  return api.post(`/tenants/${tenantId}/classes/${classId}/enroll-email`, payload);
};

export const removeStudentFromClass = (
  tenantId: string,
  classId: string,
  studentUserId: string
): Promise<{ message: string }> => {
  return api.delete(`/tenants/${tenantId}/classes/${classId}/enrollments/${studentUserId}`);
};

export const bulkEnrollStudentsInClass = (
  tenantId: string,
  classId: string,
  payload: {
    studentUserIds?: string[];
    selectAllFiltered?: boolean;
    classNumber?: number;
    division?: string;
    search?: string;
    syncGrade?: boolean;
  }
): Promise<{
  classId: string;
  enrolledCount: number;
  newlyEnrolledCount: number;
  alreadyEnrolledCount: number;
  studentUserIds: string[];
}> => {
  return api.post(`/tenants/${tenantId}/classes/${classId}/enrollments/bulk`, payload);
};
