import { Suspense, lazy, useEffect, useState } from 'react';
import { History, Loader2 } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { clearRestoreRecord, loadRestoreRecord, validatePdfFile, type RestoreRecord } from '../editor/editorRuntime';
import { OFFICE_ACCEPT, officeKindOf, validateOfficeFile, type OfficeKind } from '../office/common';

// The editor (pdf.js, OCR, export engine) loads only when a PDF is opened.
const PdfEditor = lazy(() => import('../editor/PdfEditor'));
const OfficeEditor = lazy(() => import('../office/OfficeEditor'));

const RECOVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function EditPdfPage() {
  const [file, setFile] = useState<File | null>(null);
  const [office, setOffice] = useState<{ file: File; kind: OfficeKind } | null>(null);
  const [restore, setRestore] = useState<RestoreRecord | undefined>(undefined);
  const [saved, setSaved] = useState<RestoreRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (file) return;
    let cancelled = false;
    loadRestoreRecord()
      .then((record) => {
        if (!cancelled && record && Date.now() - record.savedAt < RECOVERY_WINDOW_MS && record.objects.length) setSaved(record);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [file]);

  const open = async (files: File[]) => {
    const picked = files[0];
    if (!picked) return;
    setError(null);
    setChecking(true);
    try {
      const kind = /\.pdf$/i.test(picked.name) || picked.type === 'application/pdf' ? null : officeKindOf(picked);
      if (kind || /\.(doc|xls|ppt|docm|xlsm|pptm)$/i.test(picked.name)) {
        const officeProblem = await validateOfficeFile(picked);
        if (officeProblem) {
          setError(officeProblem);
          return;
        }
        setOffice({ file: picked, kind: kind as OfficeKind });
        return;
      }
      const problem = await validatePdfFile(picked);
      if (problem) {
        setError(problem);
        return;
      }
      setRestore(undefined);
      setFile(new File([picked], picked.name || 'document.pdf', { type: 'application/pdf', lastModified: picked.lastModified || Date.now() }));
    } finally {
      setChecking(false);
    }
  };

  const continueSaved = () => {
    if (!saved) return;
    setRestore(saved);
    setFile(new File([saved.fileBlob], saved.fileName, { type: 'application/pdf', lastModified: saved.fileLastModified }));
  };

  const discardSaved = () => {
    setSaved(null);
    void clearRestoreRecord().catch(() => undefined);
  };

  const close = () => {
    setFile(null);
    setRestore(undefined);
  };

  return (
    <ToolShell tool={TOOLS_CONTENT.edit} path="/edit-pdf" error={error} onClearError={() => setError(null)}>
      <div className="space-y-4">
        {saved && !file && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4" data-ajn-restore-banner="true">
            <History className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-amber-950">Continue where you left off?</p>
              <p className="truncate text-xs text-amber-800">
                {saved.fileName} · {saved.objects.length} edit{saved.objects.length === 1 ? '' : 's'} saved on this device
              </p>
            </div>
            <button type="button" onClick={continueSaved} className="min-h-[40px] rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700">
              Continue editing
            </button>
            <button type="button" onClick={discardSaved} className="min-h-[40px] rounded-xl px-3 text-sm font-semibold text-amber-800 hover:bg-amber-100">
              Discard
            </button>
          </div>
        )}

        <DropZone
          accept={`.pdf,application/pdf,${OFFICE_ACCEPT}`}
          title="Drop a PDF, Word, Excel or PowerPoint file"
          subtitle="Edit it right here and download the same format"
          buttonLabel="Select file"
          busy={checking || Boolean(file) || Boolean(office)}
          onFilesSelected={(files) => void open(files)}
        />

      </div>

      {office && (
        <Suspense fallback={null}>
          <OfficeEditor file={office.file} kind={office.kind} onClose={() => setOffice(null)} />
        </Suspense>
      )}

      {file && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[70] grid place-items-center bg-white/90" role="status">
              <div className="flex items-center gap-3 text-sm font-semibold text-gray-700">
                <Loader2 className="h-5 w-5 animate-spin text-brand" aria-hidden="true" /> Opening the editor…
              </div>
            </div>
          }
        >
          <PdfEditor initialFile={file} restore={restore as never} onClose={close} />
        </Suspense>
      )}
    </ToolShell>
  );
}
