import {
  ClipboardCheck,
  Code2,
  FileText,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  createAssignment,
  createCodingExercise,
  createQuiz,
  listAssignments,
  listCodingExercises,
  listQuizzes,
} from '../../services/assessmentApi';
import { CourseSummary, listCourses } from '../../services/learningApi';
import {
  AssignmentItem,
  CodingExerciseItem,
  CodingSandboxStatus,
  QuizSummary,
} from '../../types';

export const AssessmentsPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [activeTab, setActiveTab] = useState('quizzes');
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [codingLabs, setCodingLabs] = useState<CodingExerciseItem[]>([]);
  const [sandboxStatus, setSandboxStatus] = useState<CodingSandboxStatus | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Authoring modals for teachers/admins
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [codingModalOpen, setCodingModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form states
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [quizTitle, setQuizTitle] = useState('');
  const [quizTimeLimit, setQuizTimeLimit] = useState('15');
  const [quizMaxAttempts, setQuizMaxAttempts] = useState('2');
  const [quizPassPercent, setQuizPassPercent] = useState('60');

  const [assignTitle, setAssignTitle] = useState('');
  const [assignDesc, setAssignDesc] = useState('');
  const [assignType, setAssignType] = useState<'DOCUMENT' | 'SPREADSHEET' | 'PRESENTATION' | 'PROJECT'>('DOCUMENT');

  const [codeTitle, setCodeTitle] = useState('');
  const [codeDesc, setCodeDesc] = useState('');
  const [codeLang, setCodeLang] = useState<'python' | 'javascript' | 'scratch_pseudocode'>('python');
  const [codeStarter, setCodeStarter] = useState('print("Hello LearnSphere")');

  const role = activeTenant?.role;
  const isStaff = role === 'TEACHER' || role === 'TENANT_ADMIN' || role === 'TENANT_OWNER';

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [quizData, assignmentData, codingResp, courseList] = await Promise.all([
        listQuizzes(),
        listAssignments(),
        listCodingExercises(),
        listCourses(activeTenant.id),
      ]);
      setQuizzes(quizData);
      setAssignments(assignmentData);
      setCodingLabs(codingResp.exercises);
      setSandboxStatus(codingResp.sandboxStatus);
      setCourses(courseList);
      if (courseList.length > 0 && !selectedCourseId) {
        setSelectedCourseId(courseList[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load assessments');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, selectedCourseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setSubmitting(true);
    try {
      await createQuiz({
        courseId: selectedCourseId,
        title: quizTitle,
        timeLimitMinutes: quizTimeLimit ? Number(quizTimeLimit) : null,
        maxAttempts: Number(quizMaxAttempts) || 1,
        passingScorePercent: Number(quizPassPercent) || 60,
        status: 'DRAFT',
      });
      success('Draft quiz created. Open it to add questions and publish.');
      setQuizModalOpen(false);
      setQuizTitle('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create quiz');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setSubmitting(true);
    try {
      await createAssignment({
        courseId: selectedCourseId,
        title: assignTitle,
        description: assignDesc,
        practicalType: assignType,
        maxScore: 100,
        passingScore: 50,
        status: 'PUBLISHED',
      });
      success('Practical assignment created and published.');
      setAssignmentModalOpen(false);
      setAssignTitle('');
      setAssignDesc('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create assignment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCodingLab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setSubmitting(true);
    try {
      await createCodingExercise({
        courseId: selectedCourseId,
        title: codeTitle,
        description: codeDesc,
        language: codeLang,
        starterCode: codeStarter,
        testCases: [
          { id: 'tc-1', input: '', expectedOutput: 'Hello LearnSphere', isHidden: false, points: 100 },
        ],
        status: 'PUBLISHED',
      });
      success('Coding lab created.');
      setCodingModalOpen(false);
      setCodeTitle('');
      setCodeDesc('');
      await loadData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create coding lab');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<ClipboardCheck className="h-8 w-8" />}
        title="No Active Organization"
        description="Select an organization from the sidebar to view quizzes, assignments, and coding labs."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Assessments & Practical Labs</h1>
          <p className="text-sm text-slate-500 mt-1">
            Scoped strictly to {activeTenant.name} and your authorized grade level.
          </p>
        </div>

        {isStaff && courses.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setQuizModalOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> New Quiz
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAssignmentModalOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> New Assignment
            </Button>
            <Button size="sm" variant="outline" onClick={() => setCodingModalOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> New Coding Lab
            </Button>
          </div>
        )}
      </div>

      <Tabs
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={[
          {
            id: 'quizzes',
            label: 'Quizzes',
            icon: <ClipboardCheck className="h-4 w-4" />,
            count: quizzes.length,
          },
          {
            id: 'assignments',
            label: 'Practical Assignments',
            icon: <FileText className="h-4 w-4" />,
            count: assignments.length,
          },
          {
            id: 'coding',
            label: 'Coding Labs',
            icon: <Code2 className="h-4 w-4" />,
            count: codingLabs.length,
          },
        ]}
      />

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}

      {!loading && errorMsg && (
        <ErrorState message={errorMsg} onRetry={loadData} />
      )}

      {!loading && !errorMsg && activeTab === 'quizzes' && (
        quizzes.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-8 w-8" />}
            title="No Quizzes Available"
            description="No published quizzes match your course and grade level yet."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {quizzes.map((q) => (
              <Card key={q.id} variant="interactive" className="flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={q.status === 'PUBLISHED' ? 'green' : 'yellow'}>
                      {q.status}
                    </Badge>
                    {q.grade && <Badge variant="blue">{q.grade.name}</Badge>}
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900">{q.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{q.course?.title}</p>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">
                    {q.description || 'Server-graded assessment.'}
                  </p>
                  <div className="text-xs text-slate-500 space-y-1">
                    <div>
                      Questions: <strong>{q.questionCount}</strong> • Pass:{' '}
                      <strong>{q.passingScorePercent}%</strong>
                    </div>
                    <div>
                      Attempts: <strong>{q.myAttemptCount}</strong> / {q.maxAttempts}
                      {q.myPassed && (
                        <span className="ml-2 text-brandGreen-600 font-semibold">• Passed</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="pt-4 mt-4 border-t border-slate-100">
                  <Link to={`/quizzes/${q.id}`}>
                    <Button size="sm" className="w-full">
                      {isStaff ? 'Manage & Grade' : 'Open Quiz'}
                    </Button>
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      {!loading && !errorMsg && activeTab === 'assignments' && (
        assignments.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-8 w-8" />}
            title="No Practical Assignments Available"
            description="No assignments are published for your grade level yet."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {assignments.map((a) => (
              <Card key={a.id} variant="interactive" className="flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="blue">{a.practicalType}</Badge>
                    <Badge variant={a.status === 'PUBLISHED' ? 'green' : 'yellow'}>
                      {a.status}
                    </Badge>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900">{a.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{a.course?.title}</p>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">{a.description}</p>
                  <div className="text-xs text-slate-500 space-y-1">
                    <div>
                      Max Score: <strong>{a.maxScore}</strong> (Pass: {a.passingScore})
                    </div>
                    {a.mySubmission && (
                      <div>
                        Your Status: <strong>{a.mySubmission.status}</strong>
                        {a.mySubmission.score !== null && a.mySubmission.score !== undefined && (
                          <span> ({a.mySubmission.score}/{a.maxScore})</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="pt-4 mt-4 border-t border-slate-100">
                  <Link to={`/assignments/${a.id}`}>
                    <Button size="sm" className="w-full">
                      {isStaff ? 'Review Submissions' : 'Open Assignment'}
                    </Button>
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      {!loading && !errorMsg && activeTab === 'coding' && (
        <div className="space-y-4">
          {sandboxStatus && !sandboxStatus.executionEnabled && (
            <div className="flex items-start gap-3 p-4 rounded-xl border border-brandTeal-200 bg-brandTeal-50/70 text-ink-primary text-sm">
              <ShieldAlert className="h-5 w-5 text-brandTeal-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Python Browser Sandbox Enabled (Pyodide WebAssembly)
                </p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Python labs run safely inside an isolated Web Worker in the student&apos;s browser
                  (practice runs only; zero server/VPS load). Server-side grading remains disabled
                  until an external isolated runner is configured.
                </p>
              </div>
            </div>
          )}

          {codingLabs.length === 0 ? (
            <EmptyState
              icon={<Code2 className="h-8 w-8" />}
              title="No Coding Labs Available"
              description="No coding exercises are published for your grade level yet."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {codingLabs.map((ex) => (
                <Card key={ex.id} variant="interactive" className="flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="teal">{ex.language}</Badge>
                      <Badge variant={ex.status === 'PUBLISHED' ? 'green' : 'yellow'}>
                        {ex.status}
                      </Badge>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900">{ex.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{ex.course?.title}</p>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">{ex.description}</p>
                  </div>
                  <div className="pt-4 mt-4 border-t border-slate-100">
                    <Link to={`/coding-labs/${ex.id}`}>
                      <Button size="sm" className="w-full">Open Coding Lab</Button>
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Teacher Modal: New Quiz */}
      <Modal isOpen={quizModalOpen} onClose={() => setQuizModalOpen(false)} title="Create Quiz">
        <form onSubmit={handleCreateQuiz} className="space-y-4">
          <Select
            label="Course"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            options={courses.map((c) => ({ value: c.id, label: c.title }))}
          />
          <Input
            label="Quiz Title"
            required
            value={quizTitle}
            onChange={(e) => setQuizTitle(e.target.value)}
            placeholder="e.g., Chapter 2 Review Quiz"
          />
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Time (min)"
              type="number"
              min={1}
              value={quizTimeLimit}
              onChange={(e) => setQuizTimeLimit(e.target.value)}
            />
            <Input
              label="Max Attempts"
              type="number"
              min={1}
              value={quizMaxAttempts}
              onChange={(e) => setQuizMaxAttempts(e.target.value)}
            />
            <Input
              label="Pass %"
              type="number"
              min={0}
              max={100}
              value={quizPassPercent}
              onChange={(e) => setQuizPassPercent(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setQuizModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>Create Draft Quiz</Button>
          </div>
        </form>
      </Modal>

      {/* Teacher Modal: New Assignment */}
      <Modal
        isOpen={assignmentModalOpen}
        onClose={() => setAssignmentModalOpen(false)}
        title="Create Practical Assignment"
      >
        <form onSubmit={handleCreateAssignment} className="space-y-4">
          <Select
            label="Course"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            options={courses.map((c) => ({ value: c.id, label: c.title }))}
          />
          <Select
            label="Practical Format"
            value={assignType}
            onChange={(e) => setAssignType(e.target.value as typeof assignType)}
            options={[
              { value: 'DOCUMENT', label: 'Document Lab' },
              { value: 'SPREADSHEET', label: 'Spreadsheet Lab' },
              { value: 'PRESENTATION', label: 'Presentation Lab' },
              { value: 'PROJECT', label: 'Multi-Tool Project' },
            ]}
          />
          <Input
            label="Title"
            required
            value={assignTitle}
            onChange={(e) => setAssignTitle(e.target.value)}
            placeholder="e.g., Healthy Food Spreadsheet Chart"
          />
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <textarea
              required
              rows={3}
              value={assignDesc}
              onChange={(e) => setAssignDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Describe the practical task and deliverable expectations..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssignmentModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>Publish Assignment</Button>
          </div>
        </form>
      </Modal>

      {/* Teacher Modal: New Coding Lab */}
      <Modal
        isOpen={codingModalOpen}
        onClose={() => setCodingModalOpen(false)}
        title="Create Coding Lab Exercise"
      >
        <form onSubmit={handleCreateCodingLab} className="space-y-4">
          <Select
            label="Course"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            options={courses.map((c) => ({ value: c.id, label: c.title }))}
          />
          <Select
            label="Language"
            value={codeLang}
            onChange={(e) => setCodeLang(e.target.value as typeof codeLang)}
            options={[
              { value: 'python', label: 'Python' },
              { value: 'javascript', label: 'JavaScript' },
              { value: 'scratch_pseudocode', label: 'Scratch Pseudocode' },
            ]}
          />
          <Input
            label="Exercise Title"
            required
            value={codeTitle}
            onChange={(e) => setCodeTitle(e.target.value)}
            placeholder="e.g., Repeat Greeting Loop"
          />
          <div>
            <label
              htmlFor="coding-lab-description"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Description
            </label>
            <textarea
              id="coding-lab-description"
              required
              rows={4}
              value={codeDesc}
              onChange={(e) => setCodeDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm resize-y focus:border-brandTeal-500 focus:outline-none focus:ring-2 focus:ring-brandTeal-500/20"
              placeholder="Explain what the learner should code, including examples and expected output..."
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Starter Code</label>
            <textarea
              rows={4}
              value={codeStarter}
              onChange={(e) => setCodeStarter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCodingModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>Publish Coding Lab</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
