import { api, ApiError } from './api';

export interface Class5Subtopic {
  id: string;
  slug: string;
  title: string;
  page: number;
}

export interface Class5Chapter {
  chapterNumber: number;
  slug: string;
  title: string;
  theme: string;
  emoji: string;
  color: string;
  startPage: number;
  endPage: number;
  badgeCode: string;
  badgeTitle: string;
  videoTitle: string;
  summary: string;
  subtopics: Class5Subtopic[];
  textbookLessonId: string | null;
  completed: boolean;
}

export interface Class5ReadingProgress {
  currentPage: number;
  furthestPage: number;
  totalPages: number;
  visitedPages: number[];
  completedChapters: number[];
  lastTopicSlug: string | null;
  percentRead: number;
}

export interface Class5VideoLectureSlot {
  slot: number;
  chapterNumber: number;
  title: string;
  status: 'AVAILABLE' | 'COMING_SOON';
  available: boolean;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  streamUrl: string | null;
  fallbackMessage: string | null;
  lessonId: string | null;
  lessonProgressStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  lastPositionMs: number;
}

export interface Class5QuizCard {
  id: string;
  title: string;
  description: string | null;
  kind: 'CHAPTER_QUIZ' | 'SECTIONAL_MOCK' | 'FULL_MOCK';
  chapterNumber: number | null;
  questionCount: number;
  timeLimitMinutes: number | null;
  maxAttempts: number;
  passingScorePercent: number;
  myAttemptCount: number;
  bestScorePercent: number | null;
  passed: boolean;
  inProgressAttemptId: string | null;
}

export interface Class5BadgeView {
  code: string;
  title: string;
  description: string;
  emoji: string;
  category: 'CHAPTER' | 'VIDEO' | 'QUIZ' | 'MOCK' | 'STREAK';
  earned: boolean;
  earnedAt: string | null;
}

export interface Class5GamificationSummary {
  totalXp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDay: string | null;
  earnedBadgesCount: number;
  totalBadgesCount: number;
  badges: Class5BadgeView[];
}

export interface Class5HubResponse {
  course: {
    id: string;
    title: string;
    slug: string;
    summary: string | null;
    grade: { id: string; name: string; code: string | null } | null;
    schoolClass: { id: string; name: string; section: string | null; classCode: string } | null;
    subject: { id: string; name: string; code: string } | null;
  };
  textbook: {
    available: boolean;
    filename: string | null;
    sizeBytes: number | null;
    folderName: string;
    totalPages: number;
    streamUrl: string | null;
    chapters: Class5Chapter[];
  };
  readingProgress: Class5ReadingProgress;
  videoLectures: Class5VideoLectureSlot[];
  chapterQuizzes: Class5QuizCard[];
  mockTests: Class5QuizCard[];
  gamification: Class5GamificationSummary;
}

export interface SaveReadingProgressResponse {
  readingProgress: Class5ReadingProgress;
  gamification: Class5GamificationSummary;
  xpEarnedDelta: number;
  newlyUnlockedBadges: Class5BadgeView[];
}

export interface MyClass5GamificationResponse {
  gamification: Class5GamificationSummary;
  class5Course: {
    id: string;
    title: string;
    slug: string;
  } | null;
}

export const getClass5Hub = (courseId: string): Promise<Class5HubResponse> => {
  return api.get<Class5HubResponse>(`/class5/courses/${encodeURIComponent(courseId)}/hub`);
};

export const saveClass5ReadingProgress = (
  courseId: string,
  payload: {
    currentPage: number;
    totalPages?: number;
    lastTopicSlug?: string | null;
    markChapterCompleted?: number;
  }
): Promise<SaveReadingProgressResponse> => {
  return api.post<SaveReadingProgressResponse>(
    `/class5/courses/${encodeURIComponent(courseId)}/reading-progress`,
    payload
  );
};

export const getMyClass5Gamification = (): Promise<MyClass5GamificationResponse> => {
  return api.get<MyClass5GamificationResponse>('/class5/gamification/me');
};

export interface ProvisionClass5Summary {
  courseId: string;
  sectionsCount: number;
  chapterQuizzesCount: number;
  mockTestsCount: number;
  totalQuestionsCount: number;
}

export const provisionClass5Curriculum = (
  courseId: string
): Promise<ProvisionClass5Summary> => {
  return api.post<ProvisionClass5Summary>(
    `/class5/courses/${encodeURIComponent(courseId)}/provision-curriculum`
  );
};

export const getClass5VideoStreamUrl = (courseId: string, slot: number): string => {
  return `/api/v1/class5/courses/${encodeURIComponent(courseId)}/media/videos/${slot}`;
};

export const fetchClass5TextbookBuffer = async (courseId: string): Promise<ArrayBuffer> => {
  const response = await fetch(
    `/api/v1/class5/courses/${encodeURIComponent(courseId)}/media/textbook`,
    {
      method: 'GET',
      credentials: 'include',
    }
  );
  if (!response.ok) {
    let message = 'Unable to load Class 5 textbook PDF';
    let code = 'MEDIA_NOT_AVAILABLE';
    try {
      const json = await response.json();
      if (json?.error?.message) message = json.error.message;
      if (json?.error?.code) code = json.error.code;
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(message, code, response.status);
  }
  return response.arrayBuffer();
};
