import { Prisma } from '@prisma/client';
import { CLASS5_BADGE_CATALOG, Class5BadgeDefinition } from '../modules/class5/class5Curriculum.js';
import { prisma } from '../utils/prisma.js';

export interface EarnedBadgeEntry {
  code: string;
  earnedAt: string;
}

export interface GamificationBadgeView extends Class5BadgeDefinition {
  earned: boolean;
  earnedAt: string | null;
}

export interface GamificationSummary {
  totalXp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDay: string | null;
  earnedBadgesCount: number;
  totalBadgesCount: number;
  badges: GamificationBadgeView[];
}

export interface AwardGamificationResult {
  gamification: GamificationSummary;
  xpEarnedDelta: number;
  newlyUnlockedBadges: GamificationBadgeView[];
}

const XP_PER_LEVEL = 150;

function getUtcDayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getPreviousUtcDayString(dayStr: string): string {
  const dt = new Date(`${dayStr}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function parseStringArray(raw: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string');
}

function parseEarnedBadges(raw: Prisma.JsonValue | null | undefined): EarnedBadgeEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is { code: string; earnedAt: string } =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).code === 'string' &&
        typeof (item as Record<string, unknown>).earnedAt === 'string'
    )
    .map((item) => ({ code: item.code, earnedAt: item.earnedAt }));
}

export function formatGamificationSummary(record: {
  totalXp: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDay: string | null;
  earnedBadges: Prisma.JsonValue;
}): GamificationSummary {
  const earnedList = parseEarnedBadges(record.earnedBadges);
  const earnedMap = new Map(earnedList.map((b) => [b.code, b.earnedAt]));

  const badges: GamificationBadgeView[] = CLASS5_BADGE_CATALOG.map((def) => {
    const earnedAt = earnedMap.get(def.code) ?? null;
    return {
      ...def,
      earned: earnedAt !== null,
      earnedAt,
    };
  });

  const totalXp = Math.max(0, record.totalXp);
  const level = Math.floor(totalXp / XP_PER_LEVEL) + 1;
  const xpIntoLevel = totalXp % XP_PER_LEVEL;

  return {
    totalXp,
    level,
    xpIntoLevel,
    xpForNextLevel: XP_PER_LEVEL,
    currentStreak: record.currentStreak,
    longestStreak: record.longestStreak,
    lastActiveDay: record.lastActiveDay,
    earnedBadgesCount: earnedList.length,
    totalBadgesCount: badges.length,
    badges,
  };
}

export async function getOrCreateGamification(
  tenantId: string,
  userId: string
): Promise<GamificationSummary> {
  const record = await prisma.learnerGamification.upsert({
    where: { tenantId_userId: { tenantId, userId } },
    update: {},
    create: {
      tenantId,
      userId,
      totalXp: 0,
      currentStreak: 0,
      longestStreak: 0,
      awardedEvents: [],
      earnedBadges: [],
    },
  });
  return formatGamificationSummary(record);
}

export async function awardGamificationEvents(
  tenantId: string,
  userId: string,
  events: Array<{ key: string; xp: number }>,
  candidateBadges: string[] = []
): Promise<AwardGamificationResult> {
  const now = new Date();
  const today = getUtcDayString(now);
  const yesterday = getPreviousUtcDayString(today);
  const nowIso = now.toISOString();

  const validBadgeCodes = new Set(CLASS5_BADGE_CATALOG.map((b) => b.code));

  const outcome = await prisma.$transaction(async (tx) => {
    let record = await tx.learnerGamification.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });

    if (!record) {
      record = await tx.learnerGamification.create({
        data: {
          tenantId,
          userId,
          totalXp: 0,
          currentStreak: 0,
          longestStreak: 0,
          awardedEvents: [],
          earnedBadges: [],
        },
      });
    }

    const awardedEvents = new Set(parseStringArray(record.awardedEvents));
    const earnedBadges = parseEarnedBadges(record.earnedBadges);
    const earnedBadgeCodes = new Set(earnedBadges.map((b) => b.code));

    let xpEarnedDelta = 0;
    for (const evt of events) {
      if (evt.xp > 0 && !awardedEvents.has(evt.key)) {
        awardedEvents.add(evt.key);
        xpEarnedDelta += evt.xp;
      }
    }

    let nextStreak = record.currentStreak;
    let nextLongest = record.longestStreak;
    let nextLastDay = record.lastActiveDay;

    if (events.length > 0 || xpEarnedDelta > 0) {
      if (record.lastActiveDay === today) {
        nextStreak = Math.max(1, record.currentStreak);
      } else if (record.lastActiveDay === yesterday) {
        nextStreak = record.currentStreak + 1;
      } else {
        nextStreak = 1;
      }
      nextLongest = Math.max(record.longestStreak, nextStreak);
      nextLastDay = today;
    }

    const newBadgeCodes: string[] = [];
    const badgesToConsider = [...candidateBadges];
    if (record.totalXp + xpEarnedDelta > 0) {
      badgesToConsider.push('FIRST_STEPS');
    }
    if (nextStreak >= 3) {
      badgesToConsider.push('STREAK_3');
    }

    for (const code of badgesToConsider) {
      if (validBadgeCodes.has(code) && !earnedBadgeCodes.has(code)) {
        earnedBadgeCodes.add(code);
        earnedBadges.push({ code, earnedAt: nowIso });
        newBadgeCodes.push(code);
      }
    }

    const updated = await tx.learnerGamification.update({
      where: { id: record.id },
      data: {
        totalXp: record.totalXp + xpEarnedDelta,
        currentStreak: nextStreak,
        longestStreak: nextLongest,
        lastActiveDay: nextLastDay,
        awardedEvents: Array.from(awardedEvents),
        earnedBadges: earnedBadges as unknown as Prisma.InputJsonValue,
      },
    });

    const summary = formatGamificationSummary(updated);
    const newlyUnlockedBadges = summary.badges.filter((b) => newBadgeCodes.includes(b.code));
    return {
      gamification: summary,
      xpEarnedDelta,
      newlyUnlockedBadges,
    };
  });

  return outcome;
}

export async function recordLessonCompletionGamification(
  tenantId: string,
  userId: string,
  lessonId: string,
  lessonType: string
): Promise<AwardGamificationResult> {
  const isVideo = lessonType === 'VIDEO';
  const xp = isVideo ? 30 : 25;
  const candidateBadges = isVideo ? ['VIDEO_WATCHER'] : [];
  return awardGamificationEvents(
    tenantId,
    userId,
    [{ key: `lesson-completed:${lessonId}`, xp }],
    candidateBadges
  );
}

export async function recordQuizCompletionGamification(
  tenantId: string,
  userId: string,
  quizId: string,
  quizTitle: string,
  scorePercent: number,
  passed: boolean
): Promise<AwardGamificationResult> {
  const lowerTitle = quizTitle.toLowerCase();
  const isFullMock = lowerTitle.includes('full class 5') && lowerTitle.includes('mock');
  const isSectionalMock = lowerTitle.includes('sectional mock');
  const isMock = isFullMock || isSectionalMock || lowerTitle.includes('mock test');

  const events: Array<{ key: string; xp: number }> = [
    { key: `quiz-effort:${quizId}`, xp: 10 },
  ];
  const candidateBadges: string[] = [];

  if (passed) {
    events.push({
      key: `quiz-passed:${quizId}`,
      xp: isFullMock ? 120 : isMock ? 80 : 50,
    });
    if (isFullMock) {
      candidateBadges.push('IT_MASTER', 'MOCK_CHAMPION');
    } else if (isSectionalMock || isMock) {
      candidateBadges.push('MOCK_CHAMPION');
    }

    const passedQuizzes = await prisma.quizAttempt.findMany({
      where: { tenantId, userId, passed: true },
      distinct: ['quizId'],
      select: { quizId: true },
    });
    if (passedQuizzes.length >= 3) {
      candidateBadges.push('QUIZ_WHIZ');
    }
  }

  if (scorePercent >= 100) {
    candidateBadges.push('PERFECT_SCORE');
  }

  return awardGamificationEvents(tenantId, userId, events, candidateBadges);
}
