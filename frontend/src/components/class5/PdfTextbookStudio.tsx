import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileWarning,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorState } from '../ui/ErrorState';
import { useToast } from '../../context/ToastContext';
import {
  Class5Chapter,
  Class5GamificationSummary,
  Class5QuizCard,
  Class5ReadingProgress,
  Class5Subtopic,
  Class5VideoLectureSlot,
  fetchClass5TextbookBuffer,
  saveClass5ReadingProgress,
} from '../../services/class5Api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  isCurrent: boolean;
  isVisited: boolean;
  registerRef: (page: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  isCurrent,
  isVisited,
  registerRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 4);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: Math.round(595 * scale),
    height: Math.round(842 * scale),
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
          }
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        setDimensions({
          width: Math.round(viewport.width),
          height: Math.round(viewport.height),
        });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        return renderTask.promise;
      })
      .catch(() => {
        // Ignore cancelled render errors during rapid zoom/unmount
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, shouldRender]);

  return (
    <div
      ref={(el) => {
        containerRef.current = el;
        registerRef(pageNumber, el);
      }}
      data-page-number={pageNumber}
      className={`mx-auto rounded-2xl bg-white shadow-md border-2 transition-colors overflow-hidden ${
        isCurrent ? 'border-emerald-400 ring-2 ring-emerald-200/70' : 'border-slate-200'
      }`}
      style={{ width: dimensions.width, maxWidth: '100%' }}
    >
      <div className="flex items-center justify-between px-4 py-1.5 bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
        <span className="font-semibold text-slate-700">Page {pageNumber}</span>
        {isVisited && (
          <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5" /> Read
          </span>
        )}
      </div>
      <div className="flex justify-center bg-white" style={{ minHeight: dimensions.height }}>
        {shouldRender ? (
          <canvas ref={canvasRef} className="block max-w-full h-auto" />
        ) : (
          <div
            className="flex items-center justify-center text-xs text-slate-400"
            style={{ width: dimensions.width, height: dimensions.height }}
          >
            Loading page {pageNumber}...
          </div>
        )}
      </div>
    </div>
  );
};

interface PdfTextbookStudioProps {
  courseId: string;
  textbookAvailable: boolean;
  textbookFilename: string | null;
  chapters: Class5Chapter[];
  initialProgress: Class5ReadingProgress;
  videoLectures: Class5VideoLectureSlot[];
  chapterQuizzes: Class5QuizCard[];
  initialPage?: number | null;
  onProgressSync: (
    progress: Class5ReadingProgress,
    gamification: Class5GamificationSummary
  ) => void;
  onOpenVideo: (slot: number) => void;
  onOpenQuiz: (quizId: string) => void;
}

export const PdfTextbookStudio: React.FC<PdfTextbookStudioProps> = ({
  courseId,
  textbookAvailable,
  textbookFilename,
  chapters,
  initialProgress,
  videoLectures,
  chapterQuizzes,
  initialPage,
  onProgressSync,
  onOpenVideo,
  onOpenQuiz,
}) => {
  const { success, error: showError } = useToast();

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(initialProgress.totalPages || 34);
  const [currentPage, setCurrentPage] = useState<number>(
    initialPage ?? initialProgress.currentPage ?? 1
  );
  const [pageInput, setPageInput] = useState<string>(
    String(initialPage ?? initialProgress.currentPage ?? 1)
  );
  const [scale, setScale] = useState<number>(1.15);
  const [progress, setProgress] = useState<Class5ReadingProgress>(initialProgress);
  const [expandedChapters, setExpandedChapters] = useState<Record<number, boolean>>({ 1: true });
  const [topicsCollapsed, setTopicsCollapsed] = useState(false);
  const [activeSubtopicSlug, setActiveSubtopicSlug] = useState<string | null>(
    initialProgress.lastTopicSlug
  );
  const [savingChapter, setSavingChapter] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const programmaticJumpUntilRef = useRef<number>(0);
  const saveTimeoutRef = useRef<number | null>(null);
  const initialJumpDoneRef = useRef(false);

  const registerPageRef = useCallback((page: number, el: HTMLDivElement | null) => {
    pageRefs.current[page] = el;
  }, []);

  // Derive active chapter & subtopic from currentPage
  const activeChapter = useMemo(() => {
    return (
      chapters.find((c) => currentPage >= c.startPage && currentPage <= c.endPage) ??
      chapters[0] ??
      null
    );
  }, [chapters, currentPage]);

  const activeSubtopic = useMemo(() => {
    if (!activeChapter) return null;
    if (activeSubtopicSlug) {
      const exact = activeChapter.subtopics.find((s) => s.slug === activeSubtopicSlug);
      if (exact && exact.page === currentPage) return exact;
    }
    const matching = activeChapter.subtopics.filter((s) => s.page <= currentPage);
    return matching[matching.length - 1] ?? activeChapter.subtopics[0] ?? null;
  }, [activeChapter, activeSubtopicSlug, currentPage]);

  // Auto-expand active chapter in left topic pane
  useEffect(() => {
    if (activeChapter) {
      setExpandedChapters((prev) =>
        prev[activeChapter.chapterNumber] ? prev : { ...prev, [activeChapter.chapterNumber]: true }
      );
    }
  }, [activeChapter]);

  // Load PDF bytes from authenticated Class 5 endpoint
  useEffect(() => {
    if (!textbookAvailable) {
      setLoadingPdf(false);
      setPdfError('Textbook PDF has not been placed in media _content_5 yet.');
      return;
    }
    let cancelled = false;
    let activeLoadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setLoadingPdf(true);
    setPdfError(null);

    fetchClass5TextbookBuffer(courseId)
      .then(async (buffer) => {
        if (cancelled) return;
        activeLoadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await activeLoadingTask.promise;
        if (cancelled) {
          void activeLoadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) {
          setPdfError(err instanceof Error ? err.message : 'Unable to load textbook PDF');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPdf(false);
      });

    return () => {
      cancelled = true;
      if (activeLoadingTask) {
        void activeLoadingTask.destroy();
      }
    };
  }, [courseId, textbookAvailable]);

  const persistPageProgress = useCallback(
    (page: number, topicSlug: string | null, markChapterCompleted?: number) => {
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      const delay = markChapterCompleted ? 0 : 900;
      saveTimeoutRef.current = window.setTimeout(() => {
        saveClass5ReadingProgress(courseId, {
          currentPage: page,
          totalPages: numPages,
          lastTopicSlug: topicSlug,
          ...(markChapterCompleted ? { markChapterCompleted } : {}),
        })
          .then((res) => {
            setProgress(res.readingProgress);
            onProgressSync(res.readingProgress, res.gamification);
            if (res.newlyUnlockedBadges.length > 0) {
              const badgeNames = res.newlyUnlockedBadges
                .map((b) => `${b.emoji} ${b.title}`)
                .join(', ');
              success(`Badge unlocked: ${badgeNames}! (+${res.xpEarnedDelta} XP)`);
            } else if (res.xpEarnedDelta >= 25) {
              success(`Chapter completed! +${res.xpEarnedDelta} XP`);
            }
          })
          .catch(() => {
            // Avoid noisy toasts on background scroll checkpoints
          });
      }, delay);
    },
    [courseId, numPages, onProgressSync, success]
  );

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  const jumpToPage = useCallback(
    (targetPage: number, topicSlug?: string) => {
      const clamped = Math.max(1, Math.min(numPages, targetPage));
      programmaticJumpUntilRef.current = Date.now() + 650;
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      if (topicSlug !== undefined) {
        setActiveSubtopicSlug(topicSlug);
      }

      const targetEl = pageRefs.current[clamped];
      const container = scrollContainerRef.current;
      if (targetEl && container) {
        const containerTop = container.getBoundingClientRect().top;
        const elTop = targetEl.getBoundingClientRect().top;
        const nextScrollTop = container.scrollTop + (elTop - containerTop) - 12;
        container.scrollTo({ top: Math.max(0, nextScrollTop), behavior: 'smooth' });
      }
      persistPageProgress(clamped, topicSlug ?? activeSubtopicSlug ?? null);
    },
    [numPages, activeSubtopicSlug, persistPageProgress]
  );

  // Jump to initialPage / saved currentPage once PDF loads
  useEffect(() => {
    if (!pdfDoc || initialJumpDoneRef.current) return;
    initialJumpDoneRef.current = true;
    const startPage = initialPage ?? initialProgress.currentPage ?? 1;
    if (startPage > 1) {
      window.setTimeout(() => jumpToPage(startPage), 120);
    } else {
      persistPageProgress(1, activeSubtopicSlug ?? null);
    }
  }, [pdfDoc, initialPage, initialProgress.currentPage, jumpToPage, persistPageProgress, activeSubtopicSlug]);

  // If parent sends a new initialPage while already mounted, jump to it
  useEffect(() => {
    if (!pdfDoc || !initialPage) return;
    jumpToPage(initialPage);
  }, [initialPage, pdfDoc, jumpToPage]);

  // Sync left Topic Pane & reading progress while scrolling right PDF pane
  const handlePdfScroll = useCallback(() => {
    if (Date.now() < programmaticJumpUntilRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    const anchorY = containerRect.top + 120;
    let bestPage = currentPage;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let p = 1; p <= numPages; p++) {
      const el = pageRefs.current[p];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top - anchorY);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = p;
      }
    }

    if (bestPage !== currentPage) {
      setCurrentPage(bestPage);
      setPageInput(String(bestPage));
      const ch = chapters.find((c) => bestPage >= c.startPage && bestPage <= c.endPage);
      const sub = ch
        ? [...ch.subtopics].reverse().find((s) => s.page <= bestPage) ?? ch.subtopics[0]
        : null;
      const slug = sub?.slug ?? null;
      setActiveSubtopicSlug(slug);
      persistPageProgress(bestPage, slug);
    }
  }, [currentPage, numPages, chapters, persistPageProgress]);

  const handleMarkChapterComplete = async () => {
    if (!activeChapter || savingChapter) return;
    setSavingChapter(true);
    try {
      const res = await saveClass5ReadingProgress(courseId, {
        currentPage,
        totalPages: numPages,
        lastTopicSlug: activeSubtopic?.slug ?? null,
        markChapterCompleted: activeChapter.chapterNumber,
      });
      setProgress(res.readingProgress);
      onProgressSync(res.readingProgress, res.gamification);
      success(
        `Awesome! Completed ${activeChapter.title}${res.xpEarnedDelta > 0 ? ` (+${res.xpEarnedDelta} XP)` : ''}`
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to mark chapter completed');
    } finally {
      setSavingChapter(false);
    }
  };

  if (pdfError && !pdfDoc) {
    return (
      <Card className="border-amber-200/80">
        <div className="flex flex-col items-center text-center py-8 px-4 space-y-3">
          <FileWarning className="h-12 w-12 text-amber-500" />
          <h3 className="text-lg font-bold text-slate-900">Textbook PDF Unavailable</h3>
          <p className="text-sm text-slate-600 max-w-md">{pdfError}</p>
        </div>
      </Card>
    );
  }

  const visitedSet = new Set(progress.visitedPages);
  const completedSet = new Set(progress.completedChapters);
  const activeChapterQuiz = activeChapter
    ? chapterQuizzes.find((q) => q.chapterNumber === activeChapter.chapterNumber)
    : null;
  const activeChapterVideo = activeChapter
    ? videoLectures.find((v) => v.chapterNumber === activeChapter.chapterNumber && v.available)
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left-hand Topic Pane */}
      {!topicsCollapsed && (
        <aside className="lg:col-span-4 xl:col-span-4 glass-surface rounded-2xl overflow-hidden lg:sticky lg:top-20">
        <div className="p-4 bg-[image:var(--gradient-brand)] text-white space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5" />
              <h2 className="font-extrabold text-base">Textbook Chapters</h2>
            </div>
            <span className="text-xs font-bold bg-white/20 px-2.5 py-0.5 rounded-full">
              {progress.visitedPages.length}/{numPages} pages
            </span>
          </div>
          <div className="w-full h-2.5 bg-white/30 rounded-full overflow-hidden">
            <div
              className="h-full bg-yellow-300 rounded-full transition-all duration-300"
              style={{ width: `${progress.percentRead}%` }}
            />
          </div>
          <p className="text-xs text-emerald-50 flex items-center justify-between">
            <span>{textbookFilename || 'Class 5 IT Textbook'}</span>
            <span className="font-bold">{progress.percentRead}% read</span>
          </p>
        </div>

        <div className="max-h-[68vh] overflow-y-auto divide-y divide-slate-100">
          {chapters.map((ch) => {
            const isActiveChapter = activeChapter?.chapterNumber === ch.chapterNumber;
            const isExpanded = Boolean(expandedChapters[ch.chapterNumber]);
            const isChapterDone = completedSet.has(ch.chapterNumber);
            const chQuiz = chapterQuizzes.find((q) => q.chapterNumber === ch.chapterNumber);
            const chVideo = videoLectures.find((v) => v.chapterNumber === ch.chapterNumber);

            return (
              <div key={ch.slug} className={isActiveChapter ? 'bg-emerald-50/50' : 'bg-white'}>
                <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedChapters((prev) => ({
                        ...prev,
                        [ch.chapterNumber]: true,
                      }));
                      jumpToPage(ch.startPage, ch.subtopics[0]?.slug);
                    }}
                    className="flex-1 flex items-start gap-2.5 text-left group"
                  >
                    <span className="text-xl leading-none mt-0.5">{ch.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-sm font-bold leading-snug ${
                            isActiveChapter
                              ? 'text-emerald-800'
                              : 'text-slate-800 group-hover:text-emerald-700'
                          }`}
                        >
                          {ch.title}
                        </span>
                        {isChapterDone && (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {ch.theme} • Pages {ch.startPage}–{ch.endPage}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Toggle topics for ${ch.title}`}
                    onClick={() =>
                      setExpandedChapters((prev) => ({
                        ...prev,
                        [ch.chapterNumber]: !prev[ch.chapterNumber],
                      }))
                    }
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>

                {isExpanded && (
                  <div className="px-3.5 pb-3 space-y-1">
                    {ch.subtopics.map((sub: Class5Subtopic) => {
                      const isActiveTopic =
                        activeSubtopic?.slug === sub.slug && isActiveChapter;
                      return (
                        <button
                          key={sub.slug}
                          type="button"
                          onClick={() => jumpToPage(sub.page, sub.slug)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-all ${
                            isActiveTopic
                              ? 'bg-emerald-600 text-white font-bold shadow-sm'
                              : 'text-slate-700 hover:bg-emerald-100/70'
                          }`}
                        >
                          <span className="truncate">{sub.title}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold flex-shrink-0 ${
                              isActiveTopic
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            p.{sub.page}
                          </span>
                        </button>
                      );
                    })}

                    {(chVideo?.available || chQuiz) && (
                      <div className="flex flex-wrap gap-1.5 pt-1.5">
                        {chVideo?.available && (
                          <button
                            type="button"
                            onClick={() => onOpenVideo(chVideo.slot)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100"
                          >
                            <PlayCircle className="h-3.5 w-3.5" /> Video
                          </button>
                        )}
                        {chQuiz && (
                          <button
                            type="button"
                            onClick={() => onOpenQuiz(chQuiz.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />{' '}
                            {chQuiz.passed ? 'Quiz Passed ✓' : 'Chapter Quiz'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </aside>
      )}

      {/* Right-hand Synchronized PDF Viewer Pane */}
      <section
        className={`${
          topicsCollapsed ? 'lg:col-span-12 xl:col-span-12' : 'lg:col-span-8 xl:col-span-8'
        } space-y-3`}
      >
        {/* Sticky PDF Toolbar */}
        <div className="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-3 flex flex-wrap items-center justify-between gap-3 sticky top-16 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setTopicsCollapsed((prev) => !prev)}
              aria-label={topicsCollapsed ? 'Show topics pane' : 'Hide topics pane'}
              aria-expanded={!topicsCollapsed}
              title={topicsCollapsed ? 'Show Topics' : 'Hide Topics'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-bold flex-shrink-0"
            >
              {topicsCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {topicsCollapsed ? 'Show Topics' : 'Hide Topics'}
              </span>
            </button>
            <span className="text-lg">{activeChapter?.emoji ?? '📘'}</span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-emerald-700 truncate">
                {activeChapter?.title ?? 'Textbook'}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {activeSubtopic?.title ?? `Page ${currentPage}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
              <button
                type="button"
                aria-label="Previous page"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - 1)}
                className="p-1.5 rounded-lg hover:bg-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) jumpToPage(parsed);
                }}
                className="flex items-center gap-1 px-1"
              >
                <input
                  type="number"
                  min={1}
                  max={numPages}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    const parsed = Number.parseInt(pageInput, 10);
                    if (!Number.isNaN(parsed) && parsed !== currentPage) jumpToPage(parsed);
                  }}
                  aria-label="Current page number"
                  className="w-12 text-center text-xs font-bold bg-white border border-slate-200 rounded-lg py-1"
                />
                <span className="text-xs text-slate-500 font-semibold">/ {numPages}</span>
              </form>
              <button
                type="button"
                aria-label="Next page"
                disabled={currentPage >= numPages}
                onClick={() => jumpToPage(currentPage + 1)}
                className="p-1.5 rounded-lg hover:bg-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setScale((s) => Math.max(0.75, Number((s - 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg hover:bg-white"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="text-xs font-bold text-slate-700 px-1.5">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg hover:bg-white"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Reset zoom"
                onClick={() => setScale(1.15)}
                className="p-1.5 rounded-lg hover:bg-white"
                title="Reset zoom"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeChapter && (
              <Button
                size="sm"
                variant={completedSet.has(activeChapter.chapterNumber) ? 'outline' : 'green'}
                isLoading={savingChapter}
                disabled={completedSet.has(activeChapter.chapterNumber)}
                onClick={handleMarkChapterComplete}
              >
                {completedSet.has(activeChapter.chapterNumber) ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-1 text-emerald-600" /> Chapter Done
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-1" /> Mark Chapter Read (+25 XP)
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Quick Chapter Context Strip */}
        {activeChapter && (activeChapterVideo || activeChapterQuiz) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs">
            <span className="font-semibold text-sky-900">
              Ready to practice {activeChapter.title}?
            </span>
            <div className="flex items-center gap-2">
              {activeChapterVideo && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenVideo(activeChapterVideo.slot)}
                >
                  <PlayCircle className="h-3.5 w-3.5 mr-1" /> Watch Video Lecture
                </Button>
              )}
              {activeChapterQuiz && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => onOpenQuiz(activeChapterQuiz.id)}
                >
                  <ClipboardCheck className="h-3.5 w-3.5 mr-1" /> Take Chapter Quiz
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Scrollable PDF Pages */}
        {loadingPdf ? (
          <div className="bg-white rounded-2xl border-2 border-slate-200 p-12 text-center space-y-3">
            <div className="h-10 w-10 rounded-full border-4 border-emerald-500 border-t-transparent animate-spin mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              Opening your Class 5 Digital Textbook...
            </p>
          </div>
        ) : !pdfDoc ? (
          <ErrorState title="Unable to open textbook" message={pdfError || 'PDF load failed'} />
        ) : (
          <div
            ref={scrollContainerRef}
            onScroll={handlePdfScroll}
            className="h-[72vh] overflow-y-auto rounded-2xl bg-slate-100/90 border-2 border-slate-200 p-4 space-y-5 scroll-smooth"
          >
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
              <PdfPageCanvas
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                isCurrent={currentPage === pageNum}
                isVisited={visitedSet.has(pageNum)}
                registerRef={registerPageRef}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
