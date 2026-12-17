import { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import type { OfficeKind } from './common';

// Each editor (and its engine) loads only when that file type is opened.
const DocxEditor = lazy(() => import('./DocxEditor'));
const XlsxEditor = lazy(() => import('./XlsxEditor'));
const PptxEditor = lazy(() => import('./PptxEditor'));

export default function OfficeEditor({ file, kind, onClose }: { file: File; kind: OfficeKind; onClose: () => void }) {
  const Editor = kind === 'docx' ? DocxEditor : kind === 'xlsx' ? XlsxEditor : PptxEditor;
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[70] grid place-items-center bg-white/90" role="status">
          <div className="flex items-center gap-3 text-sm font-semibold text-gray-700">
            <Loader2 className="h-5 w-5 animate-spin text-brand" aria-hidden="true" /> Opening the editor…
          </div>
        </div>
      }
    >
      <Editor file={file} onClose={onClose} />
    </Suspense>
  );
}
