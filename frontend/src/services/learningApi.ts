import { CourseStudentRecord, CourseTeacherSummary, TenantMember } from '../types';
import { api } from './api';

export interface CourseSummary {
  id: string;
  tenantId?: string;
  slug?: string;
  title: string;
  summary?: string | null;
  description: string;
  category?: string | null;
  skillLevel?: string | null;
  targetGrade?: string | null;
  gradeId?: string | null;
  grade?: { id: string; name: string; code?: string | null } | null;
  classId?: string | null;
  schoolClass?: { id: string; name: string; section?: string | null; classCode: string } | null;
  subjectId?: string | null;
  subject?: { id: string; name: string; code: string } | null;
  teachers?: CourseTeacherSummary[];
  enrolledCount?: number;
  status: string;
  enrolled?: boolean;
  enrollmentStatus?: string | null;
  progress?: {
    completedLessons: number;
    totalLessons: number;
    percentWatched: number;
    completed: boolean;
  };
}

export interface LessonResourceItem {
  id: string;
  lessonId: string;
  title: string;
  fileType?: string | null;
  fileSizeBytes?: number | null;
  isPrivate: boolean;
  previewable: boolean;
  previewMode?: 'iframe' | 'image' | 'docx' | null;
  downloadUrl: string;
  previewUrl?: string | null;
  createdAt?: string;
}

export interface VideoAssetSummary {
  id: string;
  title: string;
  cloudflareUid: string;
  status: string;
  isReadyToStream: boolean;
  courseId?: string | null;
}

export interface CourseDetailResponse {
  id: string;
  tenantId: string;
  slug: string;
  title: string;
  summary?: string | null;
  description?: string | null;
  category?: string | null;
  skillLevel?: string | null;
  targetGrade?: string | null;
  estimatedHours?: number | null;
  status: string;
  gradeId?: string | null;
  grade?: { id: string; name: string; code?: string | null } | null;
  classId?: string | null;
  schoolClass?: { id: string; name: string; section?: string | null; classCode: string } | null;
  subjectId?: string | null;
  subject?: { id: string; name: string; code: string } | null;
  teachers?: CourseTeacherSummary[];
  enrolledCount?: number;
  author?: { id: string; firstName: string; lastName: string };
  sections: Array<{
    id: string;
    title: string;
    description?: string | null;
    orderIndex: number;
    lessons: Array<{
      id: string;
      title: string;
      slug: string;
      description?: string | null;
      type: string;
      orderIndex: number;
      durationSec?: number | null;
      isPreview?: boolean;
      textContent?: string | null;
      videoAssetId?: string | null;
      externalVideoUrl?: string | null;
      videoAsset?: VideoAssetSummary | null;
      resources?: LessonResourceItem[];
      quizzes?: Array<{ id: string; title: string; status: string }>;
      assignments?: Array<{ id: string; title: string; status: string }>;
      codingExercises?: Array<{ id: string; title: string; status: string; language?: string }>;
    }>;
  }>;
}

export interface LessonDetail {
  id: string;
  courseId?: string;
  courseTitle?: string;
  title: string;
  description?: string | null;
  type: 'VIDEO' | 'TEXT' | 'DOCUMENT' | 'ACTIVITY' | 'QUIZ_REF' | 'ASSIGNMENT_REF' | 'CODE_LAB_REF';
  content?: string;
  textContent?: string | null;
  videoUid?: string;
  externalVideoUrl?: string | null;
  videoAsset?: VideoAssetSummary | null;
  resources?: LessonResourceItem[];
  linkedQuizzes?: Array<{ id: string; title: string; status: string; maxAttempts?: number }>;
  linkedAssignments?: Array<{
    id: string;
    title: string;
    status: string;
    practicalType?: string;
    maxScore?: number;
  }>;
  linkedCodingExercises?: Array<{
    id: string;
    title: string;
    status: string;
    language?: string;
  }>;
}

export interface ProgressPayload {
  lastPositionMs: number;
  percentWatched: number;
  clientTimestamp: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
}

export interface CourseProgressSummary {
  courseId: string;
  enrolled: boolean;
  enrollmentStatus: string | null;
  totalLessons: number;
  completedLessons: number;
  percentWatched: number;
  completed: boolean;
  nextLessonId: string | null;
  completedLessonIds: string[];
}

export const listCourses = async (tenantId: string): Promise<CourseSummary[]> => {
  return api.get<CourseSummary[]>(`/tenants/${tenantId}/courses`);
};

export const getCourseDetail = async (courseId: string): Promise<CourseDetailResponse> => {
  return api.get<CourseDetailResponse>(`/courses/${courseId}`);
};

export const enrollCourse = async (tenantId: string, courseId: string) => {
  return api.post(`/tenants/${tenantId}/courses/${courseId}/enroll`);
};

export const getLesson = async (tenantId: string, lessonId: string): Promise<LessonDetail> => {
  return api.get<LessonDetail>(`/tenants/${tenantId}/lessons/${lessonId}`);
};

export const saveProgress = async (
  tenantId: string,
  lessonId: string,
  payload: ProgressPayload
) => {
  return api.post(`/tenants/${tenantId}/lessons/${lessonId}/progress`, payload);
};

export const loadProgress = async (
  tenantId: string,
  lessonId: string
): Promise<ProgressPayload> => {
  return api.get<ProgressPayload>(`/tenants/${tenantId}/lessons/${lessonId}/progress`);
};

export const getCourseProgress = async (
  tenantId: string,
  courseId: string
): Promise<CourseProgressSummary> => {
  return api.get<CourseProgressSummary>(`/tenants/${tenantId}/courses/${courseId}/progress`);
};

export const createCourse = async (payload: {
  title: string;
  slug: string;
  summary?: string;
  description?: string;
  category?: string;
  targetGrade?: string;
  gradeId?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  status?: 'DRAFT' | 'PUBLISHED';
  teacherUserIds?: string[];
  studentUserIds?: string[];
  enrollClassStudents?: boolean;
}): Promise<CourseDetailResponse> => {
  return api.post<CourseDetailResponse>('/courses', payload);
};

export interface UpdateCoursePayload {
  title?: string;
  slug?: string;
  summary?: string;
  description?: string;
  category?: string;
  skillLevel?: string;
  targetGrade?: string;
  estimatedHours?: number;
  gradeId?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

export const updateCourse = async (
  courseId: string,
  payload: UpdateCoursePayload
): Promise<CourseDetailResponse> => {
  return api.patch<CourseDetailResponse>(`/courses/${courseId}`, payload);
};

export const deleteCourse = async (courseId: string): Promise<{ message: string }> => {
  return api.delete(`/courses/${courseId}`);
};

export interface SectionPayload {
  title: string;
  description?: string | null;
  orderIndex?: number;
}

export const addCourseSection = async (courseId: string, payload: SectionPayload) => {
  return api.post(`/courses/${courseId}/sections`, payload);
};

export const updateCourseSection = async (
  sectionId: string,
  payload: Partial<SectionPayload>
) => {
  return api.patch(`/courses/sections/${sectionId}`, payload);
};

export const deleteCourseSection = async (sectionId: string): Promise<{ message: string }> => {
  return api.delete(`/courses/sections/${sectionId}`);
};

export type EditableLessonType =
  | 'VIDEO'
  | 'TEXT'
  | 'DOCUMENT'
  | 'QUIZ_REF'
  | 'ASSIGNMENT_REF'
  | 'CODE_LAB_REF';

export interface LessonPayload {
  title: string;
  slug: string;
  description?: string | null;
  type: EditableLessonType;
  orderIndex?: number;
  durationSec?: number;
  isPreview?: boolean;
  textContent?: string | null;
  videoAssetId?: string | null;
  externalVideoUrl?: string | null;
  linkedQuizId?: string | null;
  linkedAssignmentId?: string | null;
  linkedCodingExerciseId?: string | null;
}

export const addCourseLesson = async (
  sectionId: string,
  payload: LessonPayload
): Promise<{ id: string }> => {
  return api.post(`/courses/sections/${sectionId}/lessons`, payload);
};

export const updateCourseLesson = async (
  lessonId: string,
  payload: Partial<LessonPayload>
) => {
  return api.patch(`/courses/lessons/${lessonId}`, payload);
};

export const deleteCourseLesson = async (lessonId: string): Promise<{ message: string }> => {
  return api.delete(`/courses/lessons/${lessonId}`);
};

export const uploadLessonResource = async (
  lessonId: string,
  payload: { title?: string; fileName: string; contentBase64: string }
): Promise<LessonResourceItem> => {
  return api.post<LessonResourceItem>(`/courses/lessons/${lessonId}/resources`, payload);
};

export const deleteLessonResource = async (
  lessonId: string,
  resourceId: string
): Promise<{ message: string }> => {
  return api.delete(`/courses/lessons/${lessonId}/resources/${resourceId}`);
};

export const listMediaAssets = async (): Promise<VideoAssetSummary[]> => {
  return api.get<VideoAssetSummary[]>('/courses/media/assets');
};

export const replaceCourseTeachers = async (
  courseId: string,
  payload: { teacherUserIds: string[]; syncClassSubject?: boolean }
): Promise<{ courseId: string; teachers: CourseTeacherSummary[] }> => {
  return api.put(`/courses/${courseId}/teachers`, payload);
};

export const listCourseStudents = async (
  courseId: string,
  params?: { classNumber?: number; division?: string }
): Promise<{
  courseId: string;
  courseTitle: string;
  classId?: string | null;
  gradeId?: string | null;
  students: CourseStudentRecord[];
}> => {
  const qs = new URLSearchParams();
  if (params?.classNumber) qs.set('classNumber', String(params.classNumber));
  if (params?.division) qs.set('division', params.division);
  const query = qs.toString();
  return api.get(`/courses/${courseId}/students${query ? `?${query}` : ''}`);
};

export const bulkEnrollCourseStudents = async (
  courseId: string,
  payload: {
    studentUserIds?: string[];
    selectAllFiltered?: boolean;
    classNumber?: number;
    division?: string;
    search?: string;
    syncClassEnrollment?: boolean;
  }
): Promise<{
  courseId: string;
  enrolledCount: number;
  newlyEnrolledCount: number;
  alreadyEnrolledCount: number;
  studentUserIds: string[];
}> => {
  return api.post(`/courses/${courseId}/enrollments/bulk`, payload);
};

export const removeStudentFromCourse = async (
  courseId: string,
  studentUserId: string
): Promise<{ message: string }> => {
  return api.delete(`/courses/${courseId}/enrollments/${studentUserId}`);
};

export const listFilteredStudents = async (
  tenantId: string,
  params?: { classNumber?: string | number; division?: string; search?: string; gradeId?: string }
): Promise<TenantMember[]> => {
  const qs = new URLSearchParams();
  qs.set('role', 'STUDENT');
  if (params?.classNumber) qs.set('classNumber', String(params.classNumber));
  if (params?.division) qs.set('division', params.division);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.gradeId) qs.set('gradeId', params.gradeId);
  return api.get<TenantMember[]>(`/tenants/${tenantId}/members?${qs.toString()}`);
};
