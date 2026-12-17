import { useEffect, useState } from 'react';
import { TOOLS_CONTENT, type ToolContentData } from '../data/toolsData';
import { SizeLinks } from '../components/SizeLinks';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { FieldLabel, PrimaryButton, Segmented, SelectedFileBar, outputName, useToolRunner } from '../components/toolkit';
import { downloadBlob, formatBytes } from '../utils/pdfEngine';
import { resizeImageToTarget, type ResizeImageResult } from '../utils/pdfTools';
import { trackToolRun } from '../utils/analytics';
import { HEIC_ACCEPT, convertHeicToJpeg, looksLikeHeic } from '../utils/heic';

const PRESET_KB = [10, 20, 50, 100, 200, 500];
const ACCEPT = `image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,${HEIC_ACCEPT}`;

export interface ResizePreset {
  kb: number;
  path: string;
  content: ToolContentData;
}

export default function ResizeImagePage({ preset }: { preset?: ResizePreset } = {}) {
  const runner = useToolRunner('resize-image');
  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [targetKb, setTargetKb] = useState(String(preset?.kb ?? 50));
  const [format, setFormat] = useState<'image/jpeg' | 'image/webp'>('image/jpeg');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [meta, setMeta] = useState<ResizeImageResult | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  useEffect(() => () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const openFile = async (files: File[]) => {
    let f = files[0];
    if (!f) return;
    runner.setError(null);
    if (looksLikeHeic(f)) {
      try {
        f = await convertHeicToJpeg(f);
      } catch {
        runner.setError('This HEIC photo could not be converted. Share it from your phone as JPG and try again.');
        return;
      }
    }
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) && !/\.(jpe?g|png|webp)$/i.test(f.name)) {
      runner.setError('Please choose a JPG, PNG, WebP or HEIC image.');
      return;
    }
    try {
      const bmp = await createImageBitmap(f);
      setDims({ w: bmp.width, h: bmp.height });
      bmp.close();
    } catch {
      runner.setError('This image could not be read. Try exporting it again as JPG.');
      return;
    }
    setFile(f);
    setPreviewUrl(URL.createObjectURL(f));
  };

  const kb = Number(targetKb);
  const validTarget = Number.isFinite(kb) && kb >= 2 && kb <= 20000;

  const resize = async () => {
    if (!file || !validTarget) return;
    const ok = await runner.run(async (onProgress) => {
      const res = await resizeImageToTarget(
        file,
        {
          targetBytes: Math.floor(kb * 1024),
          format,
          width: Number(width) > 0 ? Number(width) : undefined,
          height: Number(height) > 0 ? Number(height) : undefined,
        },
        onProgress
      );
      setMeta(res);
      setResultUrl(URL.createObjectURL(res.blob));
      return { blob: res.blob, filename: outputName(file.name, `${Math.round(res.blob.size / 1024)}kb`, format === 'image/jpeg' ? 'jpg' : 'webp') };
    }, 'Could not resize this image.');
    if (ok) trackToolRun('resize-image', 1, 0);
  };

  const startOver = () => {
    runner.reset();
    setFile(null);
    setDims(null);
    setMeta(null);
  };

  return (
    <ToolShell tool={preset ? preset.content : TOOLS_CONTENT['resize-image']} path={preset ? preset.path : '/resize-image-to-kb'} error={runner.error} onClearError={() => runner.setError(null)}>
      {runner.stage === 'processing' && <ProcessingProgress progress={runner.progress} label={runner.label} onCancel={runner.cancel} />}
      {runner.stage === 'done' && runner.result && meta && (
        <ResultSuccessCard
          title={meta.hitTarget ? `Done — ${formatBytes(meta.blob.size)}` : 'Closest size reached'}
          subtitle={
            meta.hitTarget
              ? `Under your ${kb} KB target at ${meta.width} × ${meta.height} px.`
              : `The smallest result at these dimensions is ${formatBytes(meta.blob.size)}. Remove the pixel size or choose a smaller width to go lower.`
          }
          details={`${runner.result.filename} · ${formatBytes(meta.blob.size)} (${meta.blob.size.toLocaleString('en-IN')} bytes)`}
          downloadLabel="Download image"
          fileBlob={runner.result.blob}
          filename={runner.result.filename}
          showPreview={false}
          onDownload={() => void downloadBlob(runner.result!.blob, runner.result!.filename)}
          onReset={startOver}
        >
          {resultUrl && (
            <div className="flex justify-center">
              <img src={resultUrl} alt="Resized result" className="max-h-72 rounded-xl border border-gray-200 shadow-sm" />
            </div>
          )}
          <div className="mt-4 text-center">
            <button type="button" onClick={runner.backToEdit} className="min-h-[44px] px-4 rounded-xl text-sm font-semibold text-brand hover:bg-brand-tint">
              Try a different size
            </button>
          </div>
        </ResultSuccessCard>
      )}
      {runner.stage === 'idle' &&
        (!file ? (
          <DropZone accept={ACCEPT} title="Drop a photo or signature image" subtitle="JPG, PNG, WebP or iPhone HEIC" buttonLabel="Select image" onFilesSelected={openFile} />
        ) : (
          <div className="space-y-5">
            <SelectedFileBar name={file.name} size={file.size} meta={dims ? `${dims.w} × ${dims.h} px` : undefined} thumbnailUrl={previewUrl ?? undefined} onRemove={startOver} />
            <div>
              <FieldLabel>Target size</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                {PRESET_KB.map((p) => (
                  <button key={p} type="button" aria-pressed={targetKb === String(p)} onClick={() => setTargetKb(String(p))} className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold border ${targetKb === String(p) ? 'bg-brand text-white border-brand' : 'bg-white border-gray-300 text-gray-700 hover:border-gray-400'}`}>
                    {p} KB
                  </button>
                ))}
                <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                  <span className="font-semibold">Custom</span>
                  <input type="number" inputMode="decimal" min={2} max={20000} value={targetKb} onChange={(e) => setTargetKb(e.target.value)} aria-label="Target size in KB" className="w-24 min-h-[42px] px-3 rounded-xl border border-gray-300 tabular-nums" />
                  KB
                </label>
              </div>
              {!validTarget && <p className="mt-1.5 text-sm text-error-text">Enter a size between 2 KB and 20,000 KB.</p>}
              {file && validTarget && file.size <= kb * 1024 && <p className="mt-1.5 text-xs text-gray-500">Your image is already under this size; it will still be re-saved at the best quality that fits.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <FieldLabel>Exact pixel size (optional)</FieldLabel>
                <div className="flex items-center gap-2">
                  <input type="number" min={16} max={8000} placeholder="Width" value={width} onChange={(e) => setWidth(e.target.value)} aria-label="Width in pixels" className="w-28 min-h-[44px] px-3 rounded-xl border border-gray-300 tabular-nums" />
                  <span className="text-gray-400">×</span>
                  <input type="number" min={16} max={8000} placeholder="Height" value={height} onChange={(e) => setHeight(e.target.value)} aria-label="Height in pixels" className="w-28 min-h-[44px] px-3 rounded-xl border border-gray-300 tabular-nums" />
                  <span className="text-sm text-gray-500">px</span>
                </div>
                <p className="mt-1.5 text-xs text-gray-500">Leave empty to keep the original shape. Set only width to keep proportions.</p>
              </div>
              <div>
                <FieldLabel>Format</FieldLabel>
                <Segmented label="Output format" value={format} onChange={setFormat} options={[{ id: 'image/jpeg', label: 'JPG (most accepted)' }, { id: 'image/webp', label: 'WebP' }]} />
              </div>
            </div>
            <div className="flex justify-center">
              <PrimaryButton onClick={() => void resize()} disabled={!validTarget}>
                Resize to {validTarget ? `${kb} KB` : '…'}
              </PrimaryButton>
            </div>
          </div>
        ))}
      {runner.stage === 'idle' && <SizeLinks kind="resize" currentPath={preset?.path} />}
    </ToolShell>
  );
}
