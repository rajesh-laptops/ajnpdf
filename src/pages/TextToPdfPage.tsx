import { useEffect, useRef, useState } from 'react';
import { Upload, Info, RefreshCw } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import {
  downloadBlob,
  formatBytes,
  isAbortError,
  textToPdf,
  type TextToPdfOptions,
  type TextToPdfResult,
} from '../utils/pdfEngine';
import { trackToolRun } from '../utils/analytics';

type Stage = 'idle' | 'processing' | 'done';

export default function TextToPdfPage() {
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [pageSize, setPageSize] = useState<'a4' | 'letter'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [marginPreset, setMarginPreset] = useState<'narrow' | 'normal' | 'wide'>('normal');
  const [fontFamily, setFontFamily] = useState<'Helvetica' | 'Times' | 'Courier'>('Helvetica');
  const [fontSize, setFontSize] = useState<number>(11);
  const [lineSpacing, setLineSpacing] = useState<number>(1.25);
  const [alignment, setAlignment] = useState<'left' | 'center'>('left');
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [headerText, setHeaderText] = useState('');
  const [footerText, setFooterText] = useState('');

  const [stage, setStage] = useState<Stage>('idle');
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<
    { message: string; name?: string; details?: string; code?: string } | string | null
  >(null);
  const [result, setResult] = useState<TextToPdfResult & { blob: Blob; size: number } | null>(null);
  const [hasNonLatin, setHasNonLatin] = useState(false);
  const [loadingTxt, setLoadingTxt] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (result?.thumbnailUrl) {
        URL.revokeObjectURL(result.thumbnailUrl);
      }
    };
  }, [result]);

  const charCount = text.length;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  const handleTxtFileLoaded = async (file: File) => {
    setError(null);
    if (!file.name.toLowerCase().endsWith('.txt')) {
      setError({
        message: `"${file.name}" is not a supported .txt file.`,
        name: 'text-to-pdf / VALIDATE / UNSUPPORTED_TYPE',
        code: 'UNSUPPORTED_TYPE',
      });
      return;
    }

    setLoadingTxt(true);
    try {
      const buffer = await file.arrayBuffer();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let decoded = decoder.decode(buffer);

      // Strip BOM if present
      if (decoded.charCodeAt(0) === 0xfeff) {
        decoded = decoded.slice(1);
      }

      setText(decoded);
      if (!title.trim()) {
        const base = file.name.replace(/\.txt$/i, '');
        setTitle(base);
      }
    } catch {
      setError({
        message: `Could not decode "${file.name}" as UTF-8 text.`,
        name: 'text-to-pdf / READ_FILE / UNSUPPORTED_TYPE',
        code: 'UNSUPPORTED_TYPE',
      });
    } finally {
      setLoadingTxt(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage('idle');
    setProgress(0);
    setProgressLabel('');
  };

  const handleGenerate = async () => {
    if (!text.trim()) {
      setError({
        message: 'Please enter some text first.',
        name: 'text-to-pdf / VALIDATE / INVALID_PDF',
        code: 'INVALID_PDF',
      });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setStage('processing');
    setProgress(5);
    setProgressLabel('Initializing text conversion...');

    const marginMap = { narrow: 36, normal: 54, wide: 72 };
    const options: TextToPdfOptions = {
      text,
      title,
      pageSize,
      orientation,
      margin: marginMap[marginPreset],
      fontFamily,
      fontSize,
      lineSpacing,
      alignment,
      showPageNumbers,
      headerText,
      footerText,
    };

    try {
      const res = await textToPdf(
        options,
        (pct, label) => {
          setProgress(pct);
          setProgressLabel(label);
        },
        controller.signal
      );

      const blob = new Blob([new Uint8Array(res.bytes)], { type: 'application/pdf' });
      setHasNonLatin(res.hasNonLatin);
      setResult({
        ...res,
        blob,
        size: blob.size,
      });
      setStage('done');
      trackToolRun('text-to-pdf', 1, res.pageCount);
    } catch (err: any) {
      if (isAbortError(err)) return;
      setError({
        message: err.userMessage || err.message || 'Failed to generate PDF from text.',
        name: err.code ? `text-to-pdf / ${err.stage || 'BUILD_OUTPUT'} / ${err.code}` : 'text-to-pdf / BUILD_OUTPUT / UNKNOWN',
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
    setText('');
    setTitle('');
    setResult(null);
    setError(null);
    setProgress(0);
    setProgressLabel('');
    setStage('idle');
    setHasNonLatin(false);
  };

  return (
    <ToolShell
      tool={TOOLS_CONTENT['text-to-pdf']}
      path="/text-to-pdf"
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
        <div className="space-y-6">
          <ResultSuccessCard
            title="Your PDF is ready!"
            subtitle={`${result.pageCount} page${result.pageCount === 1 ? '' : 's'} · ${formatBytes(result.size)}`}
            details={`${result.filename} · Created with ${fontFamily} font`}
            downloadLabel="Download PDF"
            fileBlob={result.blob}
            filename={result.filename}
            onDownload={() => {
              void downloadBlob(result.blob, result.filename);
            }}
            onReset={handleReset}
          />

          {hasNonLatin && (
            <div className="rounded-xl bg-info-bg border border-info-border px-4 py-3 flex items-start gap-2.5 text-sm text-info-text">
              <Info className="w-5 h-5 shrink-0 mt-0.5 text-blue-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">Complex scripts notice</p>
                <p className="mt-0.5">
                  Complex scripts may not render perfectly. Please check the preview before using the file.
                </p>
              </div>
            </div>
          )}

          {result.thumbnailUrl && (
            <div className="bg-gray-50 rounded-2xl border border-gray-200 p-5 text-center">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Page 1 Preview</h2>
              <img
                src={result.thumbnailUrl}
                alt="First page preview"
                className="max-h-96 mx-auto rounded-lg shadow-sm border border-gray-200 bg-white"
              />
            </div>
          )}

          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold text-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Create another PDF</span>
            </button>
          </div>
        </div>
      )}

      {stage === 'idle' && (
        <div className="space-y-6">
          {/* Document Title & File Load */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="doc-title" className="block text-sm font-medium text-gray-700 mb-1.5">
                Document title (optional)
              </label>
              <input
                id="doc-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Meeting Notes, Recipe, Draft"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Load from a local .txt file
              </label>
              <label className="min-h-[44px] w-full border-2 border-dashed border-gray-300 hover:border-brand rounded-xl bg-gray-50 hover:bg-brand-tint/30 px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-medium text-gray-700 cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-brand" aria-hidden="true" />
                <span>{loadingTxt ? 'Reading .txt file...' : 'Choose .txt file'}</span>
                <input
                  type="file"
                  accept=".txt,text/plain"
                  className="sr-only"
                  disabled={loadingTxt}
                  onChange={(e) => {
                    if (e.target.files?.[0]) {
                      void handleTxtFileLoaded(e.target.files[0]);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Textarea Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="text-input" className="block text-sm font-medium text-gray-700">
                Type or paste your text
              </label>
              <div className="text-xs text-gray-500 tabular-nums">
                <span>{charCount.toLocaleString()} chars</span>
                <span className="mx-1.5">·</span>
                <span>{wordCount.toLocaleString()} words</span>
              </div>
            </div>

            <textarea
              id="text-input"
              rows={12}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type or paste your text here..."
              className="w-full p-4 rounded-xl border border-gray-300 bg-white text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand font-mono leading-relaxed transition-colors"
            />
          </div>

          {/* Options Grid */}
          <div className="bg-gray-50 rounded-2xl border border-gray-200 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-gray-900">PDF layout & typography options</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Page size</label>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="letter">US Letter (8.5 × 11 in)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Orientation</label>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Margins</label>
                <select
                  value={marginPreset}
                  onChange={(e) => setMarginPreset(e.target.value as 'narrow' | 'normal' | 'wide')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value="narrow">Narrow (36 pt)</option>
                  <option value="normal">Normal (54 pt)</option>
                  <option value="wide">Wide (72 pt)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Font family</label>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value as 'Helvetica' | 'Times' | 'Courier')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value="Helvetica">Sans (Helvetica)</option>
                  <option value="Times">Serif (Times)</option>
                  <option value="Courier">Monospace (Courier)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Font size</label>
                <select
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value={10}>10 pt</option>
                  <option value={11}>11 pt</option>
                  <option value={12}>12 pt</option>
                  <option value={14}>14 pt</option>
                  <option value={16}>16 pt</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Line spacing</label>
                <select
                  value={lineSpacing}
                  onChange={(e) => setLineSpacing(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value={1.0}>1.0 (Single)</option>
                  <option value={1.25}>1.25</option>
                  <option value={1.5}>1.5 (1.5x)</option>
                  <option value={2.0}>2.0 (Double)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Alignment</label>
                <select
                  value={alignment}
                  onChange={(e) => setAlignment(e.target.value as 'left' | 'center')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30"
                >
                  <option value="left">Left aligned</option>
                  <option value="center">Centered</option>
                </select>
              </div>

              <div className="flex items-center pt-5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPageNumbers}
                    onChange={(e) => setShowPageNumbers(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 text-brand focus:ring-brand"
                  />
                  <span className="text-xs font-medium text-gray-700">Show page numbers (Page X of Y)</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-200 text-sm">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Header text (max 80 chars)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={headerText}
                  onChange={(e) => setHeaderText(e.target.value)}
                  placeholder="e.g. Confidential / Project Notes"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Footer text (max 80 chars)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  placeholder="e.g. Draft Version 1.0"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-300 bg-white text-gray-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
            </div>
          </div>

          {/* Action Button */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
            >
              Clear text
            </button>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={!text.trim()}
              className="w-full sm:w-auto min-h-[48px] px-8 py-3 rounded-xl bg-brand text-white font-semibold text-base shadow-sm hover:bg-brand-hover active:bg-brand-pressed disabled:opacity-50 disabled:pointer-events-none transition-colors"
            >
              Convert to PDF
            </button>
          </div>
        </div>
      )}
    </ToolShell>
  );
}
