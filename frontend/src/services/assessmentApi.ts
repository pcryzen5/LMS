import {
  AssessmentStatus,
  AssignmentItem,
  AssignmentSubmissionRecord,
  CertificateRecord,
  CodingExerciseItem,
  CodingSandboxStatus,
  CodingSubmissionRecord,
  CourseEligibilityResponse,
  PublicCertificateVerification,
  QuestionType,
  QuizAttemptRecord,
  QuizDetail,
  QuizSummary,
} from '../types';
import { api, ApiError } from './api';

// -------------------------------------------------------------
// QUIZZES
// -------------------------------------------------------------

export const listQuizzes = (courseId?: string): Promise<QuizSummary[]> => {
  const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
  return api.get<QuizSummary[]>(`/quizzes${query}`);
};

export const getQuizDetail = (quizId: string): Promise<QuizDetail> => {
  return api.get<QuizDetail>(`/quizzes/${quizId}`);
};

export const createQuiz = (payload: {
  courseId: string;
  title: string;
  description?: string;
  instructions?: string;
  status?: AssessmentStatus;
  timeLimitMinutes?: number | null;
  maxAttempts?: number;
  passingScorePercent?: number;
  releaseResultsImmediately?: boolean;
  questions?: Array<{
    type: QuestionType;
    prompt: string;
    explanation?: string;
    points?: number;
    orderIndex?: number;
    options?: Array<{ id: string; text: string }>;
    correctAnswer: string;
  }>;
}): Promise<QuizDetail> => {
  return api.post<QuizDetail>('/quizzes', payload);
};

export const updateQuiz = (
  quizId: string,
  payload: Partial<{
    title: string;
    description: string;
    status: AssessmentStatus;
    timeLimitMinutes: number | null;
    maxAttempts: number;
    passingScorePercent: number;
    releaseResultsImmediately: boolean;
  }>
): Promise<QuizDetail> => {
  return api.patch<QuizDetail>(`/quizzes/${quizId}`, payload);
};

export const addQuizQuestion = (
  quizId: string,
  payload: {
    type: QuestionType;
    prompt: string;
    explanation?: string;
    points: number;
    orderIndex: number;
    options?: Array<{ id: string; text: string }>;
    correctAnswer: string;
  }
) => {
  return api.post(`/quizzes/${quizId}/questions`, payload);
};

export const updateQuizQuestion = (
  quizId: string,
  questionId: string,
  payload: Partial<{
    type: QuestionType;
    prompt: string;
    explanation: string | null;
    points: number;
    orderIndex: number;
    options: Array<{ id: string; text: string }> | null;
    correctAnswer: string;
  }>
) => {
  return api.patch(`/quizzes/${quizId}/questions/${questionId}`, payload);
};

export const deleteQuizQuestion = (
  quizId: string,
  questionId: string
): Promise<{ message: string }> => {
  return api.delete(`/quizzes/${quizId}/questions/${questionId}`);
};

export const startQuizAttempt = (
  quizId: string
): Promise<{ attempt: QuizAttemptRecord; resumed: boolean }> => {
  return api.post(`/quizzes/${quizId}/attempts`);
};

export interface CheckQuizAnswerResponse {
  questionId: string;
  response: string;
  isCorrect: boolean;
  pointsAwarded: number;
  correctAnswer: string;
  explanation: string | null;
  feedback: string | null;
  alreadyChecked: boolean;
}

export const checkQuizAnswer = (
  quizId: string,
  attemptId: string,
  payload: { questionId: string; response: string }
): Promise<CheckQuizAnswerResponse> => {
  return api.post<CheckQuizAnswerResponse>(
    `/quizzes/${quizId}/attempts/${attemptId}/check-answer`,
    payload
  );
};

export const submitQuizAttempt = (
  quizId: string,
  attemptId: string,
  payload: {
    answers: Array<{ questionId: string; response: string }>;
    idempotencyKey?: string;
  }
): Promise<{ attempt: QuizAttemptRecord; idempotentReplay: boolean }> => {
  return api.post(`/quizzes/${quizId}/attempts/${attemptId}/submit`, payload);
};

export const getMyQuizAttempts = (quizId: string): Promise<QuizAttemptRecord[]> => {
  return api.get<QuizAttemptRecord[]>(`/quizzes/${quizId}/attempts/my`);
};

export const listQuizAttemptsForStaff = (quizId: string): Promise<QuizAttemptRecord[]> => {
  return api.get<QuizAttemptRecord[]>(`/quizzes/${quizId}/attempts`);
};

export const gradeQuizAttemptByStaff = (
  quizId: string,
  attemptId: string,
  payload: {
    scoreEarned?: number;
    teacherFeedback?: string;
    resultsReleased?: boolean;
  }
): Promise<QuizAttemptRecord> => {
  return api.patch<QuizAttemptRecord>(`/quizzes/${quizId}/attempts/${attemptId}/grade`, payload);
};

// -------------------------------------------------------------
// ASSIGNMENTS
// -------------------------------------------------------------

export const listAssignments = (courseId?: string): Promise<AssignmentItem[]> => {
  const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
  return api.get<AssignmentItem[]>(`/assignments${query}`);
};

export const getAssignmentDetail = (assignmentId: string): Promise<AssignmentItem> => {
  return api.get<AssignmentItem>(`/assignments/${assignmentId}`);
};

export const createAssignment = (payload: {
  courseId: string;
  title: string;
  description: string;
  instructions?: string;
  practicalType: 'DOCUMENT' | 'SPREADSHEET' | 'PRESENTATION' | 'PROJECT';
  maxScore: number;
  passingScore: number;
  dueDate?: string | null;
  allowLateSubmissions?: boolean;
  allowResubmission?: boolean;
  status?: AssessmentStatus;
}): Promise<AssignmentItem> => {
  return api.post<AssignmentItem>('/assignments', payload);
};

export const updateAssignment = (
  assignmentId: string,
  payload: Partial<{
    status: AssessmentStatus;
    title: string;
    description: string;
    dueDate: string | null;
  }>
): Promise<AssignmentItem> => {
  return api.patch<AssignmentItem>(`/assignments/${assignmentId}`, payload);
};

export const submitAssignment = (
  assignmentId: string,
  payload: {
    textResponse?: string;
    submissionNotes?: string;
    idempotencyKey?: string;
    attachment?: {
      fileName: string;
      mimeType: string;
      contentBase64: string;
    } | null;
  }
): Promise<{ submission: AssignmentSubmissionRecord; idempotentReplay: boolean }> => {
  return api.post(`/assignments/${assignmentId}/submit`, payload);
};

export const listAssignmentSubmissions = (
  assignmentId: string
): Promise<AssignmentSubmissionRecord[]> => {
  return api.get<AssignmentSubmissionRecord[]>(`/assignments/${assignmentId}/submissions`);
};

export const gradeAssignmentSubmission = (
  assignmentId: string,
  submissionId: string,
  payload: {
    score: number;
    feedback?: string;
    status?: 'GRADED' | 'RETURNED';
  }
): Promise<AssignmentSubmissionRecord> => {
  return api.patch<AssignmentSubmissionRecord>(
    `/assignments/${assignmentId}/submissions/${submissionId}/grade`,
    payload
  );
};

export const downloadAssignmentAttachment = async (
  submissionId: string,
  fallbackFileName: string
): Promise<void> => {
  const response = await fetch(`/api/v1/assignments/submissions/${submissionId}/attachment`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!response.ok) {
    let message = 'Failed to download attachment';
    try {
      const json = await response.json();
      if (json?.error?.message) message = json.error.message;
    } catch {
      // ignore parse failure
    }
    throw new ApiError(message, 'DOWNLOAD_ERROR', response.status);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fallbackFileName || 'attachment';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

// -------------------------------------------------------------
// CODING LABS
// -------------------------------------------------------------

export const getCodingSandboxStatus = (): Promise<CodingSandboxStatus> => {
  return api.get<CodingSandboxStatus>('/coding-labs/status');
};

export const listCodingExercises = (
  courseId?: string
): Promise<{ sandboxStatus: CodingSandboxStatus; exercises: CodingExerciseItem[] }> => {
  const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
  return api.get(`/coding-labs${query}`);
};

export const getCodingExerciseDetail = (
  exerciseId: string
): Promise<{
  exercise: CodingExerciseItem;
  sandboxStatus: CodingSandboxStatus;
  submissions: CodingSubmissionRecord[];
}> => {
  return api.get(`/coding-labs/${exerciseId}`);
};

export const createCodingExercise = (payload: {
  courseId: string;
  title: string;
  description: string;
  instructions?: string;
  language: 'python' | 'javascript' | 'scratch_pseudocode';
  starterCode: string;
  testCases: Array<{
    id: string;
    input: string;
    expectedOutput: string;
    isHidden?: boolean;
    points?: number;
  }>;
  status?: AssessmentStatus;
}): Promise<CodingExerciseItem> => {
  return api.post<CodingExerciseItem>('/coding-labs', payload);
};

export const runCodingExercise = (
  exerciseId: string,
  payload: { language?: string; sourceCode: string }
) => {
  return api.post(`/coding-labs/${exerciseId}/run`, payload);
};

export const submitCodingExercise = (
  exerciseId: string,
  payload: { language?: string; sourceCode: string; idempotencyKey?: string }
): Promise<{
  submission: CodingSubmissionRecord;
  sandboxStatus: CodingSandboxStatus;
  idempotentReplay: boolean;
}> => {
  return api.post(`/coding-labs/${exerciseId}/submit`, payload);
};

// -------------------------------------------------------------
// CERTIFICATES
// -------------------------------------------------------------

export const getCourseCertificateEligibility = (
  courseId: string
): Promise<CourseEligibilityResponse> => {
  return api.get<CourseEligibilityResponse>(`/certificates/courses/${courseId}/eligibility`);
};

export const issueCourseCertificate = (
  courseId: string
): Promise<{ certificate: CertificateRecord; idempotentReplay: boolean }> => {
  return api.post(`/certificates/courses/${courseId}/issue`);
};

export const listMyCertificates = (): Promise<CertificateRecord[]> => {
  return api.get<CertificateRecord[]>('/certificates/my');
};

export const listTenantCertificates = (): Promise<CertificateRecord[]> => {
  return api.get<CertificateRecord[]>('/certificates');
};

export const verifyCertificatePublic = (
  verificationCode: string
): Promise<PublicCertificateVerification> => {
  return api.get<PublicCertificateVerification>(
    `/certificates/verify/${encodeURIComponent(verificationCode)}`
  );
};
