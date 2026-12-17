import { useEffect, useRef, useState } from 'react';
import { m, AnimatePresence } from 'framer-motion';
import { Download, RotateCcw, Info, Eye, Share2, Check } from 'lucide-react';
import { PdfPreviewModal } from './PdfPreviewModal';
import { shareFileOrLink } from '../utils/pdfEngine';

export type ShareActionResult = {
  success: boolean;
  method: 'native' | 'clipboard' | 'fallback';
};

interface ResultSuccessCardProps {
  title: string;
  subtitle?: string;
  details?: string;
  downloadLabel: string;
  onDownload: () => void;
  onReset: () => void;
  notice?: string;
  children?: React.ReactNode;
  fileBlob?: Blob | null;
  filename?: string;
  onPreview?: () => void;
  onShare?: () => Promise<ShareActionResult | void> | void;
  showPreview?: boolean;
  showShare?: boolean;
}

export function ResultSuccessCard({
  title,
  subtitle,
  details,
  downloadLabel,
  onDownload,
  onReset,
  notice,
  children,
  fileBlob,
  filename = 'document.pdf',
  onPreview,
  onShare,
  showPreview,
  showShare,
}: ResultSuccessCardProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'info' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message: string, variant: 'success' | 'info') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, variant });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  const isPdf = filename.toLowerCase().endsWith('.pdf');
  const canPreview = showPreview !== undefined ? showPreview : Boolean(fileBlob && isPdf) || Boolean(onPreview);
  const canShare = showShare !== undefined ? showShare : Boolean(fileBlob) || Boolean(onShare);

  const handlePreviewClick = () => {
    if (onPreview) {
      onPreview();
    } else if (fileBlob) {
      setPreviewOpen(true);
    }
  };

  const handleShareClick = async () => {
    const res = onShare
      ? await onShare()
      : await shareFileOrLink(fileBlob || null, filename);

    if (!res) return;

    if (res.method === 'clipboard') {
      showToast('Link copied to clipboard! Use Download to save the file directly.', 'success');
    } else if (res.method === 'fallback') {
      showToast('Direct sharing is not supported in this browser — use Download to save your file.', 'info');
    }
  };

  return (
    <div className="py-6 sm:py-8 text-center relative">
      <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4">
        <svg
          viewBox="0 0 36 36"
          className="w-9 h-9 text-emerald-600"
          fill="none"
          aria-hidden="true"
        >
          <m.circle
            cx="18"
            cy="18"
            r="15"
            stroke="currentColor"
            strokeWidth="2.5"
            initial={{ pathLength: 0, opacity: 0.4 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          />
          <m.path
            d="M11.5 18.5L16 23L25 13.5"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.32, delay: 0.18, ease: 'easeOut' }}
          />
        </svg>
      </div>

      <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{title}</h2>
      {subtitle && <p className="text-sm sm:text-base text-gray-600 mt-1.5">{subtitle}</p>}
      {details && (
        <p className="text-sm font-medium text-gray-700 mt-2 tabular-nums">{details}</p>
      )}

      {notice && (
        <div className="mt-4 max-w-xl mx-auto rounded-xl bg-info-bg border border-info-border px-4 py-3 text-sm text-info-text flex items-start gap-2.5 text-left">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Toast Notification for Share feedback */}
      <AnimatePresence>
        {toast && (
          <m.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className={`my-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold shadow-sm ${
              toast.variant === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-info-bg border-info-border text-info-text'
            }`}
          >
            {toast.variant === 'success' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </m.div>
        )}
      </AnimatePresence>

      {/* Action Buttons: Download + Preview + Share + Start Over */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {/* Primary Download Button */}
        <m.button
          type="button"
          onClick={onDownload}
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.25, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3 rounded-xl bg-brand text-white font-semibold text-base shadow-sm hover:bg-brand-hover active:bg-brand-pressed transition-colors"
        >
          <Download className="w-5 h-5" aria-hidden="true" />
          <span>{downloadLabel}</span>
        </m.button>

        {/* Preview Button */}
        {canPreview && (
          <m.button
            type="button"
            onClick={handlePreviewClick}
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.25, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl border border-gray-300 bg-white text-gray-800 font-semibold text-sm hover:bg-gray-50 hover:border-gray-400 active:bg-gray-100 transition-colors shadow-sm"
          >
            <Eye className="w-4 h-4 text-brand" aria-hidden="true" />
            <span>Preview</span>
          </m.button>
        )}

        {/* Share Button */}
        {canShare && (
          <m.button
            type="button"
            onClick={handleShareClick}
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.25, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl border border-gray-300 bg-white text-gray-800 font-semibold text-sm hover:bg-gray-50 hover:border-gray-400 active:bg-gray-100 transition-colors shadow-sm"
          >
            <Share2 className="w-4 h-4 text-brand" aria-hidden="true" />
            <span>Share</span>
          </m.button>
        )}

        {/* Reset / Start over Button */}
        <button
          type="button"
          onClick={onReset}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 text-gray-600 font-medium text-sm hover:bg-gray-100 hover:text-gray-900 transition-colors"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>Start over</span>
        </button>
      </div>

      {children && <div className="mt-8 text-left">{children}</div>}

      {/* Built-in PDF Preview Modal */}
      {fileBlob && isPdf && (
        <PdfPreviewModal
          isOpen={previewOpen}
          onClose={() => setPreviewOpen(false)}
          fileBlob={fileBlob}
          filename={filename}
        />
      )}
    </div>
  );
}
