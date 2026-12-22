import {
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Download,
  ExternalLink,
  FileText,
  Film,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  getLesson,
  LessonDetail,
  loadProgress,
  ProgressPayload,
  saveProgress,
} from '../services/learningApi';
import { parseVideoLink } from '../utils/videoUrl';
import { DocxPreview } from './courses/DocxPreview';
import { Badge } from './ui/Badge';
import { Breadcrumbs } from './ui/Breadcrumbs';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { CardSkeleton } from './ui/Skeleton';

const CHECKPOINT_INTERVAL_MS = 15000;

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const LessonPlayer: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const { activeTenant } = useAuth();
  const navigate = useNavigate();
  const { success, error: showError } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressPayload | null>(null);
  const [lastCheckpoint, setLastCheckpoint] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!lessonId || !activeTenant) return;
    setLoading(true);
    setErrorMsg(null);
    Promise.all([
      getLesson(activeTenant.id, lessonId),
      loadProgress(activeTenant.id, lessonId),
    ])
      .then(([lessonData, prog]) => {
        setLesson(lessonData);
        setProgress(prog);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load lesson');
        setLesson(null);
      })
      .finally(() => setLoading(false));
  }, [lessonId, activeTenant]);

  const sendCheckpoint = async (
    positionMs: number,
    status: 'IN_PROGRESS' | 'COMPLETED'
  ) => {
    if (!lessonId || !activeTenant) return;
    const durationSec = videoRef.current?.duration || 1;
    const payload: ProgressPayload = {
      lastPositionMs: Math.round(positionMs),
      percentWatched:
        status === 'COMPLETED'
          ? 100
          : Math.min(100, Math.round((positionMs / 1000 / durationSec) * 100)),
      clientTimestamp: Date.now(),
      status,
    };
    await saveProgress(activeTenant.id, lessonId, payload);
    setProgress(payload);
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const now = Date.now();
    if (now - lastCheckpoint < CHECKPOINT_INTERVAL_MS) return;
    setLastCheckpoint(now);
    void sendCheckpoint(videoRef.current.currentTime * 1000, 'IN_PROGRESS').catch(() => null);
  };

  const handlePause = () => {
    if (!videoRef.current) return;
    void sendCheckpoint(videoRef.current.currentTime * 1000, 'IN_PROGRESS').catch(() => null);
  };

  const handleEnded = async () => {
    if (!videoRef.current) return;
    try {
      await sendCheckpoint(videoRef.current.duration * 1000, 'COMPLETED');
      success('Lesson marked completed');
      navigate(lesson?.courseId ? `/courses/${lesson.courseId}` : '/dashboard');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to save completion');
    }
  };

  const handleMarkComplete = async () => {
    setSaving(true);
    try {
      await sendCheckpoint(progress?.lastPositionMs ?? 0, 'COMPLETED');
      success('Lesson marked completed');
      navigate(lesson?.courseId ? `/courses/${lesson.courseId}` : '/dashboard');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to mark lesson complete');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <CardSkeleton />;
  if (errorMsg) return <ErrorState title="Lesson Unavailable" message={errorMsg} />;
  if (!lesson) {
    return (
      <EmptyState
        icon={<span>?</span>}
        title="Lesson not found"
        description="The requested lesson does not exist or is restricted."
      />
    );
  }

  const resources = lesson.resources || [];
  const linkedQuizzes = lesson.linkedQuizzes || [];
  const linkedAssignments = lesson.linkedAssignments || [];
  const linkedCodingExercises = lesson.linkedCodingExercises || [];

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <Breadcrumbs
        items={[
          ...(lesson.courseId
            ? [{ label: lesson.courseTitle || 'Course', href: `/courses/${lesson.courseId}` }]
            : [{ label: 'Dashboard', href: '/dashboard' }]),
          { label: lesson.title },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="blue" size="sm">
          {lesson.type}
        </Badge>
        <h1 className="text-2xl font-bold text-slate-900">{lesson.title}</h1>
      </div>

      {/* VIDEO LESSON */}
      {lesson.type === 'VIDEO' && (() => {
        const externalVideo = parseVideoLink(lesson.externalVideoUrl);

        if (externalVideo) {
          return (
            <Card className="p-0 overflow-hidden">
              {externalVideo.kind === 'direct' && externalVideo.embedUrl ? (
                <video
                  ref={videoRef}
                  src={externalVideo.embedUrl}
                  controls
                  onTimeUpdate={handleTimeUpdate}
                  onPause={handlePause}
                  onEnded={handleEnded}
                  className="w-full bg-black"
                />
              ) : externalVideo.embedUrl ? (
                <div className="relative w-full aspect-video bg-slate-900">
                  <iframe
                    src={externalVideo.embedUrl}
                    title={lesson.title}
                    className="absolute inset-0 h-full w-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              ) : (
                <div className="p-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <Film className="h-5 w-5 text-brandBlue-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">External Video Lesson</p>
                      <p className="text-xs text-slate-500 truncate max-w-md mt-0.5">
                        {externalVideo.originalUrl}
                      </p>
                    </div>
                  </div>
                  <a
                    href={externalVideo.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Button size="sm" variant="primary">
                      <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> Open Video
                    </Button>
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600">
                <span>
                  {externalVideo.label}
                  {externalVideo.kind === 'drive'
                    ? ' — if the player asks for access, open the link below or check Drive sharing.'
                    : ''}
                </span>
                <a
                  href={externalVideo.originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-brandBlue-600 hover:underline"
                >
                  Open original link <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </Card>
          );
        }

        if (lesson.videoUid) {
          return (
            <Card className="p-2">
              <video
                ref={videoRef}
                src={lesson.videoUid}
                controls
                onTimeUpdate={handleTimeUpdate}
                onPause={handlePause}
                onEnded={handleEnded}
                className="w-full rounded-xl"
              />
            </Card>
          );
        }

        return (
          <Card>
            <div className="flex items-start gap-3 text-sm text-slate-600">
              <Film className="h-5 w-5 text-brandBlue-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900">
                  {lesson.videoAsset ? `Video Status: ${lesson.videoAsset.status}` : 'No video link added yet'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {lesson.videoAsset
                    ? 'This video is not ready for streaming yet. Playback unlocks automatically once Cloudflare Stream finishes processing.'
                    : 'Your instructor has not added a video link to this lesson yet.'}
                </p>
              </div>
            </div>
          </Card>
        );
      })()}

      {/* UPLOADED DOCUMENTS & PREVIEW */}
      {(lesson.type === 'DOCUMENT' || resources.length > 0) && (
        <Card
          title="Lesson Documents"
          subtitle="Preview supported files inline or download documents to open locally"
        >
          {resources.length === 0 ? (
            <p className="text-sm text-slate-500">
              No document has been uploaded to this lesson yet.
            </p>
          ) : (
            <div className="space-y-4">
              {resources.map((res) => {
                const ext = (res.fileType || '').toLowerCase();
                const effectiveMode =
                  res.previewMode ??
                  (ext === 'docx'
                    ? 'docx'
                    : ['png', 'jpg', 'jpeg'].includes(ext)
                    ? 'image'
                    : ext === 'pdf' || ext === 'txt'
                    ? 'iframe'
                    : null);

                return (
                  <div
                    key={res.id}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50 border-b border-slate-200">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="h-5 w-5 text-brandTeal-600 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {res.title}
                          </p>
                          <p className="text-xs text-slate-500">
                            {(res.fileType || 'file').toUpperCase()}
                            {res.fileSizeBytes ? ` • ${formatBytes(res.fileSizeBytes)}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {res.previewUrl && (
                          <a href={res.previewUrl} target="_blank" rel="noreferrer">
                            <Button size="sm" variant="outline">
                              <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> Open
                            </Button>
                          </a>
                        )}
                        <a href={res.downloadUrl}>
                          <Button size="sm" variant="primary">
                            <Download className="h-3.5 w-3.5 mr-1.5" /> Download
                          </Button>
                        </a>
                      </div>
                    </div>

                    {effectiveMode === 'iframe' && res.previewUrl && (
                      <iframe
                        src={res.previewUrl}
                        title={res.title}
                        className="w-full h-[560px] bg-slate-100 border-0"
                      />
                    )}
                    {effectiveMode === 'image' && res.previewUrl && (
                      <div className="p-4 flex justify-center bg-slate-50">
                        <img
                          src={res.previewUrl}
                          alt={res.title}
                          className="max-h-[520px] rounded-lg object-contain"
                        />
                      </div>
                    )}
                    {effectiveMode === 'docx' && (
                      <DocxPreview downloadUrl={res.downloadUrl} title={res.title} />
                    )}
                    {!effectiveMode && (
                      <p className="px-4 py-3 text-xs text-slate-500">
                        Inline browser preview isn&apos;t available for{' '}
                        <strong>{(res.fileType || 'this').toUpperCase()}</strong> files. Click{' '}
                        <strong>Download</strong> to open it in Office.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* LINKED QUIZZES */}
      {(lesson.type === 'QUIZ_REF' || linkedQuizzes.length > 0) && (
        <Card title="Linked Quiz">
          {linkedQuizzes.length === 0 ? (
            <p className="text-sm text-slate-500">No published quiz is linked to this lesson yet.</p>
          ) : (
            <div className="space-y-2">
              {linkedQuizzes.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                >
                  <div className="flex items-center gap-2.5">
                    <ClipboardCheck className="h-5 w-5 text-brandGreen-600" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{q.title}</p>
                      {q.maxAttempts ? (
                        <p className="text-xs text-slate-500">Max attempts: {q.maxAttempts}</p>
                      ) : null}
                    </div>
                  </div>
                  <Link to={`/quizzes/${q.id}`}>
                    <Button size="sm" variant="green">
                      Open Quiz
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* LINKED ASSIGNMENTS */}
      {(lesson.type === 'ASSIGNMENT_REF' || linkedAssignments.length > 0) && (
        <Card title="Linked Practical Assignment">
          {linkedAssignments.length === 0 ? (
            <p className="text-sm text-slate-500">
              No published assignment is linked to this lesson yet.
            </p>
          ) : (
            <div className="space-y-2">
              {linkedAssignments.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="h-5 w-5 text-brandBlue-600" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                      <p className="text-xs text-slate-500">
                        {a.practicalType || 'DOCUMENT'}
                        {a.maxScore ? ` • Max ${a.maxScore} pts` : ''}
                      </p>
                    </div>
                  </div>
                  <Link to={`/assignments/${a.id}`}>
                    <Button size="sm" variant="primary">
                      Open Assignment
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* LINKED CODING LABS */}
      {(lesson.type === 'CODE_LAB_REF' || linkedCodingExercises.length > 0) && (
        <Card title="Linked Coding Lab">
          {linkedCodingExercises.length === 0 ? (
            <p className="text-sm text-slate-500">
              No published coding lab is linked to this lesson yet.
            </p>
          ) : (
            <div className="space-y-2">
              {linkedCodingExercises.map((ex) => (
                <div
                  key={ex.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                >
                  <div className="flex items-center gap-2.5">
                    <Code2 className="h-5 w-5 text-brandTeal-600" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{ex.title}</p>
                      {ex.language && (
                        <p className="text-xs text-slate-500 uppercase">{ex.language}</p>
                      )}
                    </div>
                  </div>
                  <Link to={`/coding-labs/${ex.id}`}>
                    <Button size="sm" variant="outline">
                      Open Coding Lab
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TEXT CONTENT / NOTES */}
      {(lesson.type === 'TEXT' || lesson.content || lesson.textContent || lesson.description) && (
        <Card title={lesson.type === 'TEXT' ? undefined : 'Notes & Instructions'}>
          <div className="whitespace-pre-line text-sm text-slate-700 leading-relaxed">
            {lesson.content || lesson.textContent || lesson.description || 'Review lesson material.'}
          </div>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          onClick={() => navigate(lesson.courseId ? `/courses/${lesson.courseId}` : '/dashboard')}
        >
          Back to Course
        </Button>
        <Button
          onClick={handleMarkComplete}
          variant="green"
          isLoading={saving}
          disabled={progress?.status === 'COMPLETED'}
        >
          <CheckCircle2 className="h-4 w-4 mr-1.5" />
          {progress?.status === 'COMPLETED' ? 'Completed' : 'Mark Complete'}
        </Button>
      </div>
    </div>
  );
};
