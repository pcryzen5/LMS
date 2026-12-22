import { Award, BookOpen, CheckCircle, GraduationCap, ShieldAlert } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { Skeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { getGuardianStudentSummary, listGuardianStudents } from '../../services/phase5Api';
import { GuardianStudentListItem, GuardianStudentSummary } from '../../types';

export const GuardianPortalPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const [students, setStudents] = useState<GuardianStudentListItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [summary, setSummary] = useState<GuardianStudentSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadLinkedStudents = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await listGuardianStudents();
      setStudents(data);
      if (data.length > 0) {
        setSelectedStudentId((prev) => prev || data[0].studentId);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load Guardian Portal records'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLinkedStudents();
  }, [loadLinkedStudents]);

  useEffect(() => {
    if (!selectedStudentId) {
      setSummary(null);
      return;
    }
    setIsLoadingSummary(true);
    setSummaryError(null);
    getGuardianStudentSummary(selectedStudentId)
      .then(setSummary)
      .catch((err) => {
        setSummary(null);
        setSummaryError(
          err instanceof Error ? err.message : 'Unable to load student summary'
        );
      })
      .finally(() => setIsLoadingSummary(false));
  }, [selectedStudentId]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError) {
    return (
      <ErrorState
        title="Guardian Portal Unavailable"
        message={loadError}
        onRetry={loadLinkedStudents}
      />
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Parent / Guardian Portal</h1>
        <p className="mt-1 text-sm text-slate-600">
          Verified and consented read-only progress, released grades, and earned certificates for linked students at{' '}
          <span className="font-medium text-slate-900">{activeTenant?.name}</span>.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
        <span>
          Privacy & Consent Enforcement: Only verified, school-consented guardian links appear here. Unreleased quiz
          answers, private assignment submissions, and classmate data are strictly excluded.
        </span>
      </div>

      {students.length === 0 ? (
        <EmptyState
          icon={<GraduationCap className="h-6 w-6 text-slate-500" />}
          title="No verified student links found"
          description="Ask your school administrator to verify your guardian link and record parental consent."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {students.map((st) => {
              const isSelected = st.studentId === selectedStudentId;
              return (
                <button
                  key={st.linkId}
                  type="button"
                  onClick={() => setSelectedStudentId(st.studentId)}
                  className={`text-left rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-brand-600 bg-brand-50/40 ring-2 ring-brand-100'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h2 className="font-semibold text-slate-900">
                        {st.firstName} {st.lastName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {st.gradeName || 'Grade unassigned'} · Relationship: {st.relationship}
                      </p>
                    </div>
                    <Badge variant="green" size="sm">
                      Verified
                    </Badge>
                  </div>
                  <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
                    <span>{st.enrolledCoursesCount} courses</span>
                    <span>{st.certificatesCount} certificates</span>
                  </div>
                </button>
              );
            })}
          </div>

          {isLoadingSummary ? (
            <Skeleton className="h-72 w-full rounded-xl" />
          ) : summaryError ? (
            <ErrorState message={summaryError} />
          ) : summary ? (
            <div className="space-y-6">
              {/* Course Progress */}
              <Card
                title={`Course Progress — ${summary.student.firstName} ${summary.student.lastName}`}
                subtitle={summary.student.gradeName || 'All Grades'}
              >
                {!summary.permissions.canViewProgress ? (
                  <p className="text-sm text-slate-500">
                    Progress visibility is disabled for this guardian link by school policy.
                  </p>
                ) : summary.courseProgress.length === 0 ? (
                  <p className="text-sm text-slate-500">No active course enrollments yet.</p>
                ) : (
                  <div className="space-y-4">
                    {summary.courseProgress.map((cp) => (
                      <div key={cp.courseId} className="rounded-lg border border-slate-100 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2">
                            <BookOpen className="h-4 w-4 text-brand-600" />
                            <span className="font-medium text-slate-900">{cp.courseTitle}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500">
                              {cp.completedLessons} / {cp.totalLessons} lessons
                            </span>
                            <Badge
                              variant={cp.enrollmentStatus === 'COMPLETED' ? 'green' : 'blue'}
                              size="sm"
                            >
                              {cp.enrollmentStatus}
                            </Badge>
                          </div>
                        </div>
                        <ProgressBar percent={cp.progressPercent} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Released Grades */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card
                  title="Released Quiz Results"
                  subtitle="Only teacher-released quiz scores appear here"
                >
                  {!summary.permissions.canViewReleasedGrades ? (
                    <p className="text-sm text-slate-500">
                      Grade visibility is disabled on this guardian link.
                    </p>
                  ) : summary.releasedQuizResults.length === 0 ? (
                    <p className="text-sm text-slate-500">No released quiz results available yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {summary.releasedQuizResults.map((q, idx) => (
                        <div
                          key={`${q.quizTitle}-${q.attemptNumber}-${idx}`}
                          className="flex items-center justify-between border-b border-slate-100 pb-2.5 last:border-none"
                        >
                          <div>
                            <div className="font-medium text-sm text-slate-900">{q.quizTitle}</div>
                            <div className="text-xs text-slate-500">
                              {q.courseTitle} · Attempt #{q.attemptNumber}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-semibold text-sm text-slate-900">
                              {q.scorePercent !== null ? `${q.scorePercent}%` : 'Pending'}
                            </div>
                            {q.passed !== null && (
                              <Badge variant={q.passed ? 'green' : 'red'} size="sm">
                                {q.passed ? 'Passed' : 'Not Passed'}
                              </Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card
                  title="Graded Practical Assignments"
                  subtitle="Scores & feedback released by teachers"
                >
                  {!summary.permissions.canViewReleasedGrades ? (
                    <p className="text-sm text-slate-500">
                      Grade visibility is disabled on this guardian link.
                    </p>
                  ) : summary.releasedAssignmentGrades.length === 0 ? (
                    <p className="text-sm text-slate-500">No graded assignments released yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {summary.releasedAssignmentGrades.map((a, idx) => (
                        <div
                          key={`${a.assignmentTitle}-${idx}`}
                          className="border-b border-slate-100 pb-2.5 last:border-none"
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="font-medium text-sm text-slate-900">
                                {a.assignmentTitle}
                              </div>
                              <div className="text-xs text-slate-500">{a.courseTitle}</div>
                            </div>
                            <span className="font-semibold text-sm text-slate-900">
                              {a.score ?? 0} / {a.maxScore}
                            </span>
                          </div>
                          {a.feedback && (
                            <p className="mt-1 text-xs text-slate-600 bg-slate-50 rounded p-2">
                              Teacher Feedback: {a.feedback}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* Certificates */}
              <Card title="Verified Certificates">
                {!summary.permissions.canViewCertificates ? (
                  <p className="text-sm text-slate-500">
                    Certificate visibility is disabled on this guardian link.
                  </p>
                ) : summary.certificates.length === 0 ? (
                  <p className="text-sm text-slate-500">No certificates issued yet.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {summary.certificates.map((cert) => (
                      <div
                        key={cert.verificationCode}
                        className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/40 p-3"
                      >
                        <div className="flex items-center gap-3">
                          <Award className="h-5 w-5 text-emerald-600" />
                          <div>
                            <div className="font-medium text-sm text-slate-900">
                              {cert.courseTitle}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-1">
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
                              Issued {new Date(cert.issuedAt).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                        <Link
                          to={`/verify-certificate/${cert.verificationCode}`}
                          className="text-xs font-medium text-brand-700 hover:underline"
                        >
                          Verify
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};
