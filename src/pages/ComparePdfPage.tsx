import { useState } from 'react';
import { ArrowRight, FileText, Minus, Plus } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { PrimaryButton, SelectedFileBar, outputName, pdfBlob, useToolRunner } from '../components/toolkit';
import { downloadBlob, formatBytes } from '../utils/pdfEngine';
import { compareDocuments, type CompareResult } from '../utils/extraTools';
import { trackToolRun } from '../utils/analytics';

function Slot({ label, hint, file, onFile, onRemove }: { label: string; hint: string; file: File | null; onFile: (file: File) => void; onRemove: () => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-gray-800">{label}</p>
      {file ? (
        <SelectedFileBar name={file.name} size={file.size} onRemove={onRemove} />
      ) : (
        <DropZone compact accept=".pdf,application/pdf" title={`Drop the ${label.toLowerCase()}`} subtitle={hint} buttonLabel="Select PDF" onFilesSelected={(files) => files[0] && onFile(files[0])} />
      )}
    </div>
  );
}

export default function ComparePdfPage() {
  const runner = useToolRunner('compare-pdf');
  const [original, setOriginal] = useState<File | null>(null);
  const [changed, setChanged] = useState<File | null>(null);
  const [summary, setSummary] = useState<Omit<CompareResult, 'report'> | null>(null);

  const run = async () => {
    if (!original || !changed) return;
    const ok = await runner.run(async (onProgress, signal) => {
      const res = await compareDocuments(original, changed, onProgress, signal);
      const { report, ...rest } = res;
      setSummary(rest);
      return { blob: pdfBlob(report), filename: outputName(changed.name, 'comparison') };
    }, 'These PDFs could not be compared.');
    if (ok) trackToolRun('compare-pdf', 2, 0);
  };

  const startOver = () => {
    runner.reset();
    setOriginal(null);
    setChanged(null);
    setSummary(null);
  };

  const identical = summary && summary.changedPages === 0;

  return (
    <ToolShell tool={TOOLS_CONTENT.compare} path="/compare-pdf" error={runner.error} onClearError={() => runner.setError(null)}>
      {runner.stage === 'processing' && <ProcessingProgress progress={runner.progress} label={runner.label} onCancel={runner.cancel} />}

      {runner.stage === 'done' && runner.result && summary && (
        <ResultSuccessCard
          title={identical ? 'No text differences found' : `${summary.changedPages} page${summary.changedPages === 1 ? '' : 's'} with changes`}
          subtitle={identical ? 'Both PDFs contain the same words in the same order. Layout or image changes are not checked.' : `${summary.removedWords} word${summary.removedWords === 1 ? '' : 's'} removed and ${summary.addedWords} added. The report shows both versions side by side: red was removed, green was added.`}
          details={`${runner.result.filename} · ${formatBytes(runner.result.blob.size)}`}
          downloadLabel="Download comparison report"
          fileBlob={runner.result.blob}
          filename={runner.result.filename}
          onDownload={() => void downloadBlob(runner.result!.blob, runner.result!.filename)}
          onReset={startOver}
        >
          {!identical && (
            <div className="max-h-80 space-y-3 overflow-auto text-left" data-compare-summary>
              {summary.pagesA !== summary.pagesB && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The original has {summary.pagesA} pages and the changed version has {summary.pagesB}.</p>
              )}
              {summary.diffs.slice(0, 40).map((diff) => (
                <div key={diff.page} className="rounded-xl border border-gray-200 p-3">
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-gray-500">Page {diff.page}</p>
                  {diff.removed.length > 0 && <p className="flex gap-2 text-sm text-red-700"><Minus className="mt-0.5 h-4 w-4 shrink-0" aria-label="Removed" /><span className="line-through decoration-red-400">{diff.removed.join(' ')}</span></p>}
                  {diff.added.length > 0 && <p className="flex gap-2 text-sm text-emerald-700"><Plus className="mt-0.5 h-4 w-4 shrink-0" aria-label="Added" /><span>{diff.added.join(' ')}</span></p>}
                </div>
              ))}
            </div>
          )}
        </ResultSuccessCard>
      )}

      {runner.stage === 'idle' && (
        <div className="space-y-5">
          <div className="grid items-start gap-4 md:grid-cols-[1fr_auto_1fr]">
            <Slot label="Original" hint="The earlier version" file={original} onFile={setOriginal} onRemove={() => setOriginal(null)} />
            <ArrowRight className="mx-auto hidden h-6 w-6 self-center text-gray-400 md:block" aria-hidden="true" />
            <Slot label="Changed version" hint="The newer version" file={changed} onFile={setChanged} onRemove={() => setChanged(null)} />
          </div>
          <p className="flex items-start gap-2 text-sm text-gray-600">
            <FileText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Compares the words on each page. For scanned PDFs, run OCR PDF on both files first.
          </p>
          <div className="flex justify-center">
            <PrimaryButton onClick={() => void run()} disabled={!original || !changed}>Compare PDFs</PrimaryButton>
          </div>
        </div>
      )}
    </ToolShell>
  );
}
