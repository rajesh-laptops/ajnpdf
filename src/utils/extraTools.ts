/**
 * Crop PDF and Compare PDF. Both run entirely in the browser:
 * - crop sets each page's CropBox (lossless, nothing is re-rendered);
 * - compare reads the text of two PDFs with pdf.js, finds word-level changes
 *   and builds a side-by-side report with the changes highlighted.
 */
import { AppError, classifyError, getPdfJs, getPdfLib, throwIfAborted, validatePdfFile, yieldToMain } from './pdfEngine';
import type { ProgressFn } from './pdfTools';

/* ------------------------------------------------------------------ */
/* Crop                                                                */
/* ------------------------------------------------------------------ */

/** Margins to remove, as fractions (0–0.45) of the page as it is displayed. */
export interface CropMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type CropScope = 'all' | 'odd' | 'even' | 'current';

const clampFraction = (value: number) => Math.min(0.45, Math.max(0, Number.isFinite(value) ? value : 0));

/**
 * Convert margins of the displayed page into the page's own (unrotated)
 * coordinate box. A page shown rotated 90° has its "top" on the left of the
 * underlying page, and so on.
 */
export function marginsToBox(
  box: { x: number; y: number; width: number; height: number },
  rotation: number,
  margins: CropMargins
) {
  const m = { top: clampFraction(margins.top), right: clampFraction(margins.right), bottom: clampFraction(margins.bottom), left: clampFraction(margins.left) };
  const r = ((rotation % 360) + 360) % 360;
  // Margins on the unrotated page (fractions of its width/height).
  const u =
    r === 90 ? { left: m.top, bottom: m.left, right: m.bottom, top: m.right }
    : r === 180 ? { left: m.right, bottom: m.top, right: m.left, top: m.bottom }
    : r === 270 ? { left: m.bottom, bottom: m.right, right: m.top, top: m.left }
    : { left: m.left, bottom: m.bottom, right: m.right, top: m.top };
  return {
    x: box.x + box.width * u.left,
    y: box.y + box.height * u.bottom,
    width: box.width * (1 - u.left - u.right),
    height: box.height * (1 - u.top - u.bottom),
  };
}

export async function cropPdf(
  file: File,
  margins: CropMargins,
  scope: CropScope,
  currentPage: number,
  onProgress: ProgressFn,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; cropped: number }> {
  await validatePdfFile(file);
  if (margins.top + margins.bottom >= 0.9 || margins.left + margins.right >= 0.9) {
    throw new AppError('BUILD_OUTPUT', 'INVALID_INPUT', 'The crop leaves almost nothing of the page. Make the margins smaller.');
  }
  onProgress(10, 'Opening your PDF...');
  const { PDFDocument } = await getPdfLib();
  let doc: import('pdf-lib').PDFDocument;
  try {
    doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false });
  } catch (err) {
    throw classifyError('cropPdf', 'PARSE_PDF', err);
  }
  const pages = doc.getPages();
  let cropped = 0;
  pages.forEach((page, index) => {
    const n = index + 1;
    const included = scope === 'all' || (scope === 'odd' && n % 2 === 1) || (scope === 'even' && n % 2 === 0) || (scope === 'current' && index === currentPage);
    if (!included) return;
    // Crop inside what is visible now (an existing CropBox, else the MediaBox).
    const visible = page.getCropBox();
    const box = marginsToBox(visible, page.getRotation().angle, margins);
    page.setCropBox(box.x, box.y, box.width, box.height);
    // Keep printing in step with the screen.
    page.setTrimBox(box.x, box.y, box.width, box.height);
    cropped += 1;
  });
  throwIfAborted(signal);
  if (!cropped) throw new AppError('BUILD_OUTPUT', 'INVALID_INPUT', 'No pages match that choice. Pick All pages instead.');
  onProgress(80, 'Saving your cropped PDF...');
  const bytes = await doc.save();
  onProgress(100, 'Complete');
  return { bytes, cropped };
}

/* ------------------------------------------------------------------ */
/* Compare                                                             */
/* ------------------------------------------------------------------ */

interface Word {
  text: string;
  /** Box in PDF user space of the page (unrotated). */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageDiff {
  page: number;
  removed: string[];
  added: string[];
}

export interface CompareResult {
  report: Uint8Array;
  pagesA: number;
  pagesB: number;
  changedPages: number;
  removedWords: number;
  addedWords: number;
  diffs: PageDiff[];
}

const MAX_COMPARE_PAGES = 200;
const MAX_WORDS_FOR_EXACT_DIFF = 4000;

async function readWords(file: File, onPage: (done: number, total: number) => void, signal?: AbortSignal) {
  const pdfjs = await getPdfJs();
  let doc: import('pdfjs-dist').PDFDocumentProxy;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (err) {
    throw classifyError('compareDocuments', 'PARSE_PDF', err);
  }
  try {
    if (doc.numPages > MAX_COMPARE_PAGES) {
      throw new AppError('VALIDATE', 'TOO_MANY_PAGES', `"${file.name}" has ${doc.numPages} pages. Compare handles up to ${MAX_COMPARE_PAGES} pages; split it first.`);
    }
    const pages: Word[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      throwIfAborted(signal);
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const words: Word[] = [];
      for (const raw of content.items) {
        const item = raw as { str?: string; transform?: number[]; width?: number; height?: number };
        if (!item.str || !item.transform) continue;
        const [a, b, , d, e, f] = item.transform;
        const fontSize = Math.hypot(a, b) || Math.abs(d) || 10;
        const length = item.str.length || 1;
        const totalWidth = item.width || fontSize * 0.5 * length;
        // Split the run into words and estimate each word's position by character offset.
        const re = /\S+/g;
        let match: RegExpExecArray | null;
        while ((match = re.exec(item.str))) {
          words.push({
            text: match[0],
            x: e + (totalWidth * match.index) / length,
            y: f - fontSize * 0.2,
            width: Math.max(2, (totalWidth * match[0].length) / length),
            height: fontSize * 1.15,
          });
        }
      }
      pages.push(words);
      page.cleanup();
      onPage(i, doc.numPages);
      if (i % 4 === 0) await yieldToMain();
    }
    return pages;
  } finally {
    await doc.loadingTask.destroy().catch(() => undefined);
  }
}

/** Mark words that are not part of the longest common subsequence of the two lists. */
function diffWords(a: string[], b: string[]): { removed: boolean[]; added: boolean[] } {
  const removed = new Array<boolean>(a.length).fill(true);
  const added = new Array<boolean>(b.length).fill(true);
  // Trim the common start and end first; most pages differ in only a few places.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    removed[start] = false;
    added[start] = false;
    start++;
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    removed[endA--] = false;
    added[endB--] = false;
  }
  const n = endA - start + 1;
  const m = endB - start + 1;
  if (n <= 0 || m <= 0) return { removed, added };
  if (n * m > MAX_WORDS_FOR_EXACT_DIFF * MAX_WORDS_FOR_EXACT_DIFF / 4) {
    // Very different long pages: fall back to set membership so it stays fast.
    const inB = new Map<string, number>();
    for (let j = start; j <= endB; j++) inB.set(b[j], (inB.get(b[j]) ?? 0) + 1);
    for (let i = start; i <= endA; i++) {
      const left = inB.get(a[i]) ?? 0;
      if (left > 0) { removed[i] = false; inB.set(a[i], left - 1); }
    }
    const inA = new Map<string, number>();
    for (let i = start; i <= endA; i++) inA.set(a[i], (inA.get(a[i]) ?? 0) + 1);
    for (let j = start; j <= endB; j++) {
      const left = inA.get(b[j]) ?? 0;
      if (left > 0) { added[j] = false; inA.set(b[j], left - 1); }
    }
    return { removed, added };
  }
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[start + i] === b[start + j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      removed[start + i] = false;
      added[start + j] = false;
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return { removed, added };
}

const normalizeWord = (word: string) => word.normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');

export async function compareDocuments(fileA: File, fileB: File, onProgress: ProgressFn, signal?: AbortSignal): Promise<CompareResult> {
  await validatePdfFile(fileA);
  await validatePdfFile(fileB);
  onProgress(4, 'Reading the original...');
  const wordsA = await readWords(fileA, (done, total) => onProgress(4 + (done / total) * 28, `Reading the original (page ${done} of ${total})...`), signal);
  onProgress(32, 'Reading the changed version...');
  const wordsB = await readWords(fileB, (done, total) => onProgress(32 + (done / total) * 28, `Reading the changed version (page ${done} of ${total})...`), signal);
  if (!wordsA.some((page) => page.length) && !wordsB.some((page) => page.length)) {
    throw new AppError('BUILD_OUTPUT', 'NO_TEXT', 'Neither PDF contains text that can be compared. For scanned documents, run OCR PDF on both first.');
  }

  onProgress(62, 'Finding the differences...');
  const pageCount = Math.max(wordsA.length, wordsB.length);
  const marks: Array<{ removed: boolean[]; added: boolean[] }> = [];
  const diffs: PageDiff[] = [];
  let removedWords = 0;
  let addedWords = 0;
  for (let p = 0; p < pageCount; p++) {
    throwIfAborted(signal);
    const a = (wordsA[p] ?? []).map((w) => normalizeWord(w.text));
    const b = (wordsB[p] ?? []).map((w) => normalizeWord(w.text));
    const mark = diffWords(a, b);
    marks.push(mark);
    const removed = a.filter((_, i) => mark.removed[i]);
    const added = b.filter((_, i) => mark.added[i]);
    removedWords += removed.length;
    addedWords += added.length;
    if (removed.length || added.length || !wordsA[p] || !wordsB[p]) diffs.push({ page: p + 1, removed: removed.slice(0, 60), added: added.slice(0, 60) });
    if (p % 10 === 0) await yieldToMain();
  }

  onProgress(75, 'Building the comparison report...');
  const { PDFDocument, rgb, StandardFonts } = await getPdfLib();
  const [docA, docB] = await Promise.all([
    PDFDocument.load(new Uint8Array(await fileA.arrayBuffer()), { updateMetadata: false }),
    PDFDocument.load(new Uint8Array(await fileB.arrayBuffer()), { updateMetadata: false }),
  ]).catch((err) => {
    throw classifyError('compareDocuments', 'PARSE_PDF', err);
  });
  const report = await PDFDocument.create();
  const font = await report.embedFont(StandardFonts.HelveticaBold);
  const red = rgb(0.86, 0.15, 0.15);
  const green = rgb(0.09, 0.6, 0.3);
  const gutter = 24;
  const header = 34;
  for (let p = 0; p < pageCount; p++) {
    throwIfAborted(signal);
    const srcA = p < docA.getPageCount() ? docA.getPage(p) : null;
    const srcB = p < docB.getPageCount() ? docB.getPage(p) : null;
    const [embA] = srcA ? await report.embedPages([srcA]) : [null];
    const [embB] = srcB ? await report.embedPages([srcB]) : [null];
    const sizeA = srcA ? srcA.getSize() : srcB!.getSize();
    const sizeB = srcB ? srcB.getSize() : srcA!.getSize();
    const height = Math.max(sizeA.height, sizeB.height);
    const width = sizeA.width + sizeB.width + gutter * 3;
    const page = report.addPage([width, height + header + gutter]);
    const changed = diffs.some((d) => d.page === p + 1);
    page.drawText(`Page ${p + 1} — ${changed ? 'changes found' : 'no text changes'}`, { x: gutter, y: height + gutter + 12, size: 11, font, color: changed ? red : green });
    page.drawText('Original', { x: gutter, y: height + gutter + 0, size: 8, font, color: rgb(0.35, 0.35, 0.4) });
    page.drawText('Changed version', { x: gutter * 2 + sizeA.width, y: height + gutter + 0, size: 8, font, color: rgb(0.35, 0.35, 0.4) });
    const originA = { x: gutter, y: gutter / 2 + (height - sizeA.height) };
    const originB = { x: gutter * 2 + sizeA.width, y: gutter / 2 + (height - sizeB.height) };
    const frame = (origin: { x: number; y: number }, size: { width: number; height: number }) =>
      page.drawRectangle({ ...origin, width: size.width, height: size.height, borderColor: rgb(0.8, 0.82, 0.86), borderWidth: 0.6 });
    if (embA) page.drawPage(embA, { ...originA, width: sizeA.width, height: sizeA.height });
    else page.drawText('(no page)', { x: originA.x + 20, y: originA.y + sizeA.height / 2, size: 14, font, color: red });
    if (embB) page.drawPage(embB, { ...originB, width: sizeB.width, height: sizeB.height });
    else page.drawText('(no page)', { x: originB.x + 20, y: originB.y + sizeB.height / 2, size: 14, font, color: green });
    frame(originA, sizeA);
    frame(originB, sizeB);
    // Text positions come from the unrotated page; boxes offset by any MediaBox origin.
    const boxA = srcA?.getMediaBox();
    const boxB = srcB?.getMediaBox();
    (wordsA[p] ?? []).forEach((word, index) => {
      if (!marks[p].removed[index] || !boxA) return;
      page.drawRectangle({ x: originA.x + word.x - boxA.x, y: originA.y + word.y - boxA.y, width: word.width, height: word.height, color: red, opacity: 0.28, borderColor: red, borderWidth: 0.5, borderOpacity: 0.8 });
    });
    (wordsB[p] ?? []).forEach((word, index) => {
      if (!marks[p].added[index] || !boxB) return;
      page.drawRectangle({ x: originB.x + word.x - boxB.x, y: originB.y + word.y - boxB.y, width: word.width, height: word.height, color: green, opacity: 0.28, borderColor: green, borderWidth: 0.5, borderOpacity: 0.8 });
    });
    onProgress(75 + ((p + 1) / pageCount) * 22, `Building the report (page ${p + 1} of ${pageCount})...`);
    if (p % 3 === 0) await yieldToMain();
  }
  report.setTitle(`Comparison: ${fileA.name} vs ${fileB.name}`);
  report.setProducer('AJN PDF (Compare)');
  const bytes = await report.save();
  onProgress(100, 'Complete');
  return { report: bytes, pagesA: wordsA.length, pagesB: wordsB.length, changedPages: diffs.length, removedWords, addedWords, diffs };
}
