-- CreateTable
CREATE TABLE "learner_gamification" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "totalXp" INTEGER NOT NULL DEFAULT 0,
    "currentStreak" INTEGER NOT NULL DEFAULT 0,
    "longestStreak" INTEGER NOT NULL DEFAULT 0,
    "lastActiveDay" TEXT,
    "awardedEvents" JSONB NOT NULL DEFAULT '[]',
    "earnedBadges" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learner_gamification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "textbook_reading_progress" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "currentPage" INTEGER NOT NULL DEFAULT 1,
    "furthestPage" INTEGER NOT NULL DEFAULT 1,
    "totalPages" INTEGER NOT NULL DEFAULT 1,
    "visitedPages" JSONB NOT NULL DEFAULT '[]',
    "completedChapters" JSONB NOT NULL DEFAULT '[]',
    "lastTopicSlug" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "textbook_reading_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "learner_gamification_tenantId_idx" ON "learner_gamification"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "learner_gamification_tenantId_userId_key" ON "learner_gamification"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "textbook_reading_progress_tenantId_userId_idx" ON "textbook_reading_progress"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "textbook_reading_progress_tenantId_userId_courseId_key" ON "textbook_reading_progress"("tenantId", "userId", "courseId");

-- AddForeignKey
ALTER TABLE "learner_gamification" ADD CONSTRAINT "learner_gamification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learner_gamification" ADD CONSTRAINT "learner_gamification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "textbook_reading_progress" ADD CONSTRAINT "textbook_reading_progress_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "textbook_reading_progress" ADD CONSTRAINT "textbook_reading_progress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "textbook_reading_progress" ADD CONSTRAINT "textbook_reading_progress_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
