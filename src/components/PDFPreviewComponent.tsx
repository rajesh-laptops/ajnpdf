import { useEffect, useRef, useState } from 'react';
import { FileText, Layers, Maximize2, AlertCircle, Loader2 } from 'lucide-react';

interface PDFPreviewComponentProps {
  file: File | null;
  className?: string;
}

interface PdfMetadata {
  sizeFormatted: string;
  pageCount: number;
  dimensionsText: string;
  isEncrypted: boolean;
  error?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function formatDimensions(width: number, height: number): string {
  const wPt = Math.round(width);
  const hPt = Math.round(height);
  let name = '';
  if ((wPt === 612 && hPt === 792) || (wPt === 792 && hPt === 612)) {
    name = 'US Letter';
  } else if ((wPt === 595 && hPt === 842) || (wPt === 842 && hPt === 595)) {
    name = 'A4';
  } else if ((wPt === 612 && hPt === 1008) || (wPt === 1008 && hPt === 612)) {
    name = 'US Legal';
  }

  const inW = (width / 72).toFixed(1);
  const inH = (height / 72).toFixed(1);

  if (name) {
    return `${name} (${inW} × ${inH} in / ${wPt} × ${hPt} pt)`;
  }
  return `${wPt} × ${hPt} pt (${inW} × ${inH} in)`;
}

export function PDFPreviewComponent({ file, className = '' }: PDFPreviewComponentProps) {
  const [loading, setLoading] = useState(false);
  const [meta, setMeta] = useState<PdfMetadata | null>(null);
  const [thumbLoading, setThumbLoading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!file) {
      setMeta(null);
      setLoading(false);
      setThumbLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setThumbLoading(true);

    const parseAndRender = async () => {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const { PDFDocument } = await import('pdf-lib');

        let isEncrypted = false;
        let pdfDoc: any;
        try {
          pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        } catch {
          try {
            pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: false });
          } catch (encErr) {
            isEncrypted = true;
            throw encErr;
          }
        }

        const pageCount = pdfDoc.getPageCount();
        let dimensionsText = 'Standard layout';
        if (pageCount > 0) {
          const firstPage = pdfDoc.getPage(0);
          const { width, height } = firstPage.getSize();
          dimensionsText = formatDimensions(width, height);
        }

        if (isMounted) {
          setMeta({
            sizeFormatted: formatFileSize(file.size),
            pageCount,
            dimensionsText,
            isEncrypted,
          });
        }

        // Render thumbnail using pdfjs-dist
        try {
          const pdfjsLib = await import('pdfjs-dist');
          if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
            const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
            pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
          }

          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
          const pdfJsDoc = await loadingTask.promise;
          const page = await pdfJsDoc.getPage(1);
          const viewport = page.getViewport({ scale: 0.3 });

          const canvas = canvasRef.current;
          if (canvas && isMounted) {
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            if (context && canvas) {
              await page.render({ canvasContext: context, viewport, canvas } as any).promise;
            }
          }
        } catch (thumbErr) {
          console.warn('Thumbnail rendering notice:', thumbErr);
        } finally {
          if (isMounted) {
            setThumbLoading(false);
          }
        }
      } catch (err) {
        if (isMounted) {
          setMeta({
            sizeFormatted: formatFileSize(file.size),
            pageCount: 1,
            dimensionsText: 'PDF Document',
            isEncrypted: false,
            error: err instanceof Error ? err.message : 'Could not read PDF metadata',
          });
          setThumbLoading(false);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void parseAndRender();

    return () => {
      isMounted = false;
    };
  }, [file]);

  if (!file) return null;

  return (
    <div
      className={`rounded-2xl bg-white border border-[#E6E4DF] p-4 sm:p-5 shadow-xs transition-all ${className}`}
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#E6E4DF]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#ECF5F0] text-[#2D6A4F] flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#1F2421] truncate">{file.name}</p>
            <p className="text-[11px] text-[#5C635F]">Uploaded document properties & thumbnail</p>
          </div>
        </div>

        {loading && (
          <div className="inline-flex items-center gap-1.5 text-xs text-[#5C635F] shrink-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2D6A4F]" aria-hidden="true" />
            <span>Analyzing...</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
        {/* Thumbnail Preview Box */}
        <div className="md:col-span-1 flex flex-col items-center justify-center rounded-xl bg-[#FAF9F6] border border-[#E6E4DF] p-3 min-h-[130px]">
          {thumbLoading ? (
            <div className="flex flex-col items-center justify-center py-4 gap-2 text-[#5C635F]">
              <Loader2 className="w-5 h-5 animate-spin text-[#2D6A4F]" />
              <span className="text-[10px]">Rendering preview...</span>
            </div>
          ) : (
            <div className="relative shadow-xs rounded border border-[#E6E4DF] bg-white overflow-hidden max-w-[100px]">
              <canvas ref={canvasRef} className="block w-full h-auto" />
              <div className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] text-center py-0.5 font-medium">
                Page 1
              </div>
            </div>
          )}
        </div>

        {/* Structured Metadata Table */}
        <div className="md:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#FAF9F6] border border-[#E6E4DF] p-3 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-[#5C635F] flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-[#2D6A4F]" aria-hidden="true" />
              <span>File size</span>
            </span>
            <span className="mt-2 text-sm font-semibold font-mono text-[#1F2421] truncate">
              {meta ? meta.sizeFormatted : formatFileSize(file.size)}
            </span>
          </div>

          <div className="rounded-xl bg-[#FAF9F6] border border-[#E6E4DF] p-3 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-[#5C635F] flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-[#2D6A4F]" aria-hidden="true" />
              <span>Page count</span>
            </span>
            <span className="mt-2 text-sm font-semibold font-mono text-[#1F2421]">
              {meta ? `${meta.pageCount} ${meta.pageCount === 1 ? 'page' : 'pages'}` : '...'}
            </span>
          </div>

          <div className="rounded-xl bg-[#FAF9F6] border border-[#E6E4DF] p-3 flex flex-col justify-between col-span-2 sm:col-span-1">
            <span className="text-[11px] font-medium text-[#5C635F] flex items-center gap-1">
              <Maximize2 className="w-3.5 h-3.5 text-[#2D6A4F]" aria-hidden="true" />
              <span>Dimensions</span>
            </span>
            <span className="mt-2 text-xs font-semibold text-[#1F2421] truncate" title={meta?.dimensionsText}>
              {meta ? meta.dimensionsText : '...'}
            </span>
          </div>
        </div>
      </div>

      {meta?.isEncrypted && (
        <div className="mt-3 rounded-xl bg-[#FDF2EA] border border-[#D96B27]/30 px-3 py-2 text-xs text-[#9A4212] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>This PDF is password protected. Some operations may require unlocking first.</span>
        </div>
      )}
    </div>
  );
}
