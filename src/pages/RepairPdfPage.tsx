import { useState } from 'react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { PrimaryButton, SelectedFileBar, outputName, pdfBlob, useToolRunner } from '../components/toolkit';
import { downloadBlob, formatBytes } from '../utils/pdfEngine';
import { repairPdf } from '../utils/qpdf';
import { trackToolRun } from '../utils/analytics';

export default function RepairPdfPage() {
  const runner = useToolRunner('repair-pdf');
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(0);

  const run = async () => {
    if (!file) return;
    const ok = await runner.run(async (onProgress, signal) => {
      const res = await repairPdf(file, onProgress, signal);
      setPages(res.pages);
      return { blob: pdfBlob(res.bytes), filename: outputName(file.name, 'repaired') };
    }, 'This PDF could not be repaired.');
    if (ok) trackToolRun('repair-pdf', 1, pages);
  };

  const startOver = () => {
    runner.reset();
    setFile(null);
    setPages(0);
  };

  return (
    <ToolShell tool={TOOLS_CONTENT.repair} path="/repair-pdf" error={runner.error} onClearError={() => runner.setError(null)}>
      {runner.stage === 'processing' && <ProcessingProgress progress={runner.progress} label={runner.label} onCancel={runner.cancel} />}

      {runner.stage === 'done' && runner.result && (
        <ResultSuccessCard
          title="Your PDF has been repaired"
          subtitle={pages ? `${pages} page${pages === 1 ? '' : 's'} recovered. Open it and check every page before you delete the original.` : 'Open it and check every page before you delete the original.'}
          details={`${runner.result.filename} · ${formatBytes(runner.result.blob.size)}`}
          downloadLabel="Download repaired PDF"
          fileBlob={runner.result.blob}
          filename={runner.result.filename}
          onDownload={() => void downloadBlob(runner.result!.blob, runner.result!.filename)}
          onReset={startOver}
        />
      )}

      {runner.stage === 'idle' &&
        (!file ? (
          <DropZone
            accept=".pdf,application/pdf"
            title="Drop a damaged PDF"
            subtitle="Files that will not open, show blank pages or report errors"
            buttonLabel="Select PDF"
            onFilesSelected={(files) => {
              runner.setError(null);
              setFile(files[0] ?? null);
            }}
          />
        ) : (
          <div className="space-y-5">
            <SelectedFileBar name={file.name} size={file.size} onRemove={startOver} />
            <p className="text-sm text-gray-600">
              Repair rebuilds the file’s internal index and rewrites every object it can read. Your original file is not changed.
            </p>
            <div className="flex justify-center">
              <PrimaryButton onClick={() => void run()}>Repair PDF</PrimaryButton>
            </div>
          </div>
        ))}
    </ToolShell>
  );
}
