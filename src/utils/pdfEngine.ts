import type * as PdfJsTypes from 'pdfjs-dist';
import { SITE_CONFIG } from '../config/site';

export type ErrorStage =
  | 'VALIDATE'
  | 'READ_FILE'
  | 'LOAD_LIBRARY'
  | 'PARSE_PDF'
  | 'RENDER'
  | 'BUILD_OUTPUT'
  | 'SAVE';

export type ErrorCode =
  | 'PASSWORD'
  | 'INVALID_PDF'
  | 'UNSUPPORTED_TYPE'
  | 'TOO_LARGE'
  | 'LIBRARY_LOAD'
  | 'OUT_OF_MEMORY'
  | 'WRONG_PASSWORD'
  | 'NO_PASSWORD'
  | 'ENGINE_FAILED'
  | 'INVALID_INPUT'
  | 'TOO_MANY_PAGES'
  | 'NO_TEXT'
  | 'UNKNOWN';

export class AppError extends Error {
  stage: ErrorStage;
  code: ErrorCode;
  userMessage: string;
  cause?: unknown;

  constructor(stage: ErrorStage, code: ErrorCode, userMessage: string, cause?: unknown) {
    super(userMessage);
    this.name = 'AppError';
    this.stage = stage;
    this.code = code;
    this.userMessage = userMessage;
    this.cause = cause;
  }
}

export function classifyError(tool: string, stage: ErrorStage, err: unknown): AppError {
  if (err instanceof AppError) {
    console.error('[AJN PDF]', tool, err.stage, err.code, err.cause || err);
    return err;
  }
  if (isAbortError(err)) {
    return new AppError(stage, 'UNKNOWN', 'Operation cancelled.', err);
  }

  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  let code: ErrorCode = 'UNKNOWN';
  let userMessage = 'Something went wrong while processing this file. Please try again or try a different file.';

  if (
    name === 'PasswordException' ||
    name === 'EncryptedPDFError' ||
    lower.includes('password') ||
    lower.includes('encrypted') ||
    lower.includes('encrypt') ||
    lower.includes('incorrect password') ||
    lower.includes('owner password')
  ) {
    code = 'PASSWORD';
    userMessage = 'This PDF is password protected. Please unlock it first and try again.';
  } else if (
    name === 'InvalidPDFException' ||
    lower.includes('invalid pdf') ||
    lower.includes('no pdf header') ||
    lower.includes('failed to parse') ||
    lower.includes('corrupt') ||
    lower.includes('stream must have') ||
    lower.includes('unexpected end') ||
    lower.includes('missing pdf header') ||
    lower.includes('not a pdf')
  ) {
    code = 'INVALID_PDF';
    userMessage = 'This file does not look like a valid PDF, or it is damaged. Try Repair PDF, then use the repaired copy.';
  } else if (
    lower.includes('out of memory') ||
    lower.includes('allocation failed') ||
    lower.includes('array buffer') ||
    lower.includes('rangeerror')
  ) {
    code = 'OUT_OF_MEMORY';
    userMessage = 'Your device ran out of memory. Try fewer or smaller files, or use a computer.';
  } else if (
    lower.includes('exceeds') ||
    lower.includes('larger than') ||
    lower.includes('100 mb')
  ) {
    code = 'TOO_LARGE';
    userMessage = 'This file is larger than 100 MB.';
  } else if (lower.includes('not supported') || lower.includes('unsupported')) {
    if (lower.includes('heic') || lower.includes('heif')) {
      code = 'UNSUPPORTED_TYPE';
      userMessage =
        'HEIC photos are not supported yet. On iPhone, set Camera format to Most Compatible, or convert the photo to JPG first.';
    } else {
      code = 'UNSUPPORTED_TYPE';
      userMessage =
        'This file type is not supported. Please use PDF (or JPG, PNG, WebP for the image tool).';
    }
  }

  console.error('[AJN PDF]', tool, stage, code, err);
  return new AppError(stage, code, userMessage, err);
}

async function loadLib<T>(name: string, importFn: () => Promise<T>): Promise<T> {
  try {
    return await importFn();
  } catch (err1) {
    console.warn(`[AJN PDF] Failed to load module ${name}, retrying in 500ms...`, err1);
    await new Promise((r) => setTimeout(r, 500));
    try {
      return await importFn();
    } catch (err2) {
      console.error('[AJN PDF]', name, 'LOAD_LIBRARY', 'LIBRARY_LOAD', err2);
      throw new AppError(
        'LOAD_LIBRARY',
        'LIBRARY_LOAD',
        'A required component failed to load. Please refresh the page and try again.',
        err2
      );
    }
  }
}

let workerConfigured = false;

export async function getPdfLib() {
  const mod = await loadLib('pdf-lib', () => import('pdf-lib'));
  return mod;
}

export async function getPdfJs() {
  const pdfjsLib = await loadLib('pdfjs-dist', () => import('pdfjs-dist'));
  if (!workerConfigured && typeof window !== 'undefined') {
    try {
      const workerMod = await loadLib('pdfjs-dist-worker', () =>
        import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      );
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
      workerConfigured = true;
    } catch (err) {
      console.error('[AJN PDF]', 'pdfjs', 'LOAD_LIBRARY', 'LIBRARY_LOAD', err);
    }
  }
  return pdfjsLib;
}

async function getJSZip() {
  const mod = await loadLib('jszip', () => import('jszip'));
  return mod.default;
}

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const mod = await loadLib('file-saver', () => import('file-saver'));
  const save = mod.saveAs ?? mod.default;
  save(blob, filename);
}

export interface PdfPreviewSession {
  numPages: number;
  renderPage: (
    pageNum: number,
    canvas: HTMLCanvasElement,
    targetScale?: number
  ) => Promise<{ width: number; height: number }>;
  cleanup: () => Promise<void>;
}

export async function createPdfPreviewSession(blob: Blob): Promise<PdfPreviewSession> {
  const [pdfjsLib, buffer] = await Promise.all([getPdfJs(), blob.arrayBuffer()]);
  const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const numPages = pdfDoc.numPages;

  return {
    numPages,
    renderPage: async (pageNum: number, canvas: HTMLCanvasElement, targetScale = 1.0) => {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const effectiveScale = targetScale * Math.min(2.0, dpr);
      const viewport = page.getViewport({ scale: effectiveScale });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(baseViewport.width * targetScale)}px`;
      canvas.style.height = `${Math.floor(baseViewport.height * targetScale)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize canvas context');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      page.cleanup();

      return {
        width: baseViewport.width,
        height: baseViewport.height,
      };
    },
    cleanup: async () => {
      await pdfDoc.cleanup().catch(() => undefined);
      await pdfDoc.loadingTask.destroy().catch(() => undefined);
    },
  };
}

export async function shareFileOrLink(
  blob: Blob | null,
  filename: string,
  title?: string
): Promise<{ success: boolean; method: 'native' | 'clipboard' | 'fallback' }> {
  if (typeof navigator === 'undefined') return { success: false, method: 'fallback' };

  if (blob) {
    const mimeType =
      blob.type || (filename.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: title || filename,
          text: `${filename} processed on ${SITE_CONFIG.name}`,
        });
        return { success: true, method: 'native' };
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, method: 'native' };
      }
    }
  }

  if (navigator.share) {
    try {
      await navigator.share({
        title: title || filename,
        text: `Securely process and manage PDFs directly in your browser with ${SITE_CONFIG.name}:`,
        url: typeof window !== 'undefined' ? window.location.href : SITE_CONFIG.url,
      });
      return { success: true, method: 'native' };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, method: 'native' };
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      const url = typeof window !== 'undefined' ? window.location.href : SITE_CONFIG.url;
      await navigator.clipboard.writeText(url);
      return { success: true, method: 'clipboard' };
    } catch {
      // ignore
    }
  }

  return { success: false, method: 'fallback' };
}

export interface InspectedPdf {
  id: string;
  file: File;
  name: string;
  size: number;
  pageCount: number;
  thumbnailUrl: string;
}

export interface PageThumbnail {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

export type CompressionPreset = 'best' | 'recommended' | 'extreme' | 'low';
export type CompressionMode = 'auto' | 'manual';

export interface CompressOptions {
  mode: CompressionMode;
  preset?: CompressionPreset;
  targetSizeBytes?: number;
}

export interface CompressResult {
  bytes: Uint8Array;
  originalSize: number;
  newSize: number;
  savedPercent: number;
  alreadyOptimized: boolean;
  pageCount: number;
  filename: string;
  targetSizeAchieved?: boolean;
  targetSizeBytes?: number;
}

export type ImagePageSize = 'a4' | 'letter' | 'fit';
export type ImageOrientation = 'auto' | 'portrait' | 'landscape';
export type ImageMargin = 'none' | 'small' | 'big';

export interface ImageItem {
  id: string;
  file: File;
  name: string;
  size: number;
  previewUrl: string;
  rotation: 0 | 90 | 180 | 270;
  width: number;
  height: number;
}

export interface RenderedJpgPage {
  pageNumber: number;
  blob: Blob;
  url: string;
  size: number;
  width: number;
  height: number;
  filename: string;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${sizes[i]}`;
}

export function yieldToMain(): Promise<void> {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        setTimeout(resolve, 0);
      });
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Operation cancelled by user.', 'AbortError');
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

async function hasPdfHeader(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 1024);
    const buffer = await slice.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let ascii = '';
    for (let i = 0; i < bytes.length; i++) {
      ascii += String.fromCharCode(bytes[i]);
    }
    return ascii.includes('%PDF-');
  } catch {
    return false;
  }
}

export async function validatePdfFile(file: File): Promise<void> {
  if (file.size === 0) {
    throw new AppError('VALIDATE', 'INVALID_PDF', `"${file.name}" is empty (0 bytes).`);
  }
  if (file.size > SITE_CONFIG.maxFileSizeBytes) {
    throw new AppError('VALIDATE', 'TOO_LARGE', `"${file.name}" exceeds the 100 MB per-file limit.`);
  }

  const ext = file.name.toLowerCase().split('.').pop() || '';
  const hasHeader = await hasPdfHeader(file);

  if (ext !== 'pdf' && !hasHeader) {
    throw new AppError('VALIDATE', 'INVALID_PDF', `"${file.name}" does not look like a valid PDF.`);
  }
}

async function detectImageMagic(file: File): Promise<'jpeg' | 'png' | 'webp' | 'heic' | null> {
  try {
    const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    if (bytes.length < 4) return null;

    if (bytes.length >= 12) {
      const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
      if (boxType === 'ftyp') {
        const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
        if (
          brand.includes('heic') ||
          brand.includes('heif') ||
          brand.includes('mif') ||
          brand.includes('msf')
        ) {
          return 'heic';
        }
      }
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'png';
    }
    // WebP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'webp';
    }

    return null;
  } catch {
    return null;
  }
}

const MAX_CANVAS_SIDE = 4096;
const MAX_IMAGE_EMBED_SIDE = 3000;

async function renderPdfPageToDataUrl(
  pdfDoc: PdfJsTypes.PDFDocumentProxy,
  pageNum: number,
  targetWidth = 200
): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNum);
  const baseViewport = page.getViewport({ scale: 1 });
  const rawScale = Math.max(0.2, targetWidth / Math.max(1, baseViewport.width));
  const maxBaseSide = Math.max(baseViewport.width, baseViewport.height);
  const scale =
    maxBaseSide * rawScale > MAX_CANVAS_SIDE
      ? MAX_CANVAS_SIDE / Math.max(1, maxBaseSide)
      : rawScale;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context init failed.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    return {
      dataUrl,
      width: baseViewport.width,
      height: baseViewport.height,
    };
  } finally {
    page.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function inspectPdfFile(file: File): Promise<InspectedPdf> {
  try {
    await validatePdfFile(file);
  } catch (err) {
    throw classifyError('inspectPdfFile', 'VALIDATE', err);
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (err) {
    throw classifyError('inspectPdfFile', 'READ_FILE', err);
  }

  const u8 = new Uint8Array(buffer);

  let pdfDoc: PdfJsTypes.PDFDocumentProxy | null = null;
  try {
    const pdfjsLib = await getPdfJs();
    const loadingTask = pdfjsLib.getDocument({ data: u8.slice() });
    pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;

    if (pageCount < 1) {
      throw new AppError('PARSE_PDF', 'INVALID_PDF', 'This PDF contains zero pages.');
    }

    // Check encryption via pdf-lib without ignoreEncryption to catch passwords
    const { PDFDocument } = await getPdfLib();
    try {
      await PDFDocument.load(u8.slice());
    } catch (encErr) {
      const msg = encErr instanceof Error ? encErr.message.toLowerCase() : '';
      if (msg.includes('encrypt') || msg.includes('password') || msg.includes('decrypt')) {
        throw new AppError(
          'PARSE_PDF',
          'PASSWORD',
          'This PDF is password protected. Please unlock it first and try again.',
          encErr
        );
      }
    }

    let thumbnailUrl = '';
    try {
      const rendered = await renderPdfPageToDataUrl(pdfDoc, 1, 200);
      thumbnailUrl = rendered.dataUrl;
    } catch {
      // Non-blocking thumbnail fallback
    }

    return {
      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      file,
      name: file.name,
      size: file.size,
      pageCount,
      thumbnailUrl,
    };
  } catch (err) {
    throw classifyError('inspectPdfFile', 'PARSE_PDF', err);
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => undefined);
      await pdfDoc.loadingTask.destroy().catch(() => undefined);
    }
  }
}

export async function renderSplitThumbnails(
  file: File,
  maxPreviewPages: number,
  onThumb: (thumb: PageThumbnail) => void,
  signal: AbortSignal
): Promise<void> {
  let pdfDoc: PdfJsTypes.PDFDocumentProxy | null = null;
  try {
    const [pdfjsLib, buffer] = await Promise.all([getPdfJs(), file.arrayBuffer()]);
    if (signal.aborted) return;

    pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    const count = Math.min(pdfDoc.numPages, maxPreviewPages);

    for (let i = 1; i <= count; i++) {
      if (signal.aborted) break;
      try {
        const rendered = await renderPdfPageToDataUrl(pdfDoc, i, 180);
        if (signal.aborted) break;
        onThumb({
          pageNumber: i,
          dataUrl: rendered.dataUrl,
          width: rendered.width,
          height: rendered.height,
        });
      } catch {
        // Tolerant to failed thumbnail per page
      }
      if (i % 3 === 0) {
        await yieldToMain();
      }
    }
  } catch (err) {
    console.error('[AJN PDF]', 'renderSplitThumbnails', 'RENDER', 'UNKNOWN', err);
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => undefined);
      await pdfDoc.loadingTask.destroy().catch(() => undefined);
    }
  }
}

export async function mergePdfFiles(
  items: InspectedPdf[],
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; totalPages: number; filename: string }> {
  try {
    throwIfAborted(signal);
    const { PDFDocument } = await getPdfLib();
    const mergedPdf = await PDFDocument.create();
    const totalFiles = items.length;
    let totalPages = 0;

    for (let idx = 0; idx < totalFiles; idx++) {
      throwIfAborted(signal);
      const item = items[idx];
      onProgress(
        Math.round((idx / totalFiles) * 90),
        `Merging "${item.name}" (${idx + 1} of ${totalFiles})...`
      );
      await yieldToMain();
      throwIfAborted(signal);

      const buffer = await item.file.arrayBuffer();
      const u8 = new Uint8Array(buffer);
      const srcDoc = await PDFDocument.load(u8.slice());
      const indices = srcDoc.getPageIndices();
      const copiedPages = await mergedPdf.copyPages(srcDoc, indices);

      for (const page of copiedPages) {
        mergedPdf.addPage(page);
        totalPages++;
      }
    }

    throwIfAborted(signal);
    onProgress(95, 'Finalizing merged.pdf...');
    await yieldToMain();
    throwIfAborted(signal);

    const bytes = await mergedPdf.save();
    onProgress(100, 'Complete');

    return {
      bytes,
      totalPages,
      filename: 'merged.pdf',
    };
  } catch (err) {
    throw classifyError('mergePdfFiles', 'BUILD_OUTPUT', err);
  }
}

export interface ParsedRangeGroup {
  label: string;
  pages: number[];
}

export function parsePageRanges(
  input: string,
  totalPages: number
): { valid: boolean; groups: ParsedRangeGroup[]; allPages: number[]; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      valid: false,
      groups: [],
      allPages: [],
      error: 'Enter at least one page or range (for example: 1-3, 5, 8-10).',
    };
  }

  const tokens = trimmed.split(',').map((t) => t.trim());
  if (tokens.some((t) => t === '')) {
    return {
      valid: false,
      groups: [],
      allPages: [],
      error: 'Remove trailing or empty commas in your page range.',
    };
  }

  const groups: ParsedRangeGroup[] = [];
  const allPages: number[] = [];
  const seen = new Set<number>();

  for (const token of tokens) {
    const singleMatch = /^(\d+)$/.exec(token);
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);

    if (singleMatch) {
      const p = Number(singleMatch[1]);
      if (p < 1 || p > totalPages) {
        return {
          valid: false,
          groups: [],
          allPages: [],
          error: `Page ${p} is out of bounds. This document has ${totalPages} page${totalPages === 1 ? '' : 's'}.`,
        };
      }
      if (seen.has(p)) {
        return {
          valid: false,
          groups: [],
          allPages: [],
          error: `Page ${p} is listed more than once.`,
        };
      }
      seen.add(p);
      groups.push({ label: `page-${p}`, pages: [p] });
      allPages.push(p);
    } else if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return {
          valid: false,
          groups: [],
          allPages: [],
          error: `Range "${token}" is out of bounds. Valid pages are 1 to ${totalPages}.`,
        };
      }
      if (start > end) {
        return {
          valid: false,
          groups: [],
          allPages: [],
          error: `Invalid range "${token}". Start page must be less than or equal to end page.`,
        };
      }
      const pages: number[] = [];
      for (let p = start; p <= end; p++) {
        if (seen.has(p)) {
          return {
            valid: false,
            groups: [],
            allPages: [],
            error: `Page ${p} appears in overlapping ranges.`,
          };
        }
        seen.add(p);
        pages.push(p);
        allPages.push(p);
      }
      groups.push({ label: `pages-${start}-${end}`, pages });
    } else {
      return {
        valid: false,
        groups: [],
        allPages: [],
        error: `Invalid syntax near "${token}". Use numbers and hyphens like 1-3, 5.`,
      };
    }
  }

  return { valid: true, groups, allPages };
}

export async function splitPdfFile(
  item: InspectedPdf,
  options:
    | { mode: 'ranges'; rangeInput: string; combineRanges: boolean }
    | { mode: 'every-page' }
    | { mode: 'every-n'; chunkSize: number },
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<{
  blob: Blob;
  filename: string;
  isZip: boolean;
  outputCount: number;
}> {
  try {
    throwIfAborted(signal);
    const [{ PDFDocument }, JSZip, buffer] = await Promise.all([
      getPdfLib(),
      getJSZip(),
      item.file.arrayBuffer(),
    ]);
    throwIfAborted(signal);

    const u8 = new Uint8Array(buffer);
    const srcDoc = await PDFDocument.load(u8.slice());
    const totalPages = srcDoc.getPageCount();
    const baseName = item.name.replace(/\.pdf$/i, '') || 'document';

    let groups: ParsedRangeGroup[] = [];

    if (options.mode === 'ranges') {
      const parsed = parsePageRanges(options.rangeInput, totalPages);
      if (!parsed.valid) {
        throw new AppError('PARSE_PDF', 'INVALID_PDF', parsed.error || 'Invalid page range.');
      }
      if (options.combineRanges || parsed.groups.length === 1) {
        groups = [
          {
            label: `${baseName}-extracted`,
            pages: parsed.allPages,
          },
        ];
      } else {
        groups = parsed.groups.map((g, idx) => ({
          label: `split-${idx + 1}`,
          pages: g.pages,
        }));
      }
    } else if (options.mode === 'every-page') {
      for (let p = 1; p <= totalPages; p++) {
        groups.push({ label: `split-${p}`, pages: [p] });
      }
    } else {
      if (!Number.isFinite(options.chunkSize) || Math.floor(options.chunkSize) < 1) {
        throw new AppError('PARSE_PDF', 'INVALID_PDF', 'Pages per file must be at least 1.');
      }
      const n = Math.min(totalPages, Math.floor(options.chunkSize));
      let chunkIndex = 1;
      for (let start = 1; start <= totalPages; start += n) {
        const end = Math.min(totalPages, start + n - 1);
        const pages: number[] = [];
        for (let p = start; p <= end; p++) pages.push(p);
        groups.push({
          label: `split-${chunkIndex}`,
          pages,
        });
        chunkIndex++;
      }
    }

    if (groups.length === 1) {
      throwIfAborted(signal);
      onProgress(45, 'Extracting selected pages...');
      await yieldToMain();
      throwIfAborted(signal);

      const outDoc = await PDFDocument.create();
      const indices = groups[0].pages.map((p) => p - 1);
      const copied = await outDoc.copyPages(srcDoc, indices);
      for (const page of copied) {
        outDoc.addPage(page);
      }
      onProgress(92, 'Saving PDF...');
      const bytes = await outDoc.save();
      throwIfAborted(signal);
      onProgress(100, 'Complete');
      const copy = new Uint8Array(bytes);
      return {
        blob: new Blob([copy], { type: 'application/pdf' }),
        filename: `${baseName}-extracted.pdf`,
        isZip: false,
        outputCount: 1,
      };
    }

    const zip = new JSZip();
    for (let i = 0; i < groups.length; i++) {
      throwIfAborted(signal);
      const group = groups[i];
      onProgress(
        Math.round((i / groups.length) * 85),
        `Creating file ${i + 1} of ${groups.length}...`
      );
      await yieldToMain();
      throwIfAborted(signal);

      const outDoc = await PDFDocument.create();
      const indices = group.pages.map((p) => p - 1);
      const copied = await outDoc.copyPages(srcDoc, indices);
      for (const page of copied) {
        outDoc.addPage(page);
      }
      const bytes = await outDoc.save();
      zip.file(`split-${i + 1}.pdf`, bytes);
    }

    throwIfAborted(signal);
    onProgress(92, 'Packaging ZIP archive...');
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    throwIfAborted(signal);
    onProgress(100, 'Complete');

    return {
      blob: zipBlob,
      filename: `${baseName}-split.zip`,
      isZip: true,
      outputCount: groups.length,
    };
  } catch (err) {
    throw classifyError('splitPdfFile', 'BUILD_OUTPUT', err);
  }
}

export async function compressPdfFile(
  item: InspectedPdf,
  optionsOrPreset: CompressionPreset | CompressOptions,
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<CompressResult> {
  const options: CompressOptions =
    typeof optionsOrPreset === 'string'
      ? { mode: 'auto', preset: optionsOrPreset }
      : optionsOrPreset;

  const QUALITY_TIERS: { scale: number; quality: number; label: string }[] = [
    { scale: 1.5, quality: 0.88, label: 'Best Quality (1.5x · 88%)' },
    { scale: 1.3, quality: 0.84, label: 'High Quality (1.3x · 84%)' },
    { scale: 1.1, quality: 0.78, label: 'Standard High (1.1x · 78%)' },
    { scale: 1.0, quality: 0.72, label: 'Balanced (1.0x · 72%)' },
    { scale: 0.9, quality: 0.65, label: 'Medium (0.9x · 65%)' },
    { scale: 0.8, quality: 0.58, label: 'High Compression (0.8x · 58%)' },
    { scale: 0.7, quality: 0.50, label: 'Compact (0.7x · 50%)' },
    { scale: 0.6, quality: 0.44, label: 'Extra Compact (0.6x · 44%)' },
    { scale: 0.5, quality: 0.38, label: 'Extreme (0.5x · 38%)' },
  ];

  let selectedTierIndex = 0; // Default: Best Quality

  if (options.mode === 'auto') {
    const preset = options.preset || 'best';
    if (preset === 'best' || preset === 'low') {
      selectedTierIndex = 0; // scale 1.5, quality 0.88 (Best quality setup)
    } else if (preset === 'recommended') {
      selectedTierIndex = 3; // scale 1.0, quality 0.72 (Balanced)
    } else {
      selectedTierIndex = 6; // scale 0.7, quality 0.50 (Maximum compression)
    }
  }

  const baseName = item.name.replace(/\.pdf$/i, '') || 'document';
  let pdfJsDoc: PdfJsTypes.PDFDocumentProxy | null = null;

  try {
    throwIfAborted(signal);
    const [{ PDFDocument }, pdfjsLib, originalBuffer] = await Promise.all([
      getPdfLib(),
      getPdfJs(),
      item.file.arrayBuffer(),
    ]);
    throwIfAborted(signal);

    const originalBytes = new Uint8Array(originalBuffer);
    pdfJsDoc = await pdfjsLib.getDocument({ data: originalBytes.slice() }).promise;
    const totalPages = pdfJsDoc.numPages;

    const outDoc = await PDFDocument.create();

    // In manual mode, calibrate the best quality tier that fits the target byte budget
    const targetBytes = options.targetSizeBytes;
    let accumulatedImageBytes = 0;

    if (options.mode === 'manual' && targetBytes && targetBytes > 0) {
      onProgress(5, 'Calibrating best quality for target size...');
      const estimatedPdfOverhead = 1200 + totalPages * 350;
      const imageBudget = Math.max(1024 * totalPages, targetBytes - estimatedPdfOverhead);
      const budgetPerPage = Math.floor(imageBudget / totalPages);

      // Calibrate using page 1
      try {
        const page1 = await pdfJsDoc.getPage(1);
        const ptViewport1 = page1.getViewport({ scale: 1.0 });

        // Test candidate tiers starting from highest quality to find best match
        let bestFitTier = QUALITY_TIERS.length - 1;
        for (let t = 0; t < QUALITY_TIERS.length; t++) {
          const tier = QUALITY_TIERS[t];
          const rawScale = tier.scale;
          const maxDim = Math.max(ptViewport1.width * rawScale, ptViewport1.height * rawScale);
          const effectiveScale = maxDim > MAX_CANVAS_SIDE ? rawScale * (MAX_CANVAS_SIDE / maxDim) : rawScale;
          const vp = page1.getViewport({ scale: effectiveScale });

          const testCanvas = document.createElement('canvas');
          testCanvas.width = Math.max(1, Math.floor(vp.width));
          testCanvas.height = Math.max(1, Math.floor(vp.height));
          const testCtx = testCanvas.getContext('2d');
          if (testCtx) {
            testCtx.fillStyle = '#FFFFFF';
            testCtx.fillRect(0, 0, testCanvas.width, testCanvas.height);
            await page1.render({ canvasContext: testCtx, viewport: vp, canvas: testCanvas }).promise;
            const blobSize = await new Promise<number>((res) => {
              testCanvas.toBlob((b) => res(b ? b.size : budgetPerPage), 'image/jpeg', tier.quality);
            });
            testCanvas.width = 0;
            testCanvas.height = 0;

            if (blobSize <= budgetPerPage * 1.05) {
              bestFitTier = t;
              break;
            }
          }
        }
        page1.cleanup();
        selectedTierIndex = bestFitTier;
      } catch {
        // Fallback to balanced if calibration has error
        selectedTierIndex = 3;
      }
    }

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      throwIfAborted(signal);

      // In manual mode, dynamically adjust tier if remaining pages need tighter budget
      if (options.mode === 'manual' && targetBytes && targetBytes > 0 && pageNum > 1) {
        const estimatedPdfOverhead = 1200 + totalPages * 350;
        const totalImageBudget = Math.max(1024 * totalPages, targetBytes - estimatedPdfOverhead);
        const remainingBudget = totalImageBudget - accumulatedImageBytes;
        const remainingPages = totalPages - (pageNum - 1);
        const dynamicBudgetPerPage = remainingBudget / remainingPages;

        // If running over budget, step down quality tier gracefully
        if (dynamicBudgetPerPage < 25 * 1024 && selectedTierIndex < QUALITY_TIERS.length - 1) {
          selectedTierIndex = Math.min(QUALITY_TIERS.length - 1, selectedTierIndex + 1);
        }
      }

      const activeTier = QUALITY_TIERS[selectedTierIndex];
      const requestedScale = activeTier.scale;
      const quality = activeTier.quality;

      onProgress(
        Math.round(10 + ((pageNum - 1) / totalPages) * 80),
        `Compressing page ${pageNum} of ${totalPages} (${activeTier.label.split(' ')[0]})...`
      );
      await yieldToMain();
      throwIfAborted(signal);

      const page = await pdfJsDoc.getPage(pageNum);
      const ptViewport = page.getViewport({ scale: 1.0 });
      const rawRenderViewport = page.getViewport({ scale: requestedScale });
      const maxRenderDim = Math.max(rawRenderViewport.width, rawRenderViewport.height);
      const effectiveScale =
        maxRenderDim > MAX_CANVAS_SIDE
          ? requestedScale * (MAX_CANVAS_SIDE / maxRenderDim)
          : requestedScale;
      const renderViewport = page.getViewport({ scale: effectiveScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));

      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas context init failed.');
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        }).promise;
        throwIfAborted(signal);

        const jpegBlob: Blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error('Failed to encode compressed page image.'));
            },
            'image/jpeg',
            quality
          );
        });

        accumulatedImageBytes += jpegBlob.size;
        const jpegBytes = await jpegBlob.arrayBuffer();
        const embeddedJpg = await outDoc.embedJpg(jpegBytes);

        const newPage = outDoc.addPage([ptViewport.width, ptViewport.height]);
        newPage.drawImage(embeddedJpg, {
          x: 0,
          y: 0,
          width: ptViewport.width,
          height: ptViewport.height,
        });
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    throwIfAborted(signal);
    onProgress(95, 'Finalizing compressed PDF...');
    await yieldToMain();
    throwIfAborted(signal);

    const compressedBytes = await outDoc.save();
    onProgress(100, 'Complete');

    const originalSize = originalBytes.length;
    const newSize = compressedBytes.length;

    if (newSize >= originalSize) {
      return {
        bytes: originalBytes,
        originalSize,
        newSize: originalSize,
        savedPercent: 0,
        alreadyOptimized: true,
        pageCount: totalPages,
        filename: `${baseName}-original.pdf`,
        targetSizeAchieved: targetBytes ? originalSize <= targetBytes : undefined,
        targetSizeBytes: targetBytes,
      };
    }

    const savedPercent = Math.max(
      1,
      Math.min(99, Math.round(((originalSize - newSize) / originalSize) * 100))
    );

    return {
      bytes: compressedBytes,
      originalSize,
      newSize,
      savedPercent,
      alreadyOptimized: false,
      pageCount: totalPages,
      filename: `${baseName}-compressed.pdf`,
      targetSizeAchieved: targetBytes ? newSize <= targetBytes : undefined,
      targetSizeBytes: targetBytes,
    };
  } catch (err) {
    throw classifyError('compressPdfFile', 'RENDER', err);
  } finally {
    if (pdfJsDoc) {
      await pdfJsDoc.cleanup().catch(() => undefined);
      await pdfJsDoc.loadingTask.destroy().catch(() => undefined);
    }
  }
}

async function decodeUprightImageDimensions(
  file: File,
  previewUrl: string
): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const width = bitmap.width;
      const height = bitmap.height;
      bitmap.close();
      return { width, height };
    } catch {
      // Fallback
    }
  }

  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = previewUrl;
  });
}

export async function inspectImageFile(original: File): Promise<ImageItem> {
  let file = original;
  if (file.size === 0) {
    throw new AppError('VALIDATE', 'INVALID_PDF', `"${file.name}" is empty (0 bytes).`);
  }
  if (file.size > SITE_CONFIG.maxFileSizeBytes) {
    throw new AppError('VALIDATE', 'TOO_LARGE', `"${file.name}" exceeds the 100 MB per-file limit.`);
  }

  let magic = await detectImageMagic(file);
  if (magic === 'heic') {
    try {
      const { convertHeicToJpeg } = await import('./heic');
      file = await convertHeicToJpeg(file);
      magic = 'jpeg';
    } catch (err) {
      throw new AppError(
        'VALIDATE',
        'UNSUPPORTED_TYPE',
        'This HEIC photo could not be converted. On iPhone, set Camera format to Most Compatible, or share the photo as JPG.',
        err
      );
    }
  }
  if (!magic) {
    throw new AppError(
      'VALIDATE',
      'UNSUPPORTED_TYPE',
      `"${file.name}" is not a supported image. Please use JPG, PNG, or WebP.`
    );
  }

  const previewUrl = URL.createObjectURL(file);

  try {
    const dims = await decodeUprightImageDimensions(file, previewUrl);
    if (dims.width < 1 || dims.height < 1) {
      throw new Error('Invalid image dimensions.');
    }
    return {
      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      file,
      name: file.name,
      size: file.size,
      previewUrl,
      rotation: 0,
      width: dims.width,
      height: dims.height,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw classifyError('inspectImageFile', 'READ_FILE', err);
  }
}

async function renderImageToEmbeddableBytes(
  item: ImageItem
): Promise<{ bytes: ArrayBuffer; format: 'jpg' | 'png'; width: number; height: number }> {
  const isPng = item.file.type === 'image/png' || item.name.toLowerCase().endsWith('.png');

  let bitmap: ImageBitmap | null = null;
  let htmlImg: HTMLImageElement | null = null;
  let srcWidth = item.width;
  let srcHeight = item.height;

  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(item.file, { imageOrientation: 'from-image' });
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
    } catch {
      bitmap = null;
    }
  }

  if (!bitmap) {
    htmlImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed.'));
      el.src = item.previewUrl;
    });
    srcWidth = htmlImg.naturalWidth;
    srcHeight = htmlImg.naturalHeight;
  }

  const swap = item.rotation === 90 || item.rotation === 270;
  const orientedW = swap ? srcHeight : srcWidth;
  const orientedH = swap ? srcWidth : srcHeight;

  const maxSide = Math.max(orientedW, orientedH);
  const scale = maxSide > MAX_IMAGE_EMBED_SIDE ? MAX_IMAGE_EMBED_SIDE / maxSide : 1;

  const outWidth = Math.max(1, Math.round(orientedW * scale));
  const outHeight = Math.max(1, Math.round(orientedH * scale));
  const drawSrcW = Math.max(1, Math.round(srcWidth * scale));
  const drawSrcH = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context failed.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outWidth, outHeight);

    ctx.translate(outWidth / 2, outHeight / 2);
    ctx.rotate((item.rotation * Math.PI) / 180);
    if (bitmap) {
      ctx.drawImage(bitmap, -drawSrcW / 2, -drawSrcH / 2, drawSrcW, drawSrcH);
    } else if (htmlImg) {
      ctx.drawImage(htmlImg, -drawSrcW / 2, -drawSrcH / 2, drawSrcW, drawSrcH);
    }

    const outputMime = isPng ? 'image/png' : 'image/jpeg';
    const blob: Blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image encoding failed.'))),
        outputMime,
        0.92
      );
    });

    return {
      bytes: await blob.arrayBuffer(),
      format: isPng ? 'png' : 'jpg',
      width: outWidth,
      height: outHeight,
    };
  } finally {
    if (bitmap) bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function imagesToPdf(
  items: ImageItem[],
  options: {
    pageSize: ImagePageSize;
    orientation: ImageOrientation;
    margin: ImageMargin;
  },
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; pageCount: number; filename: string }> {
  try {
    throwIfAborted(signal);
    const { PDFDocument } = await getPdfLib();
    const pdfDoc = await PDFDocument.create();
    const marginPtsMap: Record<ImageMargin, number> = {
      none: 0,
      small: 24,
      big: 48,
    };
    const margin = marginPtsMap[options.margin];

    for (let i = 0; i < items.length; i++) {
      throwIfAborted(signal);
      const item = items[i];
      onProgress(
        Math.round((i / items.length) * 90),
        `Adding image ${i + 1} of ${items.length}...`
      );
      await yieldToMain();
      throwIfAborted(signal);

      const prepared = await renderImageToEmbeddableBytes(item);
      throwIfAborted(signal);

      const embedded =
        prepared.format === 'png'
          ? await pdfDoc.embedPng(prepared.bytes)
          : await pdfDoc.embedJpg(prepared.bytes);

      const imgW = prepared.width;
      const imgH = prepared.height;

      let pageW: number;
      let pageH: number;

      if (options.pageSize === 'fit') {
        pageW = imgW + margin * 2;
        pageH = imgH + margin * 2;
      } else {
        const baseW = options.pageSize === 'a4' ? 595.28 : 612;
        const baseH = options.pageSize === 'a4' ? 841.89 : 792;

        const isLandscape =
          options.orientation === 'landscape' ||
          (options.orientation === 'auto' && imgW > imgH);

        pageW = isLandscape ? baseH : baseW;
        pageH = isLandscape ? baseW : baseH;
      }

      const page = pdfDoc.addPage([pageW, pageH]);
      const availW = Math.max(10, pageW - margin * 2);
      const availH = Math.max(10, pageH - margin * 2);

      const scale =
        options.pageSize === 'fit' ? 1 : Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      page.drawImage(embedded, {
        x,
        y,
        width: drawW,
        height: drawH,
      });
    }

    throwIfAborted(signal);
    onProgress(95, 'Generating images.pdf...');
    await yieldToMain();
    throwIfAborted(signal);

    const bytes = await pdfDoc.save();
    onProgress(100, 'Complete');

    return {
      bytes,
      pageCount: items.length,
      filename: 'images.pdf',
    };
  } catch (err) {
    throw classifyError('imagesToPdf', 'BUILD_OUTPUT', err);
  }
}

export async function pdfToJpgPages(
  item: InspectedPdf,
  qualityMode: 'normal' | 'high',
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<RenderedJpgPage[]> {
  const quality = qualityMode === 'high' ? 0.95 : 0.85;
  const targetScale = qualityMode === 'high' ? 3.0 : 2.0;
  let pdfJsDoc: PdfJsTypes.PDFDocumentProxy | null = null;
  const results: RenderedJpgPage[] = [];

  try {
    throwIfAborted(signal);
    const [pdfjsLib, buffer] = await Promise.all([getPdfJs(), item.file.arrayBuffer()]);
    throwIfAborted(signal);

    pdfJsDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    const totalPages = pdfJsDoc.numPages;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      throwIfAborted(signal);
      onProgress(
        Math.round(((pageNum - 1) / totalPages) * 95),
        `Rendering page ${pageNum} of ${totalPages}...`
      );
      await yieldToMain();
      throwIfAborted(signal);

      const page = await pdfJsDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxBaseSide = Math.max(baseViewport.width, baseViewport.height);
      const effectiveScale =
        maxBaseSide * targetScale > MAX_CANVAS_SIDE
          ? MAX_CANVAS_SIDE / Math.max(1, maxBaseSide)
          : targetScale;
      const viewport = page.getViewport({ scale: effectiveScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas context failed.');
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;
        throwIfAborted(signal);

        const blob: Blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error(`Failed to render page ${pageNum}.`))),
            'image/jpeg',
            quality
          );
        });

        const url = URL.createObjectURL(blob);

        results.push({
          pageNumber: pageNum,
          blob,
          url,
          size: blob.size,
          width: canvas.width,
          height: canvas.height,
          filename: `page-${pageNum}.jpg`,
        });
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    throwIfAborted(signal);
    onProgress(100, 'Complete');
    return results;
  } catch (err) {
    for (const r of results) {
      URL.revokeObjectURL(r.url);
    }
    throw classifyError('pdfToJpgPages', 'RENDER', err);
  } finally {
    if (pdfJsDoc) {
      await pdfJsDoc.cleanup().catch(() => undefined);
      await pdfJsDoc.loadingTask.destroy().catch(() => undefined);
    }
  }
}

export async function createJpgsZip(pages: RenderedJpgPage[]): Promise<Blob> {
  const JSZip = await getJSZip();
  const zip = new JSZip();
  for (const page of pages) {
    zip.file(page.filename, page.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}

export interface TextToPdfOptions {
  text: string;
  title: string;
  pageSize: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
  margin: number;
  fontFamily: 'Helvetica' | 'Times' | 'Courier';
  fontSize: number;
  lineSpacing: number;
  alignment: 'left' | 'center';
  showPageNumbers: boolean;
  headerText: string;
  footerText: string;
}

export interface TextToPdfResult {
  bytes: Uint8Array;
  pageCount: number;
  filename: string;
  hasNonLatin: boolean;
  thumbnailUrl: string;
}

export async function textToPdf(
  options: TextToPdfOptions,
  onProgress: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<TextToPdfResult> {
  try {
    throwIfAborted(signal);
    const rawText = options.text || '';
    if (!rawText.trim()) {
      throw new AppError('VALIDATE', 'INVALID_PDF', 'Please enter some text first.');
    }

    let hasNonLatin = false;
    for (let i = 0; i < rawText.length; i++) {
      if (rawText.charCodeAt(i) > 255) {
        hasNonLatin = true;
        break;
      }
    }

    onProgress(10, 'Loading PDF engine...');
    await yieldToMain();
    throwIfAborted(signal);

    const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
    const pdfDoc = await PDFDocument.create();

    const safeTitle = options.title.trim() || 'text';
    const filename = `${safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;

    pdfDoc.setTitle(options.title.trim() || 'Text Document');
    pdfDoc.setProducer('AJN PDF');
    pdfDoc.setCreationDate(new Date());

    let regularFont = StandardFonts.Helvetica;
    let boldFont = StandardFonts.HelveticaBold;
    if (options.fontFamily === 'Times') {
      regularFont = StandardFonts.TimesRoman;
      boldFont = StandardFonts.TimesRomanBold;
    } else if (options.fontFamily === 'Courier') {
      regularFont = StandardFonts.Courier;
      boldFont = StandardFonts.CourierBold;
    }

    const font = await pdfDoc.embedFont(regularFont);
    const bfont = await pdfDoc.embedFont(boldFont);

    const baseW = options.pageSize === 'a4' ? 595.28 : 612;
    const baseH = options.pageSize === 'a4' ? 841.89 : 792;
    const isLandscape = options.orientation === 'landscape';
    const pageWidth = isLandscape ? baseH : baseW;
    const pageHeight = isLandscape ? baseW : baseH;
    const margin = options.margin;
    const printableWidth = pageWidth - margin * 2;

    const fontSize = options.fontSize;
    const lineHeight = fontSize * options.lineSpacing;

    const badCharCache = new Map<string, boolean>();
    const sanitizeForFont = (input: string, activeFont: typeof font): string => {
      try {
        activeFont.widthOfTextAtSize(input, fontSize);
        return input;
      } catch {
        let out = '';
        for (const ch of input) {
          let isBad = badCharCache.get(ch);
          if (isBad === undefined) {
            try {
              activeFont.widthOfTextAtSize(ch, fontSize);
              isBad = false;
            } catch {
              isBad = true;
            }
            badCharCache.set(ch, isBad);
          }
          out += isBad ? '?' : ch;
        }
        return out;
      }
    };

    const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '    ');
    const paragraphs = normalized.split('\n');

    onProgress(20, 'Formatting lines and word-wrapping...');
    await yieldToMain();
    throwIfAborted(signal);

    const wrappedLines: { text: string; isTitle?: boolean; isBlank?: boolean }[] = [];

    if (options.title.trim()) {
      const cleanTitle = sanitizeForFont(options.title.trim(), bfont);
      wrappedLines.push({ text: cleanTitle, isTitle: true });
      wrappedLines.push({ text: '', isBlank: true });
    }

    const totalParagraphs = Math.max(1, paragraphs.length);
    for (let p = 0; p < paragraphs.length; p++) {
      if (p > 0 && p % 100 === 0) {
        onProgress(
          Math.round(20 + (p / totalParagraphs) * 30),
          `Formatting paragraph ${p.toLocaleString()} of ${totalParagraphs.toLocaleString()}...`
        );
        await yieldToMain();
        throwIfAborted(signal);
      }

      const rawPara = paragraphs[p];
      if (rawPara.trim() === '') {
        wrappedLines.push({ text: '', isBlank: true });
        continue;
      }

      const para = sanitizeForFont(rawPara, font);
      const words = para.split(' ');
      let currentLine = '';

      for (let w = 0; w < words.length; w++) {
        const word = words[w];
        const testLine = currentLine === '' ? word : `${currentLine} ${word}`;
        const testWidth = font.widthOfTextAtSize(testLine, fontSize);

        if (testWidth <= printableWidth) {
          currentLine = testLine;
        } else {
          if (currentLine !== '') {
            wrappedLines.push({ text: currentLine });
            currentLine = '';
          }
          const wordWidth = font.widthOfTextAtSize(word, fontSize);
          if (wordWidth > printableWidth) {
            let chunk = '';
            for (let c = 0; c < word.length; c++) {
              const testChunk = chunk + word[c];
              if (font.widthOfTextAtSize(testChunk, fontSize) <= printableWidth) {
                chunk = testChunk;
              } else {
                if (chunk) wrappedLines.push({ text: chunk });
                chunk = word[c];
              }
            }
            if (chunk) currentLine = chunk;
          } else {
            currentLine = word;
          }
        }
      }
      if (currentLine !== '') {
        wrappedLines.push({ text: currentLine });
      }
    }

    onProgress(50, 'Paginating document...');
    await yieldToMain();
    throwIfAborted(signal);

    interface PageLine {
      text: string;
      x: number;
      y: number;
      isTitle?: boolean;
      isBlank?: boolean;
    }

    const pagesLines: PageLine[][] = [];
    let currentPageLines: PageLine[] = [];
    let currentY = pageHeight - margin - fontSize;
    const bottomLimit = margin + (options.footerText || options.showPageNumbers ? 24 : 0);

    for (let i = 0; i < wrappedLines.length; i++) {
      if (i > 0 && i % 200 === 0) {
        await yieldToMain();
        throwIfAborted(signal);
      }

      const item = wrappedLines[i];
      const activeFont = item.isTitle ? bfont : font;
      const activeSize = item.isTitle ? fontSize + 6 : fontSize;
      const effectiveLineHeight = item.isTitle ? (fontSize + 6) * options.lineSpacing : lineHeight;

      if (currentY - effectiveLineHeight < bottomLimit) {
        pagesLines.push(currentPageLines);
        currentPageLines = [];
        currentY = pageHeight - margin - fontSize;
      }

      let drawX = margin;
      if (options.alignment === 'center' && !item.isBlank) {
        const textWidth = activeFont.widthOfTextAtSize(item.text, activeSize);
        drawX = margin + Math.max(0, (printableWidth - textWidth) / 2);
      }

      currentPageLines.push({
        text: item.text,
        x: drawX,
        y: currentY,
        isTitle: item.isTitle,
        isBlank: item.isBlank,
      });

      currentY -= effectiveLineHeight;
    }

    if (currentPageLines.length > 0) {
      pagesLines.push(currentPageLines);
    }

    const totalPages = Math.max(1, pagesLines.length);

    onProgress(75, 'Rendering pages and headers/footers...');
    await yieldToMain();
    throwIfAborted(signal);

    const pdfPages = pagesLines.map(() => pdfDoc.addPage([pageWidth, pageHeight]));

    for (let pIndex = 0; pIndex < pagesLines.length; pIndex++) {
      if (pIndex > 0 && pIndex % 10 === 0) {
        onProgress(
          Math.round(75 + (pIndex / totalPages) * 15),
          `Rendering page ${pIndex + 1} of ${totalPages}...`
        );
        await yieldToMain();
        throwIfAborted(signal);
      }

      const page = pdfPages[pIndex];
      const lines = pagesLines[pIndex];
      const pageNum = pIndex + 1;

      if (options.headerText.trim()) {
        const hText = sanitizeForFont(options.headerText.trim().slice(0, 80), font);
        page.drawText(hText, {
          x: margin,
          y: pageHeight - margin / 2,
          size: 9,
          font,
          color: rgb(0.4, 0.4, 0.4),
        });
      }

      const footerParts: string[] = [];
      if (options.footerText.trim()) {
        footerParts.push(sanitizeForFont(options.footerText.trim().slice(0, 80), font));
      }
      if (options.showPageNumbers) {
        footerParts.push(`Page ${pageNum} of ${totalPages}`);
      }
      if (footerParts.length > 0) {
        const fText = footerParts.join(' · ');
        const fWidth = font.widthOfTextAtSize(fText, 9);
        page.drawText(fText, {
          x: pageWidth / 2 - fWidth / 2,
          y: margin / 2,
          size: 9,
          font,
          color: rgb(0.4, 0.4, 0.4),
        });
      }

      for (const line of lines) {
        if (line.isBlank) continue;
        const activeFont = line.isTitle ? bfont : font;
        const activeSize = line.isTitle ? fontSize + 6 : fontSize;
        page.drawText(line.text, {
          x: line.x,
          y: line.y,
          size: activeSize,
          font: activeFont,
          color: rgb(0.1, 0.1, 0.1),
        });
      }
    }

    onProgress(90, 'Finalizing PDF...');
    await yieldToMain();
    throwIfAborted(signal);

    const pdfBytes = await pdfDoc.save();
    const bytes = new Uint8Array(pdfBytes);

    let thumbnailUrl = '';
    try {
      const pdfjsLib = await getPdfJs();
      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
      const pdfJsDoc = await loadingTask.promise;
      const previewRendered = await renderPdfPageToDataUrl(pdfJsDoc, 1, 200);
      thumbnailUrl = previewRendered.dataUrl;
      await pdfJsDoc.cleanup().catch(() => undefined);
      await pdfJsDoc.loadingTask.destroy().catch(() => undefined);
    } catch {
      // Non-blocking thumbnail fallback
    }

    onProgress(100, 'Complete');

    return {
      bytes,
      pageCount: totalPages,
      filename,
      hasNonLatin,
      thumbnailUrl,
    };
  } catch (err) {
    throw classifyError('textToPdf', 'BUILD_OUTPUT', err);
  }
}
