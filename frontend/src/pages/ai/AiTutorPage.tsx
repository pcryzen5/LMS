import { AlertTriangle, Bot, MessageSquarePlus, Send, Sparkles, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { CourseSummary, getCourseDetail, listCourses } from '../../services/learningApi';
import {
  chatWithAiTutor,
  deleteAiConversation,
  getAiConversation,
  getAiTutorStatus,
  listAiConversations,
} from '../../services/phase5Api';
import { AiConversationRecord, AiTutorStatusResponse } from '../../types';

export const AiTutorPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { error: showError, success } = useToast();

  const [status, setStatus] = useState<AiTutorStatusResponse | null>(null);
  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<AiConversationRecord | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [courseLessons, setCourseLessons] = useState<Array<{ id: string; title: string }>>([]);

  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [promptText, setPromptText] = useState('');
  const [chatErrorBanner, setChatErrorBanner] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    if (!activeTenant) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [statusData, convs, courseList] = await Promise.all([
        getAiTutorStatus(),
        listAiConversations(),
        listCourses(activeTenant.id).catch(() => []),
      ]);
      setStatus(statusData);
      setConversations(convs);
      setCourses(courseList);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load AI Tutor');
    } finally {
      setIsLoading(false);
    }
  }, [activeTenant]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseLessons([]);
      setSelectedLessonId('');
      return;
    }
    getCourseDetail(selectedCourseId)
      .then((detail) => {
        const flattened = detail.sections.flatMap((s) =>
          s.lessons.map((l) => ({ id: l.id, title: l.title }))
        );
        setCourseLessons(flattened);
      })
      .catch(() => setCourseLessons([]));
  }, [selectedCourseId]);

  const handleSelectConversation = async (conversationId: string) => {
    setChatErrorBanner(null);
    try {
      const detail = await getAiConversation(conversationId);
      setSelectedConversation(detail);
      setSelectedCourseId(detail.courseId || '');
      setSelectedLessonId(detail.lessonId || '');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to load conversation');
    }
  };

  const handleNewChat = () => {
    setSelectedConversation(null);
    setChatErrorBanner(null);
  };

  const handleDeleteConversation = async (conversationId: string) => {
    try {
      await deleteAiConversation(conversationId);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (selectedConversation?.id === conversationId) {
        setSelectedConversation(null);
      }
      success('Conversation deleted');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete conversation');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim()) return;
    setChatErrorBanner(null);
    setIsSending(true);
    try {
      const res = await chatWithAiTutor({
        message: promptText.trim(),
        courseId: selectedConversation?.courseId || selectedCourseId || undefined,
        lessonId: selectedConversation?.lessonId || selectedLessonId || undefined,
        conversationId: selectedConversation?.id,
      });
      setPromptText('');
      const [refreshedConv, refreshedConvs, refreshedStatus] = await Promise.all([
        getAiConversation(res.conversationId),
        listAiConversations(),
        getAiTutorStatus(),
      ]);
      setSelectedConversation(refreshedConv);
      setConversations(refreshedConvs);
      setStatus(refreshedStatus);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Tutor request failed';
      setChatErrorBanner(msg);
      showError(msg);
      getAiTutorStatus().then(setStatus).catch(() => {});
    } finally {
      setIsSending(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError || !status) {
    return (
      <ErrorState
        title="AI Tutor Unavailable"
        message={loadError || 'Unable to load AI Tutor status.'}
        onRetry={loadInitial}
      />
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">AI Study Tutor</h1>
          <p className="mt-1 text-sm text-slate-600">
            Tenant-scoped study assistant with daily usage quotas and grade-gated lesson context.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status.configured ? 'green' : 'yellow'}>
            Provider: {status.provider} {status.model ? `(${status.model})` : '(Unconfigured)'}
          </Badge>
          <Badge variant="gray">
            Your Quota Today: {status.quota.userUsedToday} / {status.quota.dailyUserLimit}
          </Badge>
        </div>
      </div>

      {!status.enabledForTenant && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
          <span>
            AI Tutor is currently disabled in organization settings for <strong>{activeTenant?.name}</strong>. An
            organization admin can enable it in Organization Settings.
          </span>
        </div>
      )}

      {!status.configured && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-semibold">AI Provider Not Configured</p>
            <p className="mt-0.5 text-xs text-amber-800">
              {status.statusMessage} No live LLM API key is set on the backend (`AI_PROVIDER=unconfigured`), so AI Tutor
              requests return an honest <code>503 AI_PROVIDER_UNCONFIGURED</code> notice without fabricated AI
              responses or synthetic token counts.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Conversation Sidebar */}
        <Card
          className="bg-white"
          title="Study Sessions"
          action={
            <Button size="sm" variant="outline" onClick={handleNewChat}>
              <MessageSquarePlus className="mr-1 h-4 w-4" /> New
            </Button>
          }
        >
          {conversations.length === 0 ? (
            <EmptyState
              icon={<Bot className="h-6 w-6 text-slate-500" />}
              title="No chats yet"
              description="Start a study conversation grounded in one of your enrolled courses."
            />
          ) : (
            <div className="space-y-2">
              {conversations.map((conv) => {
                const isSelected = selectedConversation?.id === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`flex items-center justify-between rounded-lg border p-2.5 text-sm transition-colors ${
                      isSelected
                        ? 'border-brand-500 bg-brand-50/50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectConversation(conv.id)}
                      className="flex-1 text-left pr-2 min-w-0"
                    >
                      <div className="font-medium text-slate-900 truncate">{conv.title}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {conv.course?.title || 'General Study'} · {conv._count?.messages ?? 0} messages
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(conv.id)}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Main Chat Area */}
        <div className="lg:col-span-2">
          <Card title={selectedConversation ? selectedConversation.title : 'New Study Session'}>
            <div className="space-y-4">
              {/* Context Pickers (locked when continuing an existing conversation) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label="Course Context (optional)"
                  disabled={Boolean(selectedConversation)}
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  options={[
                    { value: '', label: 'General Study (No specific course)' },
                    ...courses.map((c) => ({ value: c.id, label: c.title })),
                  ]}
                />
                <Select
                  label="Lesson Context (optional)"
                  disabled={Boolean(selectedConversation) || !selectedCourseId}
                  value={selectedLessonId}
                  onChange={(e) => setSelectedLessonId(e.target.value)}
                  options={[
                    { value: '', label: 'Course-level context' },
                    ...courseLessons.map((l) => ({ value: l.id, label: l.title })),
                  ]}
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-brand-600 shrink-0" />
                <span>
                  Guardrail active: Answer keys and private submissions are never passed to the AI Tutor context. All
                  responses are AI-generated study guidance.
                </span>
              </div>

              {/* Message History */}
              <div className="min-h-[260px] max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3">
                {!selectedConversation?.messages || selectedConversation.messages.length === 0 ? (
                  <div className="flex h-48 items-center justify-center text-center text-sm text-slate-500">
                    Ask a concept question about your course or lesson to begin.
                  </div>
                ) : (
                  selectedConversation.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-xl px-4 py-3 text-sm ${
                        msg.role === 'USER'
                          ? 'ml-8 bg-brand-600 text-white'
                          : 'mr-8 border border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1 text-[11px] opacity-80">
                        <span className="font-semibold">
                          {msg.role === 'USER' ? 'You' : 'AI Tutor (AI-Generated Guidance)'}
                        </span>
                        <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                      </div>
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    </div>
                  ))
                )}
              </div>

              {chatErrorBanner && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                >
                  {chatErrorBanner}
                </div>
              )}

              <form onSubmit={handleSendMessage} className="flex gap-2">
                <label htmlFor="ai-tutor-prompt" className="sr-only">
                  Ask the AI Study Tutor
                </label>
                <input
                  id="ai-tutor-prompt"
                  type="text"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  disabled={!status.enabledForTenant || isSending}
                  placeholder={
                    status.configured
                      ? 'Ask a study question (e.g., explain how Scratch loops work)...'
                      : 'AI provider unconfigured — sending tests the unconfigured error state'
                  }
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100"
                />
                <Button
                  type="submit"
                  disabled={!status.enabledForTenant || !promptText.trim()}
                  isLoading={isSending}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  Send
                </Button>
              </form>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
