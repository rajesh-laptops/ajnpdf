import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, Reorder } from 'framer-motion';
import { GripVertical, ArrowUp, ArrowDown, Trash2, Plus, Info } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone, prepareFiles } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import {
  downloadBlob,
  formatBytes,
  inspectPdfFile,
  isAbortError,
  mergePdfFiles,
  type InspectedPdf,
} from '../utils/pdfEngine';
import { trackToolRun } from '../utils/analytics';

type Stage = 'idle' | 'processing' | 'done';

export default function MergePdfPage() {
  const [files, setFiles] = useState<InspectedPdf[]>([]);
  const [readingFiles, setReadingFiles] = useState(false);
  const [stage, setStage] = useState<Stage>('idle');
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<
    { message: string; name?: string; details?: string; code?: string } | string | null
  >(null);
  const [result, setResult] = useState<{
    blob: Blob;
    filename: string;
    totalPages: number;
    size: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleFilesSelected = async (incoming: File[]) => {
    setError(null);
    setReadingFiles(true);
    const added: InspectedPdf[] = [];
    const errors: string[] = [];

    for (const file of incoming) {
      try {
        const inspected = await inspectPdfFile(file);
        added.push(inspected);
      } catch (err: any) {
        const msg = err.userMessage || err.message || 'Could not read PDF file.';
        errors.push(`"${file.name}": ${msg}`);
      }
    }

    if (added.length > 0) {
      setFiles((prev) => [...prev, ...added]);
    }
    if (errors.length > 0) {
      setError({
        message: errors.join(' | '),
        name: 'merge / VALIDATE / INVALID_PDF',
        details: errors.join('; '),
      });
    }
    setReadingFiles(false);
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const moveFile = (index: number, direction: -1 | 1) => {
    setFiles((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage('idle');
    setProgress(0);
    setProgressLabel('');
  };

  const handleMerge = async () => {
    if (files.length < 2) {
      setError('Please add at least 2 PDF files to merge.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setStage('processing');
    setProgress(5);
    setProgressLabel('Preparing documents...');

    try {
      const merged = await mergePdfFiles(
        files,
        (pct, label) => {
          setProgress(pct);
          setProgressLabel(label);
        },
        controller.signal
      );
      const blob = new Blob([new Uint8Array(merged.bytes)], { type: 'application/pdf' });
      setResult({
        blob,
        filename: merged.filename,
        totalPages: merged.totalPages,
        size: blob.size,
      });
      setStage('done');
      trackToolRun('merge-pdf', files.length, merged.totalPages);
    } catch (err: any) {
      if (isAbortError(err)) return;
      setError({
        message: err.userMessage || err.message || 'Failed to merge PDFs.',
        name: err.code ? `merge / ${err.stage || 'BUILD_OUTPUT'} / ${err.code}` : 'merge / BUILD_OUTPUT / UNKNOWN',
        details: err.cause instanceof Error ? err.cause.message : String(err.cause || err.message || err),
        code: err.code,
      });
      setStage('idle');
    } finally {
      abortRef.current = null;
    }
  };

  const handleReset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setFiles([]);
    setResult(null);
    setError(null);
    setProgress(0);
    setProgressLabel('');
    setStage('idle');
  };

  const totalPages = files.reduce((sum, f) => sum + f.pageCount, 0);

  return (
    <ToolShell
      tool={TOOLS_CONTENT.merge}
      path="/merge-pdf"
      error={error}
      onClearError={() => setError(null)}
    >
      {stage === 'processing' && (
        <ProcessingProgress
          progress={progress}
          label={progressLabel}
          onCancel={handleCancel}
        />
      )}

      {stage === 'done' && result && (
        <ResultSuccessCard
          title="Your PDFs are merged!"
          subtitle={`${files.length} files combined into ${result.totalPages} pages`}
          details={`${result.filename} · ${formatBytes(result.size)}`}
          downloadLabel="Download merged.pdf"
          fileBlob={result.blob}
          filename={result.filename}
          onDownload={() => {
            void downloadBlob(result.blob, result.filename);
          }}
          onReset={handleReset}
        />
      )}

      {stage === 'idle' && (
        <div>
          {files.length === 0 ? (
            <DropZone
              accept=".pdf,application/pdf"
              multiple
              title="Drop PDF files here to combine them"
              subtitle="Select 2 or more PDF files in any order"
              buttonLabel="Select PDF files"
              busy={readingFiles}
              onFilesSelected={handleFilesSelected}
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-200">
                <p className="text-sm font-medium text-gray-700 tabular-nums">
                  {files.length} file{files.length === 1 ? '' : 's'} selected · {totalPages} total
                  page{totalPages === 1 ? '' : 's'}
                </p>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer transition-colors">
                    <Plus className="w-4 h-4 text-brand" aria-hidden="true" />
                    <span>Add PDFs</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      multiple
                      className="sr-only"
                      disabled={readingFiles}
                      onChange={(e) => {
                        if (e.target.files) {
                          const picked = Array.from(e.target.files);
                          void prepareFiles(picked).then((ready) => handleFilesSelected(ready), () => handleFilesSelected(picked));
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                  >
                    Clear all
                  </button>
                </div>
              </div>

              <p className="text-xs text-gray-500">
                Drag files to reorder, or use the arrow buttons. Top file appears first in
                merged.pdf.
              </p>

              <Reorder.Group
                axis="y"
                values={files}
                onReorder={setFiles}
                className="space-y-2.5"
              >
                <AnimatePresence initial={false}>
                  {files.map((item, idx) => (
                    <Reorder.Item
                      key={item.id}
                      value={item}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ duration: 0.18 }}
                      className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 sm:p-3 flex items-center gap-2 sm:gap-3 select-none"
                    >
                      <span
                        className="text-gray-400 cursor-grab active:cursor-grabbing p-0.5 sm:p-1 shrink-0"
                        aria-hidden="true"
                      >
                        <GripVertical className="w-4 h-4 sm:w-5 sm:h-5" />
                      </span>

                      <img
                        src={item.thumbnailUrl}
                        alt={`First page preview of ${item.name}`}
                        width={44}
                        height={56}
                        className="w-10 h-13 sm:w-11 sm:h-14 object-cover rounded-lg border border-gray-200 bg-white shrink-0"
                      />

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                        <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                          {formatBytes(item.size)} · {item.pageCount} page
                          {item.pageCount === 1 ? '' : 's'}
                        </p>
                      </div>

                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveFile(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${item.name} up`}
                          className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[40px] inline-flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-200 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveFile(idx, 1)}
                          disabled={idx === files.length - 1}
                          aria-label={`Move ${item.name} down`}
                          className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[40px] inline-flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-200 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowDown className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFile(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="min-h-[40px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] inline-flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-200 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </Reorder.Item>
                  ))}
                </AnimatePresence>
              </Reorder.Group>

              {files.length === 1 && (
                <div className="rounded-xl bg-info-bg border border-info-border px-4 py-3 flex items-start gap-2.5 text-sm text-info-text">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    You have selected 1 PDF file. Please add at least one more PDF file (2 or more
                    files total) to combine them into a merged PDF.
                  </span>
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                {files.length < 2 ? (
                  <p className="text-sm text-gray-600">
                    Add at least one more PDF file to start merging.
                  </p>
                ) : (
                  <p className="text-sm text-gray-600">
                    Ready to combine {files.length} files into{' '}
                    <span className="font-medium text-gray-900">merged.pdf</span>.
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleMerge}
                  disabled={files.length < 2 || readingFiles}
                  className="w-full sm:w-auto min-h-[48px] px-7 py-3 rounded-xl bg-brand text-white font-semibold text-base shadow-sm hover:bg-brand-hover active:bg-brand-pressed disabled:opacity-50 disabled:pointer-events-none transition-colors"
                >
                  Merge PDFs
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </ToolShell>
  );
}
