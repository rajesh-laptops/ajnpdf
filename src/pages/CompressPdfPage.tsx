import { useEffect, useRef, useState } from 'react';
import { Trash2, Info, Sparkles, Target, Sliders, CheckCircle2 } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { SizeLinks } from '../components/SizeLinks';
import type { ToolContentData } from '../data/toolsData';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { PdfMetadataPreview } from '../components/PdfMetadataPreview';
import {
  compressPdfFile,
  downloadBlob,
  formatBytes,
  inspectPdfFile,
  isAbortError,
  type CompressionMode,
  type CompressionPreset,
  type CompressOptions,
  type CompressResult,
  type InspectedPdf,
} from '../utils/pdfEngine';
import { trackToolRun } from '../utils/analytics';

type Stage = 'idle' | 'processing' | 'done';

const AUTO_PRESETS: {
  id: CompressionPreset;
  title: string;
  subtitle: string;
  detail: string;
  badge?: string;
}[] = [
  {
    id: 'best',
    title: 'Best Quality',
    subtitle: 'Sharpest detail',
    detail: 'Pristine clarity for text, contracts, stamps, and signatures (1.5x scale · 88% quality)',
    badge: 'Default',
  },
  {
    id: 'recommended',
    title: 'Balanced',
    subtitle: 'Optimal sharing',
    detail: 'Standard reduction ideal for everyday email attachments (1.0x scale · 72% quality)',
  },
  {
    id: 'extreme',
    title: 'Maximum Compression',
    subtitle: 'Smallest file size',
    detail: 'Aggressive reduction designed for tight upload caps (0.7x scale · 50% quality)',
  },
];

const QUICK_MANUAL_TARGETS: { label: string; value: number; unit: 'KB' | 'MB' }[] = [
  { label: '100 KB', value: 100, unit: 'KB' },
  { label: '200 KB', value: 200, unit: 'KB' },
  { label: '500 KB', value: 500, unit: 'KB' },
  { label: '1 MB', value: 1, unit: 'MB' },
  { label: '2 MB', value: 2, unit: 'MB' },
  { label: '5 MB', value: 5, unit: 'MB' },
];

export interface CompressPreset {
  kb: number;
  path: string;
  content: ToolContentData;
}

export default function CompressPdfPage({ sizePreset }: { sizePreset?: CompressPreset } = {}) {
  const [pdf, setPdf] = useState<InspectedPdf | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [mode, setMode] = useState<CompressionMode>(sizePreset ? 'manual' : 'auto');
  const [preset, setPreset] = useState<CompressionPreset>('best');
  const [manualTarget, setManualTarget] = useState<number>(
    sizePreset ? (sizePreset.kb >= 1024 ? sizePreset.kb / 1024 : sizePreset.kb) : 200
  );
  const [manualUnit, setManualUnit] = useState<'KB' | 'MB'>(sizePreset && sizePreset.kb >= 1024 ? 'MB' : 'KB');
  const [stage, setStage] = useState<Stage>('idle');
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<
    { message: string; name?: string; details?: string; code?: string } | string | null
  >(null);
  const [result, setResult] = useState<(CompressResult & { blob: Blob }) | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleFileSelected = async (incoming: File[]) => {
    if (incoming.length === 0) return;
    setError(null);
    setReadingFile(true);
    try {
      const inspected = await inspectPdfFile(incoming[0]);
      setPdf(inspected);

      // Auto-set smart default manual target based on file size (not on preset size pages)
      if (sizePreset) {
        // keep the page's preset target
      } else if (inspected.size > 2 * 1024 * 1024) {
        setManualTarget(1);
        setManualUnit('MB');
      } else {
        setManualTarget(200);
        setManualUnit('KB');
      }
    } catch (err: any) {
      setError({
        message: err.userMessage || err.message || 'Could not open PDF file.',
        name: err.code ? `compress / ${err.stage || 'VALIDATE'} / ${err.code}` : 'compress / VALIDATE / INVALID_PDF',
        details: err.cause instanceof Error ? err.cause.message : String(err.cause || err.message || err),
        code: err.code,
      });
    } finally {
      setReadingFile(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage('idle');
    setProgress(0);
    setProgressLabel('');
  };

  const handleCompress = async () => {
    if (!pdf) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setStage('processing');
    setProgress(5);
    setProgressLabel('Initializing compression engine...');

    const targetSizeBytes =
      mode === 'manual'
        ? (manualUnit === 'MB' ? manualTarget * 1024 * 1024 : manualTarget * 1024)
        : undefined;

    const options: CompressOptions = {
      mode,
      preset: mode === 'auto' ? preset : undefined,
      targetSizeBytes,
    };

    try {
      const compressed = await compressPdfFile(
        pdf,
        options,
        (pct, label) => {
          setProgress(pct);
          setProgressLabel(label);
        },
        controller.signal
      );
      const blob = new Blob([new Uint8Array(compressed.bytes)], { type: 'application/pdf' });
      setResult({ ...compressed, blob });
      setStage('done');
      trackToolRun('compress-pdf', 1, pdf.pageCount);
    } catch (err: any) {
      if (isAbortError(err)) return;
      setError({
        message: err.userMessage || err.message || 'Failed to compress PDF.',
        name: err.code ? `compress / ${err.stage || 'RENDER'} / ${err.code}` : 'compress / RENDER / UNKNOWN',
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
    setPdf(null);
    setResult(null);
    setError(null);
    setProgress(0);
    setProgressLabel('');
    setStage('idle');
  };

  const currentTargetBytes =
    manualUnit === 'MB' ? manualTarget * 1024 * 1024 : manualTarget * 1024;
  const isAlreadyUnderTarget = pdf ? pdf.size <= currentTargetBytes : false;

  return (
    <ToolShell
      tool={sizePreset ? sizePreset.content : TOOLS_CONTENT.compress}
      path={sizePreset ? sizePreset.path : '/compress-pdf'}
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
          title={result.alreadyOptimized ? 'Already well-optimized!' : 'Your PDF is compressed!'}
          subtitle={
            result.alreadyOptimized
              ? 'We kept your original file so you get zero quality loss.'
              : `Reduced file size by ${result.savedPercent}% across ${result.pageCount} page${result.pageCount === 1 ? '' : 's'}`
          }
          details={`Original: ${formatBytes(result.originalSize)} → New: ${formatBytes(result.newSize)}${
            result.targetSizeBytes
              ? ` (Target: ${formatBytes(result.targetSizeBytes)})`
              : ''
          }`}
          notice={
            result.alreadyOptimized
              ? 'Your PDF is already optimized. Re-encoding would have increased its file size, so we returned the original file unchanged.'
              : result.targetSizeAchieved
              ? 'Successfully calibrated and achieved your target file size while maintaining highest possible image and text quality.'
              : 'Note: Compressed output is image-based, so text inside the PDF may no longer be selectable or searchable.'
          }
          downloadLabel="Download PDF"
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
          {!pdf ? (
            <DropZone
              accept=".pdf,application/pdf"
              title="Drop a PDF file here to compress it"
              subtitle="Auto Best Quality &amp; Manual Target (KB/MB) locally in your browser"
              buttonLabel="Select PDF file"
              busy={readingFile}
              onFilesSelected={handleFileSelected}
            />
          ) : (
            <div className="space-y-6">
              {/* File Summary Header */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={pdf.thumbnailUrl}
                    alt={`Cover preview of ${pdf.name}`}
                    width={44}
                    height={56}
                    className="w-11 h-14 object-cover rounded-lg border border-gray-200 bg-white shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{pdf.name}</p>
                    <p className="text-xs text-gray-500 tabular-nums mt-0.5">
                      {formatBytes(pdf.size)} · {pdf.pageCount} page
                      {pdf.pageCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label="Remove PDF"
                  className="min-h-[44px] px-3.5 rounded-xl text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-200 inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>

              <PdfMetadataPreview file={pdf.file} />

              {/* Mode Selection Tabs (Auto Best Quality vs Manual Target) */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Compression mode
                  </h2>
                  <span className="text-xs text-gray-500">
                    {mode === 'auto' ? 'Intelligent quality presets' : 'Exact file size targeting'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMode('auto')}
                    aria-pressed={mode === 'auto'}
                    className={`min-h-[44px] px-4 py-2.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                      mode === 'auto'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-brand" aria-hidden="true" />
                    <span>Auto (Best Quality)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('manual')}
                    aria-pressed={mode === 'manual'}
                    className={`min-h-[44px] px-4 py-2.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                      mode === 'manual'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Target className="w-4 h-4 text-brand" aria-hidden="true" />
                    <span>Manual Target (KB / MB)</span>
                  </button>
                </div>
              </div>

              {/* AUTO MODE CONTENT */}
              {mode === 'auto' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                      Select quality profile
                    </p>
                    <span className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Focus on maximum readability
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {AUTO_PRESETS.map((item) => {
                      const selected = preset === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setPreset(item.id)}
                          aria-pressed={selected}
                          className={`text-left rounded-xl border p-4 transition-all min-h-[44px] relative ${
                            selected
                              ? 'border-brand bg-brand-tint ring-2 ring-brand/20'
                              : 'border-gray-200 bg-white hover:border-gray-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="font-semibold text-sm text-gray-900">{item.title}</span>
                            {item.badge ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-brand text-white">
                                {item.badge}
                              </span>
                            ) : (
                              <span
                                className={`text-xs font-medium ${
                                  selected ? 'text-brand-hover' : 'text-gray-500'
                                }`}
                              >
                                {item.subtitle}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-600 leading-relaxed">{item.detail}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MANUAL MODE CONTENT */}
              {mode === 'manual' && (
                <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-gray-100">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-brand" aria-hidden="true" />
                        Target File Size
                      </h3>
                      <p className="text-xs text-gray-500 mt-0.5">
                        We will calibrate page rendering to fit under your desired cap with the highest possible visual clarity.
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs text-gray-500">Current file size:</span>
                      <p className="text-sm font-bold text-gray-900 tabular-nums">
                        {formatBytes(pdf.size)}
                      </p>
                    </div>
                  </div>

                  {/* Quick Preset Buttons */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-2">
                      Popular targets:
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_MANUAL_TARGETS.map((chip) => {
                        const isMatch = manualTarget === chip.value && manualUnit === chip.unit;
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => {
                              setManualTarget(chip.value);
                              setManualUnit(chip.unit);
                            }}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                              isMatch
                                ? 'bg-brand text-white border-brand shadow-sm'
                                : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Number Input & Unit Toggle */}
                  <div className="pt-2">
                    <label htmlFor="manual-target-input" className="block text-xs font-medium text-gray-700 mb-1.5">
                      Or enter custom target size:
                    </label>
                    <div className="flex items-center gap-2 max-w-sm">
                      <input
                        id="manual-target-input"
                        type="number"
                        min={1}
                        max={manualUnit === 'MB' ? 100 : 100000}
                        step={manualUnit === 'MB' ? 0.1 : 1}
                        value={manualTarget}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          setManualTarget(isNaN(val) || val <= 0 ? 1 : val);
                        }}
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-base font-semibold text-gray-900 tabular-nums transition-colors"
                      />

                      <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200 shrink-0">
                        <button
                          type="button"
                          onClick={() => setManualUnit('KB')}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-all ${
                            manualUnit === 'KB'
                              ? 'bg-white text-brand shadow-sm'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          KB
                        </button>
                        <button
                          type="button"
                          onClick={() => setManualUnit('MB')}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-all ${
                            manualUnit === 'MB'
                              ? 'bg-white text-brand shadow-sm'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          MB
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Real-Time Size Feedback Box */}
                  <div className="mt-3 p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs">
                    {isAlreadyUnderTarget ? (
                      <div className="flex items-center gap-2 text-emerald-800">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span>
                          Your PDF is already {formatBytes(pdf.size)}, which fits within your target limit ({manualTarget} {manualUnit}). We will preserve maximum quality.
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-600">
                          Target reduction from {formatBytes(pdf.size)} to {manualTarget} {manualUnit}:
                        </span>
                        <span className="font-bold text-brand tabular-nums">
                          ~{Math.round(((pdf.size - currentTargetBytes) / pdf.size) * 100)}% reduction
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Informational Image-based text notice */}
              <div className="rounded-xl bg-info-bg border border-info-border px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-info-text">
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Compressed output is generated in your browser tab using high-fidelity canvas encoding with smart quality calibration. All processing remains strictly on your device.
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCompress}
                  className="w-full sm:w-auto min-h-[48px] px-8 py-3 rounded-xl bg-brand text-white font-semibold text-base shadow-sm hover:bg-brand-hover active:bg-brand-pressed transition-colors"
                >
                  {mode === 'manual'
                    ? `Compress to ${manualTarget} ${manualUnit}`
                    : preset === 'best'
                    ? 'Compress PDF (Best Quality)'
                    : 'Compress PDF'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {stage === 'idle' && <SizeLinks kind="compress" currentPath={sizePreset?.path} />}
    </ToolShell>
  );
}
