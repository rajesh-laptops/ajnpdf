import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { FieldLabel, PrimaryButton, Segmented, SelectedFileBar, outputName, pdfBlob, toToolError, useToolRunner } from '../components/toolkit';
import { downloadBlob, formatBytes } from '../utils/pdfEngine';
import { renderEditorPages, type EditorPage } from '../utils/pdfTools';
import { cropPdf, type CropMargins, type CropScope } from '../utils/extraTools';
import { trackToolRun } from '../utils/analytics';

type Edge = keyof CropMargins;
const NO_MARGINS: CropMargins = { top: 0, right: 0, bottom: 0, left: 0 };
const PRESETS: Array<{ label: string; margins: CropMargins }> = [
  { label: 'Remove narrow border', margins: { top: 0.04, right: 0.04, bottom: 0.04, left: 0.04 } },
  { label: 'Remove wide border', margins: { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 } },
  { label: 'Remove header & footer', margins: { top: 0.08, right: 0, bottom: 0.08, left: 0 } },
];

export default function CropPdfPage() {
  const runner = useToolRunner('crop-pdf');
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<EditorPage[]>([]);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(0);
  const [margins, setMargins] = useState<CropMargins>(NO_MARGINS);
  const [scope, setScope] = useState<CropScope>('all');
  const [loading, setLoading] = useState(false);
  const [cropped, setCropped] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const openFiles = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    runner.setError(null);
    setLoading(true);
    setPages([]);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const count = await renderEditorPages(f, 720, (page, all) => {
        setTotal(all);
        setPages((prev) => [...prev, page]);
      }, controller.signal, 60);
      setTotal(count);
      setFile(f);
      setCurrent(0);
      setMargins(NO_MARGINS);
    } catch (err) {
      if (!controller.signal.aborted) runner.setError(toToolError('crop-pdf', err, 'Could not open this PDF.'));
    } finally {
      setLoading(false);
    }
  };

  /** Drag an edge handle: convert pointer movement to a fraction of the preview. */
  const startDrag = (edge: Edge) => (event: React.PointerEvent) => {
    event.preventDefault();
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame) return;
    const move = (e: PointerEvent) => {
      const fx = (e.clientX - frame.left) / frame.width;
      const fy = (e.clientY - frame.top) / frame.height;
      setMargins((m) => {
        const next = { ...m };
        if (edge === 'left') next.left = Math.min(Math.max(0, fx), 0.9 - m.right);
        if (edge === 'right') next.right = Math.min(Math.max(0, 1 - fx), 0.9 - m.left);
        if (edge === 'top') next.top = Math.min(Math.max(0, fy), 0.9 - m.bottom);
        if (edge === 'bottom') next.bottom = Math.min(Math.max(0, 1 - fy), 0.9 - m.top);
        (Object.keys(next) as Edge[]).forEach((key) => (next[key] = Math.min(0.45, next[key])));
        return next;
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const setEdge = (edge: Edge, percent: number) =>
    setMargins((m) => ({ ...m, [edge]: Math.min(0.45, Math.max(0, (Number.isFinite(percent) ? percent : 0) / 100)) }));

  const run = async () => {
    if (!file) return;
    const ok = await runner.run(async (onProgress, signal) => {
      const res = await cropPdf(file, margins, scope, current, onProgress, signal);
      setCropped(res.cropped);
      return { blob: pdfBlob(res.bytes), filename: outputName(file.name, 'cropped') };
    }, 'Could not crop this PDF.');
    if (ok) trackToolRun('crop-pdf', 1, total);
  };

  const startOver = () => {
    abortRef.current?.abort();
    runner.reset();
    setFile(null);
    setPages([]);
    setTotal(0);
    setMargins(NO_MARGINS);
  };

  const page = pages[current];
  const nothingToCrop = !margins.top && !margins.right && !margins.bottom && !margins.left;
  const handle = 'absolute bg-brand rounded-full shadow ring-2 ring-white touch-none';

  return (
    <ToolShell tool={TOOLS_CONTENT.crop} path="/crop-pdf" error={runner.error} onClearError={() => runner.setError(null)}>
      {runner.stage === 'processing' && <ProcessingProgress progress={runner.progress} label={runner.label} onCancel={runner.cancel} />}

      {runner.stage === 'done' && runner.result && (
        <ResultSuccessCard
          title="Your PDF is cropped"
          subtitle={`${cropped} page${cropped === 1 ? '' : 's'} cropped. Text and images stay sharp because nothing was re-rendered.`}
          details={`${runner.result.filename} · ${formatBytes(runner.result.blob.size)}`}
          downloadLabel="Download cropped PDF"
          fileBlob={runner.result.blob}
          filename={runner.result.filename}
          onDownload={() => void downloadBlob(runner.result!.blob, runner.result!.filename)}
          onReset={startOver}
        />
      )}

      {runner.stage === 'idle' &&
        (!file ? (
          <DropZone accept=".pdf,application/pdf" title="Drop a PDF to crop" subtitle="Trim margins, borders, headers or footers" buttonLabel="Select PDF" busy={loading} onFilesSelected={(f) => void openFiles(f)} />
        ) : (
          <div className="space-y-5">
            <SelectedFileBar name={file.name} size={file.size} meta={`${total} page${total === 1 ? '' : 's'}`} onRemove={startOver} />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="flex flex-col items-center gap-3">
                {page ? (
                  <div ref={frameRef} className="relative w-full max-w-md select-none overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm" style={{ aspectRatio: `${page.width} / ${page.height}` }} data-crop-frame>
                    <img src={page.dataUrl} alt={`Page ${current + 1} preview`} className="absolute inset-0 h-full w-full" draggable={false} />
                    {/* Shade what will be removed */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 bg-gray-900/45" style={{ height: `${margins.top * 100}%` }} />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gray-900/45" style={{ height: `${margins.bottom * 100}%` }} />
                    <div className="pointer-events-none absolute left-0 bg-gray-900/45" style={{ top: `${margins.top * 100}%`, bottom: `${margins.bottom * 100}%`, width: `${margins.left * 100}%` }} />
                    <div className="pointer-events-none absolute right-0 bg-gray-900/45" style={{ top: `${margins.top * 100}%`, bottom: `${margins.bottom * 100}%`, width: `${margins.right * 100}%` }} />
                    <div className="pointer-events-none absolute border-2 border-dashed border-brand" style={{ top: `${margins.top * 100}%`, bottom: `${margins.bottom * 100}%`, left: `${margins.left * 100}%`, right: `${margins.right * 100}%` }} />
                    <button type="button" aria-label="Drag top edge" onPointerDown={startDrag('top')} className={`${handle} h-3 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize`} style={{ left: `${(margins.left + (1 - margins.left - margins.right) / 2) * 100}%`, top: `${margins.top * 100}%` }} />
                    <button type="button" aria-label="Drag bottom edge" onPointerDown={startDrag('bottom')} className={`${handle} h-3 w-12 -translate-x-1/2 translate-y-1/2 cursor-ns-resize`} style={{ left: `${(margins.left + (1 - margins.left - margins.right) / 2) * 100}%`, bottom: `${margins.bottom * 100}%` }} />
                    <button type="button" aria-label="Drag left edge" onPointerDown={startDrag('left')} className={`${handle} h-12 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize`} style={{ top: `${(margins.top + (1 - margins.top - margins.bottom) / 2) * 100}%`, left: `${margins.left * 100}%` }} />
                    <button type="button" aria-label="Drag right edge" onPointerDown={startDrag('right')} className={`${handle} h-12 w-3 translate-x-1/2 -translate-y-1/2 cursor-ew-resize`} style={{ top: `${(margins.top + (1 - margins.top - margins.bottom) / 2) * 100}%`, right: `${margins.right * 100}%` }} />
                  </div>
                ) : (
                  <div className="h-96 w-full max-w-md animate-pulse rounded-lg bg-gray-100" />
                )}
                {total > 1 && (
                  <div className="flex items-center gap-3 text-sm text-gray-600">
                    <button type="button" aria-label="Previous page" disabled={current === 0} onClick={() => setCurrent((c) => Math.max(0, c - 1))} className="grid h-10 w-10 place-items-center rounded-lg border border-gray-200 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                    <span className="tabular-nums">Page {current + 1} of {pages.length < total ? `${pages.length}+` : total}</span>
                    <button type="button" aria-label="Next page" disabled={current >= pages.length - 1} onClick={() => setCurrent((c) => Math.min(pages.length - 1, c + 1))} className="grid h-10 w-10 place-items-center rounded-lg border border-gray-200 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
              <div className="space-y-5">
                <div>
                  <FieldLabel>Quick choices</FieldLabel>
                  <div className="flex flex-wrap gap-2">
                    {PRESETS.map((preset) => (
                      <button key={preset.label} type="button" onClick={() => setMargins(preset.margins)} className="min-h-[40px] rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:border-gray-400">{preset.label}</button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(['top', 'bottom', 'left', 'right'] as Edge[]).map((edge) => (
                    <label key={edge} className="block text-sm font-semibold capitalize text-gray-800">
                      {edge} (%)
                      <input type="number" min={0} max={45} step={0.5} value={Math.round(margins[edge] * 1000) / 10} onChange={(e) => setEdge(edge, Number(e.target.value))} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm tabular-nums" />
                    </label>
                  ))}
                </div>
                <div>
                  <FieldLabel>Apply to</FieldLabel>
                  <Segmented<CropScope>
                    label="Pages to crop"
                    value={scope}
                    onChange={setScope}
                    options={[{ id: 'all', label: 'All pages' }, { id: 'current', label: 'This page' }, { id: 'odd', label: 'Odd' }, { id: 'even', label: 'Even' }]}
                  />
                </div>
                <PrimaryButton onClick={() => void run()} disabled={nothingToCrop}>Crop PDF</PrimaryButton>
                {nothingToCrop && <p className="text-xs text-gray-500">Drag the blue handles on the page, or pick a quick choice.</p>}
              </div>
            </div>
          </div>
        ))}
    </ToolShell>
  );
}
