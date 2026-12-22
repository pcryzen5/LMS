import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Film,
  PlayCircle,
  Sparkles,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  Class5Chapter,
  Class5QuizCard,
  Class5VideoLectureSlot,
} from '../../services/class5Api';
import { saveProgress } from '../../services/learningApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface VideoLectureTheaterProps {
  chapters: Class5Chapter[];
  videoLectures: Class5VideoLectureSlot[];
  chapterQuizzes: Class5QuizCard[];
  initialSlot?: number | null;
  onJumpToTextbook: (page: number) => void;
  onOpenQuiz: (quizId: string) => void;
  onVideoProgressUpdated: () => void;
}

const CHECKPOINT_INTERVAL_MS = 15000;

export const VideoLectureTheater: React.FC<VideoLectureTheaterProps> = ({
  chapters,
  videoLectures,
  chapterQuizzes,
  initialSlot,
  onJumpToTextbook,
  onOpenQuiz,
  onVideoProgressUpdated,
}) => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const firstAvailable = videoLectures.find((v) => v.available) ?? videoLectures[0] ?? null;
  const [selectedSlot, setSelectedSlot] = useState<number>(
    initialSlot ?? firstAvailable?.slot ?? 1
  );
  const [saving, setSaving] = useState(false);
  const [videoPlaybackError, setVideoPlaybackError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastCheckpointRef = useRef<number>(0);

  useEffect(() => {
    if (initialSlot) {
      setSelectedSlot(initialSlot);
    }
  }, [initialSlot]);

  useEffect(() => {
    setVideoPlaybackError(null);
  }, [selectedSlot]);

  const currentVideo =
    videoLectures.find((v) => v.slot === selectedSlot) ?? firstAvailable;
  const matchingChapter = currentVideo
    ? chapters.find((c) => c.chapterNumber === currentVideo.chapterNumber)
    : null;
  const matchingQuiz = currentVideo
    ? chapterQuizzes.find((q) => q.chapterNumber === currentVideo.chapterNumber)
    : null;

  const checkpointLesson = async (
    positionMs: number,
    status: 'IN_PROGRESS' | 'COMPLETED'
  ) => {
    if (!activeTenant || !currentVideo?.lessonId) return;
    const durationSec = videoRef.current?.duration || 1;
    const percentWatched =
      status === 'COMPLETED'
        ? 100
        : Math.min(100, Math.round((positionMs / 1000 / durationSec) * 100));
    await saveProgress(activeTenant.id, currentVideo.lessonId, {
      lastPositionMs: Math.round(positionMs),
      percentWatched,
      clientTimestamp: Date.now(),
      status,
    });
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const now = Date.now();
    if (now - lastCheckpointRef.current < CHECKPOINT_INTERVAL_MS) return;
    lastCheckpointRef.current = now;
    void checkpointLesson(videoRef.current.currentTime * 1000, 'IN_PROGRESS').catch(() => null);
  };

  const handleEnded = async () => {
    if (!videoRef.current) return;
    try {
      await checkpointLesson(videoRef.current.duration * 1000, 'COMPLETED');
      success('Video lecture completed! (+30 XP)');
      onVideoProgressUpdated();
    } catch {
      // ignore background error
    }
  };

  const handleManualComplete = async () => {
    if (!currentVideo?.lessonId) return;
    setSaving(true);
    try {
      const posMs = (videoRef.current?.currentTime ?? 0) * 1000;
      await checkpointLesson(posMs, 'COMPLETED');
      success('Video marked as watched! (+30 XP)');
      onVideoProgressUpdated();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to save video completion');
    } finally {
      setSaving(false);
    }
  };

  const availableCount = videoLectures.filter((v) => v.available).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Video Stage */}
      <div className="lg:col-span-8 space-y-4">
        {currentVideo && currentVideo.available && currentVideo.streamUrl ? (
          <Card className="rounded-3xl border-brandTeal-200/80 overflow-hidden p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="green">Ready to Watch</Badge>
                  {currentVideo.filename && (
                    <span className="text-xs text-slate-500 font-mono">
                      {currentVideo.filename}
                    </span>
                  )}
                </div>
                <h2 className="text-xl font-extrabold text-slate-900 mt-1">
                  {currentVideo.title}
                </h2>
              </div>
              {currentVideo.lessonId && (
                <Button
                  size="sm"
                  variant={
                    currentVideo.lessonProgressStatus === 'COMPLETED' ? 'outline' : 'green'
                  }
                  disabled={currentVideo.lessonProgressStatus === 'COMPLETED'}
                  isLoading={saving}
                  onClick={handleManualComplete}
                >
                  {currentVideo.lessonProgressStatus === 'COMPLETED' ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 mr-1 text-emerald-600" /> Watched
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 mr-1" /> Mark Watched (+30 XP)
                    </>
                  )}
                </Button>
              )}
            </div>

            {videoPlaybackError ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6 text-center space-y-3">
                <p className="text-sm font-bold text-amber-900">{videoPlaybackError}</p>
                <p className="text-xs text-amber-800">
                  You can still read this chapter in the interactive textbook or take the quiz!
                </p>
              </div>
            ) : (
              <div className="rounded-2xl overflow-hidden bg-slate-950 shadow-inner">
                <video
                  key={currentVideo.streamUrl}
                  ref={videoRef}
                  src={currentVideo.streamUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={() => {
                    if (
                      videoRef.current &&
                      currentVideo.lastPositionMs > 0 &&
                      currentVideo.lessonProgressStatus !== 'COMPLETED'
                    ) {
                      const targetSec = currentVideo.lastPositionMs / 1000;
                      if (targetSec < videoRef.current.duration) {
                        videoRef.current.currentTime = targetSec;
                      }
                    }
                  }}
                  onTimeUpdate={handleTimeUpdate}
                  onPause={() => {
                    if (videoRef.current) {
                      void checkpointLesson(
                        videoRef.current.currentTime * 1000,
                        'IN_PROGRESS'
                      ).catch(() => null);
                    }
                  }}
                  onEnded={handleEnded}
                  onError={() =>
                    setVideoPlaybackError(
                      'This video format could not be played by your browser.'
                    )
                  }
                  className="w-full max-h-[460px]"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-600">
                {matchingChapter?.summary || 'Watch the lecture and try the chapter quiz!'}
              </p>
              <div className="flex flex-wrap gap-2">
                {matchingChapter && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onJumpToTextbook(matchingChapter.startPage)}
                  >
                    <BookOpen className="h-4 w-4 mr-1.5" /> Read Chapter {matchingChapter.chapterNumber}
                  </Button>
                )}
                {matchingQuiz && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onOpenQuiz(matchingQuiz.id)}
                  >
                    <ClipboardCheck className="h-4 w-4 mr-1.5" /> Practice Quiz
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ) : (
          <Card className="rounded-3xl border-amber-200/80 p-8 text-center space-y-4">
            <div className="h-16 w-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
              <Clock className="h-9 w-9" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <Badge variant="yellow">Coming Soon</Badge>
              <h2 className="text-xl font-extrabold text-ink-primary">
                {currentVideo?.title ?? `Chapter ${selectedSlot} Video Lecture`}
              </h2>
              <p className="text-sm text-ink-secondary">
                {currentVideo?.fallbackMessage ??
                  'This video lecture has not been uploaded yet. Explore the interactive textbook chapter or test yourself with the quiz while you wait!'}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {matchingChapter && (
                <Button
                  variant="green"
                  onClick={() => onJumpToTextbook(matchingChapter.startPage)}
                >
                  <BookOpen className="h-4 w-4 mr-1.5" /> Open Chapter {matchingChapter.chapterNumber} in PDF
                </Button>
              )}
              {matchingQuiz && (
                <Button variant="outline" onClick={() => onOpenQuiz(matchingQuiz.id)}>
                  <ClipboardCheck className="h-4 w-4 mr-1.5" /> Try Chapter Quiz
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>

      {/* Playlist Sidebar */}
      <aside className="lg:col-span-4 glass-surface rounded-2xl overflow-hidden">
        <div className="p-4 bg-[image:var(--gradient-brand)] text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Film className="h-5 w-5" />
              <h3 className="font-extrabold text-base">Video Lectures</h3>
            </div>
            <span className="text-xs font-bold bg-white/20 px-2.5 py-0.5 rounded-full">
              {availableCount}/{videoLectures.length} ready
            </span>
          </div>
          <p className="text-xs text-sky-100 mt-1">
            Add more videos to <code className="font-mono">media _content_5</code> anytime!
          </p>
        </div>

        <div className="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto">
          {videoLectures.map((slot) => {
            const isSelected = currentVideo?.slot === slot.slot;
            const isWatched = slot.lessonProgressStatus === 'COMPLETED';
            return (
              <button
                key={slot.slot}
                type="button"
                onClick={() => setSelectedSlot(slot.slot)}
                className={`w-full flex items-start gap-3 p-3.5 text-left transition-colors ${
                  isSelected ? 'bg-sky-50' : 'hover:bg-slate-50'
                }`}
              >
                <div
                  className={`h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                    isWatched
                      ? 'bg-emerald-100 text-emerald-600'
                      : slot.available
                        ? 'bg-sky-100 text-sky-600'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {isWatched ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : slot.available ? (
                    <PlayCircle className="h-5 w-5" />
                  ) : (
                    <Clock className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-500">
                      Chapter {slot.chapterNumber}
                    </span>
                    <Badge variant={slot.available ? 'green' : 'gray'} size="sm">
                      {slot.available ? 'Ready' : 'Soon'}
                    </Badge>
                  </div>
                  <p className="text-sm font-bold text-slate-900 leading-snug mt-0.5">
                    {slot.title}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
