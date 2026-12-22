import { AlertCircle, Loader2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface DocxPreviewProps {
  downloadUrl: string;
  title: string;
}

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'a',
  'img',
  'span',
  'div',
];

const ALLOWED_ATTR = ['href', 'title', 'src', 'alt', 'colspan', 'rowspan', 'target', 'rel'];

const SAFE_URI_REGEXP =
  /^(?:https?:\/\/|mailto:|data:image\/(?:png|jpeg|jpg|gif|webp);base64,)/i;

export const DocxPreview: React.FC<DocxPreviewProps> = ({ downloadUrl, title }) => {
  const [html, setHtml] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadAndRender() {
      setLoading(true);
      setErrorMsg(null);
      setHtml(null);
      setWarnings(0);

      try {
        const response = await fetch(downloadUrl, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Could not load document (HTTP ${response.status})`);
        }
        const arrayBuffer = await response.arrayBuffer();

        const [mammothMod, domPurifyMod] = await Promise.all([
          import('mammoth'),
          import('dompurify'),
        ]);
        const mammoth = mammothMod.default ?? mammothMod;
        const DOMPurify = domPurifyMod.default ?? domPurifyMod;

        const result = await mammoth.convertToHtml({ arrayBuffer });
        if (cancelled) return;

        DOMPurify.addHook('afterSanitizeAttributes', (node) => {
          if (node.tagName === 'A') {
            node.setAttribute('target', '_blank');
            node.setAttribute('rel', 'noopener noreferrer');
          }
        });

        const cleanHtml = DOMPurify.sanitize(result.value, {
          ALLOWED_TAGS,
          ALLOWED_ATTR,
          ALLOWED_URI_REGEXP: SAFE_URI_REGEXP,
          FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg'],
        });

        DOMPurify.removeAllHooks();

        if (!cancelled) {
          setHtml(cleanHtml);
          setWarnings(result.messages?.length ?? 0);
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to preview this Word document. Please download it instead.'
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadAndRender();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [downloadUrl]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 bg-slate-50/70">
        <Loader2 className="h-4 w-4 animate-spin text-brandTeal-600" />
        Rendering Word document preview...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="flex items-start gap-2 px-4 py-4 text-xs text-red-700 bg-red-50/70">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{errorMsg}</span>
      </div>
    );
  }

  if (!html || html.trim().length === 0) {
    return (
      <p className="px-4 py-4 text-xs text-slate-500 bg-slate-50">
        This document appears to have no previewable text. Click <strong>Download</strong> to open it in Word.
      </p>
    );
  }

  return (
    <div className="bg-slate-50/60">
      <article
        aria-label={`Preview of ${title}`}
        className="max-h-[600px] overflow-y-auto bg-white px-6 py-5 text-sm leading-relaxed text-slate-800
          [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-900 [&_h1]:mt-4 [&_h1]:mb-2
          [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-2
          [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:mt-3 [&_h3]:mb-1.5
          [&_h4]:text-sm [&_h4]:font-semibold [&_h4]:text-slate-900 [&_h4]:mt-3 [&_h4]:mb-1
          [&_p]:my-2
          [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2
          [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-2
          [&_li]:my-1
          [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-xs
          [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold
          [&_td]:border [&_td]:border-slate-200 [&_td]:px-2.5 [&_td]:py-1.5
          [&_blockquote]:border-l-4 [&_blockquote]:border-brandTeal-300 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-600 [&_blockquote]:my-3
          [&_pre]:bg-slate-900 [&_pre]:text-slate-100 [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:my-3 [&_pre]:text-xs
          [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs [&_code]:font-mono
          [&_pre_code]:bg-transparent [&_pre_code]:p-0
          [&_a]:text-brandBlue-600 [&_a]:underline
          [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg [&_img]:my-3"
        // Safe: sanitized by DOMPurify with strict allowlist of tags, attributes, and URI schemes above.
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {warnings > 0 && (
        <p className="border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500">
          Simplified browser preview — some complex Word formatting (like SmartArt or headers/footers) may differ. Click{' '}
          <strong>Download</strong> for the original file.
        </p>
      )}
    </div>
  );
};
