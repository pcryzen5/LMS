import { CheckCircle2, Download, FileText, Lock, Upload } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Breadcrumbs } from '../../components/ui/Breadcrumbs';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  downloadAssignmentAttachment,
  getAssignmentDetail,
  gradeAssignmentSubmission,
  listAssignmentSubmissions,
  submitAssignment,
} from '../../services/assessmentApi';
import { AssignmentItem, AssignmentSubmissionRecord } from '../../types';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export const AssignmentDetailPage: React.FC = () => {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const { activeTenant } = useAuth();
  const { success, error: showError } = useToast();

  const [assignment, setAssignment] = useState<AssignmentItem | null>(null);
  const [submissions, setSubmissions] = useState<AssignmentSubmissionRecord[]>([]);
  const [textResponse, setTextResponse] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [gradeInputs, setGradeInputs] = useState<
    Record<string, { score: string; feedback: string }>
  >({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const role = activeTenant?.role;
  const isStaff = role === 'TEACHER' || role === 'TENANT_ADMIN' || role === 'TENANT_OWNER';

  const loadAssignment = useCallback(async () => {
    if (!assignmentId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getAssignmentDetail(assignmentId);
      setAssignment(data);
      if (data.mySubmission?.textResponse) {
        setTextResponse(data.mySubmission.textResponse);
      }
      if (isStaff) {
        const subs = await listAssignmentSubmissions(assignmentId);
        setSubmissions(subs);
        const initialGrades: Record<string, { score: string; feedback: string }> = {};
        for (const s of subs) {
          initialGrades[s.id] = {
            score: s.score !== null && s.score !== undefined ? String(s.score) : '',
            feedback: s.feedback || '',
          };
        }
        setGradeInputs(initialGrades);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load assignment');
    } finally {
      setLoading(false);
    }
  }, [assignmentId, isStaff]);

  useEffect(() => {
    void loadAssignment();
  }, [loadAssignment]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignmentId || submitting) return;
    setSubmitting(true);
    try {
      let attachmentPayload:
        | { fileName: string; mimeType: string; contentBase64: string }
        | undefined;

      if (selectedFile) {
        const contentBase64 = await readFileAsBase64(selectedFile);
        attachmentPayload = {
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          contentBase64,
        };
      }

      await submitAssignment(assignmentId, {
        textResponse,
        submissionNotes: notes || undefined,
        attachment: attachmentPayload,
      });
      success('Assignment submitted securely');
      setSelectedFile(null);
      await loadAssignment();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGrade = async (submissionId: string) => {
    if (!assignmentId) return;
    const input = gradeInputs[submissionId];
    if (!input) return;
    setSubmitting(true);
    try {
      await gradeAssignmentSubmission(assignmentId, submissionId, {
        score: Number(input.score),
        feedback: input.feedback,
        status: 'GRADED',
      });
      success('Submission graded');
      await loadAssignment();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to save grade');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (submissionId: string, fileName: string) => {
    try {
      await downloadAssignmentAttachment(submissionId, fileName);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Download failed');
    }
  };

  if (loading) return <CardSkeleton />;
  if (errorMsg || !assignment) {
    return (
      <ErrorState
        title="Assignment Unavailable"
        message={errorMsg || 'Assignment not found'}
        onRetry={loadAssignment}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Assessments', href: '/assessments' },
          { label: assignment.title },
        ]}
      />

      <Card>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="blue">{assignment.practicalType}</Badge>
            <Badge variant={assignment.status === 'PUBLISHED' ? 'green' : 'yellow'}>
              {assignment.status}
            </Badge>
            {assignment.grade && <Badge variant="teal">{assignment.grade.name}</Badge>}
            <span className="text-xs text-slate-500">{assignment.course?.title}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{assignment.title}</h1>
          <p className="text-sm text-slate-700">{assignment.description}</p>
          {assignment.instructions && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-line">
              {assignment.instructions}
            </div>
          )}
          <div className="text-xs text-slate-500 flex flex-wrap gap-4 pt-1">
            <span>
              Max Score: <strong>{assignment.maxScore}</strong> (Pass: {assignment.passingScore})
            </span>
            {assignment.dueDate && (
              <span>Due: {new Date(assignment.dueDate).toLocaleString()}</span>
            )}
            <span>Allowed Files: {assignment.allowedFileTypes.join(', ')}</span>
          </div>
        </div>
      </Card>

      {/* Student Submission Panel */}
      {!isStaff && (
        <Card title="Your Submission">
          {assignment.mySubmission && (
            <div className="mb-5 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-brandGreen-600" />
                  <span className="text-sm font-semibold text-slate-900">
                    Status: {assignment.mySubmission.status}
                  </span>
                  {assignment.mySubmission.isLate && (
                    <Badge variant="yellow" size="sm">Late</Badge>
                  )}
                </div>
                {assignment.mySubmission.score !== null &&
                  assignment.mySubmission.score !== undefined && (
                    <Badge variant="green">
                      Score: {assignment.mySubmission.score}/{assignment.maxScore}
                    </Badge>
                  )}
              </div>
              {assignment.mySubmission.feedback && (
                <p className="text-xs text-slate-700">
                  <strong>Teacher Feedback:</strong> {assignment.mySubmission.feedback}
                </p>
              )}
              {assignment.mySubmission.hasAttachment && assignment.mySubmission.attachmentFileName && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    handleDownload(
                      assignment.mySubmission!.id,
                      assignment.mySubmission!.attachmentFileName!
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download {assignment.mySubmission.attachmentFileName}
                </Button>
              )}
            </div>
          )}

          {!assignment.mySubmission || assignment.allowResubmission ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Written / Practical Summary
                </label>
                <textarea
                  rows={5}
                  value={textResponse}
                  onChange={(e) => setTextResponse(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Enter your solution notes, document summary, or spreadsheet formulas..."
                />
              </div>
              <Input
                label="Submission Notes (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any notes for your teacher..."
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Private File Attachment (max 5 MB; stored outside public web roots)
                </label>
                <input
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />
              </div>
              <Button type="submit" isLoading={submitting}>
                <Upload className="h-4 w-4 mr-1.5" />
                {assignment.mySubmission ? 'Resubmit Assignment' : 'Submit Assignment'}
              </Button>
            </form>
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Lock className="h-4 w-4" /> Resubmission is disabled for this assignment.
            </div>
          )}
        </Card>
      )}

      {/* Teacher Review & Grading Panel */}
      {isStaff && (
        <Card title="Student Submissions & Grading">
          {submissions.length === 0 ? (
            <p className="text-sm text-slate-500">No student submissions received yet.</p>
          ) : (
            <div className="space-y-4">
              {submissions.map((sub) => {
                const gradeState = gradeInputs[sub.id] || { score: '', feedback: '' };
                return (
                  <div
                    key={sub.id}
                    className="p-4 rounded-xl border border-slate-200 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {sub.user
                            ? `${sub.user.firstName} ${sub.user.lastName} (${sub.user.email})`
                            : sub.userId}
                        </p>
                        <p className="text-xs text-slate-500">
                          Submitted {new Date(sub.submittedAt).toLocaleString()} • Count:{' '}
                          {sub.submissionCount}
                        </p>
                      </div>
                      <Badge variant={sub.status === 'GRADED' ? 'green' : 'blue'}>
                        {sub.status}
                      </Badge>
                    </div>

                    {sub.textResponse && (
                      <div className="p-3 rounded-lg bg-slate-50 text-xs text-slate-700 whitespace-pre-wrap">
                        {sub.textResponse}
                      </div>
                    )}

                    {sub.hasAttachment && sub.attachmentFileName && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownload(sub.id, sub.attachmentFileName!)}
                      >
                        <FileText className="h-3.5 w-3.5 mr-1.5" /> Download{' '}
                        {sub.attachmentFileName}
                      </Button>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                      <Input
                        label={`Score (0-${assignment.maxScore})`}
                        type="number"
                        min={0}
                        max={assignment.maxScore}
                        value={gradeState.score}
                        onChange={(e) =>
                          setGradeInputs((prev) => ({
                            ...prev,
                            [sub.id]: { ...gradeState, score: e.target.value },
                          }))
                        }
                      />
                      <div className="sm:col-span-2 flex items-end gap-2">
                        <Input
                          label="Teacher Feedback"
                          value={gradeState.feedback}
                          onChange={(e) =>
                            setGradeInputs((prev) => ({
                              ...prev,
                              [sub.id]: { ...gradeState, feedback: e.target.value },
                            }))
                          }
                          placeholder="Provide constructive feedback..."
                        />
                        <Button
                          size="md"
                          variant="green"
                          onClick={() => handleGrade(sub.id)}
                          isLoading={submitting}
                        >
                          Save Grade
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
