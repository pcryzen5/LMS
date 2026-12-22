import { Award, CheckCircle2, Search, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { verifyCertificatePublic } from '../../services/assessmentApi';
import { PublicCertificateVerification } from '../../types';

export const CertificateVerifyPage: React.FC = () => {
  const { code } = useParams<{ code?: string }>();
  const navigate = useNavigate();

  const [inputCode, setInputCode] = useState(code || '');
  const [result, setResult] = useState<PublicCertificateVerification | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const runLookup = useCallback(async (targetCode: string) => {
    const trimmed = targetCode.trim();
    if (!trimmed) return;
    setLoading(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const data = await verifyCertificatePublic(trimmed);
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Certificate verification code not found');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (code) {
      setInputCode(code);
      void runLookup(code);
    }
  }, [code, runLookup]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputCode.trim().toUpperCase();
    if (!trimmed) return;
    navigate(`/verify-certificate/${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="max-w-xl mx-auto py-12 px-4 space-y-6 animate-fade-in">
      <div className="text-center space-y-2">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[image:var(--gradient-brand-soft)] border border-brandTeal-200/70 text-brandBlue-600 mx-auto shadow-glass-sm">
          <Award className="h-6 w-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-ink-primary">Certificate Verification</h1>
        <p className="text-sm text-ink-secondary">
          Enter a LearnSphere certificate code to verify authenticity without exposing private
          learner data.
        </p>
      </div>

      <Card variant="elevated">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <Input
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="e.g., CERT-1A2B-3C4D-5E6F"
            aria-label="Certificate verification code"
          />
          <Button type="submit" variant="gradient" isLoading={loading}>
            <Search className="h-4 w-4 mr-1.5" /> Verify
          </Button>
        </form>
      </Card>

      {errorMsg && (
        <Card className="bg-red-50/85 border-red-200/80">
          <div className="flex items-center gap-3 text-red-800 text-sm">
            <XCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        </Card>
      )}

      {result && (
        <Card
          className={result.valid ? 'border-brandGreen-300/80' : 'border-red-300/80'}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {result.valid ? (
                  <CheckCircle2 className="h-6 w-6 text-brandGreen-600" />
                ) : (
                  <XCircle className="h-6 w-6 text-red-600" />
                )}
                <span className="font-display font-bold text-ink-primary">
                  {result.valid ? 'Verified Authentic Certificate' : 'Revoked Certificate'}
                </span>
              </div>
              <Badge variant={result.valid ? 'green' : 'red'}>{result.status}</Badge>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-[var(--glass-border)]">
              <div>
                <dt className="text-xs text-ink-muted">Recipient</dt>
                <dd className="font-semibold text-ink-primary">{result.recipientName}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Issuing Organization</dt>
                <dd className="font-semibold text-ink-primary">{result.organizationName}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-ink-muted">Course Completed</dt>
                <dd className="font-semibold text-ink-primary">{result.courseTitle}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Verification Code</dt>
                <dd className="font-mono text-xs font-semibold text-ink-secondary">
                  {result.verificationCode}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Issued Date</dt>
                <dd className="text-ink-primary">
                  {new Date(result.issuedAt).toLocaleDateString()}
                </dd>
              </div>
            </dl>
          </div>
        </Card>
      )}
    </div>
  );
};
