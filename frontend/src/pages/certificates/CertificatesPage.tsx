import { Award, ExternalLink, GraduationCap, Users } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { listMyCertificates, listTenantCertificates } from '../../services/assessmentApi';
import { CertificateRecord } from '../../types';

export const CertificatesPage: React.FC = () => {
  const { activeTenant } = useAuth();
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const role = activeTenant?.role;
  const isStaff = role === 'TEACHER' || role === 'TENANT_ADMIN' || role === 'TENANT_OWNER';

  const loadCertificates = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = isStaff ? await listTenantCertificates() : await listMyCertificates();
      setCertificates(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load certificates');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, isStaff]);

  useEffect(() => {
    void loadCertificates();
  }, [loadCertificates]);

  const staffStats = useMemo(() => {
    const issued = certificates.filter((c) => c.status === 'ISSUED');
    const uniqueStudents = new Set(issued.map((c) => c.userId)).size;
    const byCourseMap = new Map<string, { courseId: string; courseTitle: string; count: number }>();
    for (const cert of issued) {
      const existing = byCourseMap.get(cert.courseId);
      if (existing) {
        existing.count += 1;
      } else {
        byCourseMap.set(cert.courseId, {
          courseId: cert.courseId,
          courseTitle: cert.course?.title || cert.courseTitle,
          count: 1,
        });
      }
    }
    return {
      totalIssued: issued.length,
      uniqueStudents,
      coursesCount: byCourseMap.size,
      byCourse: Array.from(byCourseMap.values()).sort((a, b) => b.count - a.count),
    };
  }, [certificates]);

  if (!activeTenant) {
    return (
      <EmptyState
        icon={<Award className="h-8 w-8" />}
        title="No Active Organization"
        description="Select an organization from the sidebar to view certificates."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isStaff ? 'Student Certificates' : 'Earned Certificates'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isStaff
              ? role === 'TEACHER'
                ? 'Issued certificates earned by students in your assigned courses.'
                : 'Issued certificates earned by students across this organization.'
              : 'Issued upon verified server-side completion of lessons, quizzes, and assignments.'}
          </p>
        </div>
        <Link to="/verify-certificate">
          <Button variant="outline" size="sm">
            <ExternalLink className="h-4 w-4 mr-1.5" /> Verify a Certificate Code
          </Button>
        </Link>
      </div>

      {/* Staff Summary Stats */}
      {isStaff && !loading && !errorMsg && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                  Students Earned Certificate
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">
                  {staffStats.uniqueStudents}
                </p>
              </div>
              <div className="rounded-xl bg-brandGreen-50/90 border border-brandGreen-200/70 p-2.5 text-brandGreen-600">
                <Users className="h-5 w-5" />
              </div>
            </div>
          </Card>
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                  Total Issued Certificates
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">
                  {staffStats.totalIssued}
                </p>
              </div>
              <div className="rounded-xl bg-brandBlue-50/90 border border-brandBlue-200/70 p-2.5 text-brandBlue-600">
                <Award className="h-5 w-5" />
              </div>
            </div>
          </Card>
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                  Courses with Certificates
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-ink-primary tabular-nums">
                  {staffStats.coursesCount}
                </p>
              </div>
              <div className="rounded-xl bg-brandTeal-50/90 border border-brandTeal-200/70 p-2.5 text-brandTeal-600">
                <GraduationCap className="h-5 w-5" />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Per-Course Breakdown for Staff */}
      {isStaff && !loading && !errorMsg && staffStats.byCourse.length > 0 && (
        <Card title="Earned Count by Course">
          <div className="flex flex-wrap gap-2">
            {staffStats.byCourse.map((row) => (
              <Link key={row.courseId} to={`/courses/${row.courseId}`}>
                <Badge variant="teal" size="md">
                  {row.courseTitle}: {row.count} student{row.count === 1 ? '' : 's'}
                </Badge>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}

      {!loading && errorMsg && <ErrorState message={errorMsg} onRetry={loadCertificates} />}

      {!loading && !errorMsg && certificates.length === 0 && (
        <EmptyState
          icon={<Award className="h-8 w-8" />}
          title={isStaff ? 'No Student Certificates Earned Yet' : 'No Certificates Earned Yet'}
          description={
            isStaff
              ? 'Once students complete all published lessons, quizzes, and assignments and claim their certificate, they will appear here.'
              : 'Complete all required lessons, quizzes, and practical assignments in an enrolled course to claim your certificate.'
          }
          actionLabel={isStaff ? undefined : 'Browse Courses'}
          onAction={
            isStaff
              ? undefined
              : () => {
                  window.location.href = '/catalog';
                }
          }
        />
      )}

      {!loading && !errorMsg && certificates.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {certificates.map((cert) => (
            <Card key={cert.id} variant="interactive" className="border-brandGreen-200/80">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-brandGreen-700">
                    <Award className="h-5 w-5" />
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      {cert.organizationName}
                    </span>
                  </div>
                  <Badge variant={cert.status === 'ISSUED' ? 'green' : 'red'}>
                    {cert.status}
                  </Badge>
                </div>
                <h3 className="text-lg font-bold text-slate-900">{cert.courseTitle}</h3>
                <p className="text-sm text-slate-700">
                  Awarded to: <strong>{cert.recipientName}</strong>
                  {isStaff && cert.user?.email && (
                    <span className="text-xs text-slate-500 ml-1">({cert.user.email})</span>
                  )}
                </p>
                <div className="text-xs text-slate-500 space-y-1">
                  <div>
                    Verification Code:{' '}
                    <code className="font-mono font-semibold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">
                      {cert.verificationCode}
                    </code>
                  </div>
                  <div>Issued: {new Date(cert.issuedAt).toLocaleDateString()}</div>
                </div>
                <div className="pt-3 border-t border-slate-100 flex gap-2">
                  <Link to={`/verify-certificate/${cert.verificationCode}`}>
                    <Button size="sm" variant="outline">
                      Open Public Verification
                    </Button>
                  </Link>
                  <Link to={`/courses/${cert.courseId}`}>
                    <Button size="sm" variant="ghost">View Course</Button>
                  </Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
