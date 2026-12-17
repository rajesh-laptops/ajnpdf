/**
 * AJN PDF editor: edit existing PDF text, scanned (OCR) text, table cells,
 * images and pages directly in the browser.
 *
 * Ported from the AJNPDF lab editor and upgraded:
 * - replaced or whited-out text is deleted from the page content stream
 *   (see contentStream.ts), so old words cannot be copied or searched;
 * - edited text is written as real vector text with matched standard fonts
 *   (see textWriter.ts) instead of a picture, so it stays sharp and searchable;
 * - scanned pages that were recognized get an invisible text layer on export.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LineCapStyle, PDFDocument, PDFHexString, PDFName, PDFString, concatTransformationMatrix, degrees, popGraphicsState, pushGraphicsState, rgb } from "pdf-lib";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp, Circle, Copy,
  Download, Eraser, Highlighter, ImagePlus, Italic, Layers3, Link2, Loader2,
  MousePointer2, PenTool, Plus, Redo2, RotateCcw, RotateCw, Save, ScanText,
  Search, ShieldCheck, Square, Trash2, Type, Underline, Undo2, X, ZoomIn, ZoomOut,
  ArrowDownToLine, ArrowUpToLine, Crop, FilePlus2, FileUp, PenLine, ScanLine, StickyNote, FlipHorizontal2, FlipVertical2, MoreHorizontal, SlidersHorizontal, Sparkles, Strikethrough, Wand2,
} from "lucide-react";
import { downloadBlob, getPdfJs } from "../utils/pdfEngine";
import { trackToolRun } from "../utils/analytics";
import { removeTextInBoxes, type RemovalBox } from "./contentStream";
import { reusableFontByKey, reusableFontByName, type ReusableFont } from "./fontReuse";
import { FontCache, drawInvisibleScriptText, drawInvisibleWords, drawVectorText, rotationAroundCenter } from "./textWriter";
import { ensureFontLoaded, findFont, fontMatchState } from "./fonts";
import { ColorPicker, CropDialog, FontSelect, SizeSelect } from "./ui";
import { checkDocument, suggestionsFor, type DocumentIssue, type Suggestion } from "./smartAssist";
import {
  OCR_LANGUAGE_OPTIONS,
  clearRestoreRecord,
  pdfDocumentOptions,
  saveRestoreRecord,
  validatePdfFile,
  createLocalOcrWorker,
  OCR_SCRIPT_RANGES,
  type OcrLanguage,
  type RestoreRecord as RuntimeRestoreRecord,
} from "./editorRuntime";

// pdf.js is loaded on demand (it is large); the module reference is kept here once loaded.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pdfjsLib: any = null;
const ensurePdfJs = async () => {
  if (!pdfjsLib) pdfjsLib = await getPdfJs();
  return pdfjsLib;
};

type Mode = "select" | "text" | "whiteout" | "highlight" | "rect" | "ellipse" | "redact" | "link" | "draw" | "note" | "ocrRegion";
type TextAlign = "left" | "center" | "right";
type FontMatch = "exact" | "family" | "fallback" | "ocr";
type TextRenderMode = "vector" | "visual-match";

type BaseObject = {
  id: string;
  pageInstanceId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  sourceHitId?: string;
};

type TextObject = BaseObject & {
  type: "text";
  text: string;
  fontSize: number;
  color: string;
  background: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike?: boolean;
  align: TextAlign;
  letterSpacing: number;
  lineHeight: number;
  source: "new" | "replacement" | "ocr";
  fontRef: string;
  fontFamily: string;
  loadedFontName: string;
  fontMatch: FontMatch;
  renderMode: TextRenderMode;
  ascent: number;
  descent: number;
  baselineOffset: number;
  horizontalScale: number;
  autoStyle?: boolean;
  matchedFontSize?: number;
  matchedHorizontalScale?: number;
  styleConfidence?: number;
};

type RectObject = BaseObject & {
  type: "whiteout" | "highlight" | "rect" | "ellipse" | "redact";
  fill: string;
  stroke: string;
  strokeWidth: number;
};

type ImageObject = BaseObject & {
  type: "image" | "signature";
  dataUrl: string;
  flipX?: boolean;
  flipY?: boolean;
  /** Keep width/height ratio while resizing (default on). */
  lockAspect?: boolean;
};

type LinkObject = BaseObject & {
  type: "link";
  url: string;
};

/** Freehand stroke; points are x,y pairs normalized to the box (0..1, y up). */
type InkObject = BaseObject & {
  type: "ink";
  points: number[];
  stroke: string;
  strokeWidth: number;
};

/** Sticky-note comment, saved as a real PDF comment (Text annotation). */
type NoteObject = BaseObject & {
  type: "note";
  text: string;
  color: string;
};

type EditorObject = TextObject | RectObject | ImageObject | LinkObject | InkObject | NoteObject;

const NOTE_SIZE = 22;

/**
 * Text lines make the row ink profile spiky (lines, then gaps) while the column
 * profile stays smooth. When the columns are spikier, the text runs sideways.
 */
const textLooksSideways = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width < 20 || canvas.height < 20) return false;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const rows = new Float64Array(height);
  const cols = new Float64Array(width);
  let ink = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if ((data[i] + data[i + 1] + data[i + 2]) / 3 < 160) { rows[y] += 1; cols[x] += 1; ink += 1; }
    }
  }
  if (ink / (width * height) < 0.003) return false;
  const variation = (profile: Float64Array) => {
    const trimmed = profile.subarray(Math.floor(profile.length / 20), profile.length - Math.floor(profile.length / 20));
    const mean = trimmed.reduce((sum, value) => sum + value, 0) / Math.max(1, trimmed.length);
    const variance = trimmed.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, trimmed.length);
    return Math.sqrt(variance) / Math.max(mean, 1e-6);
  };
  return variation(cols) > variation(rows) * 1.3;
};

/** Smooth SVG path through normalized ink points, in a w×h box (y down). */
const inkPath = (points: number[], width: number, height: number) => {
  const xy = (index: number) => [points[index] * width, (1 - points[index + 1]) * height] as const;
  if (points.length < 2) return "";
  const [x0, y0] = xy(0);
  if (points.length < 4) return `M ${x0.toFixed(2)} ${y0.toFixed(2)} l 0.01 0`;
  let d = `M ${x0.toFixed(2)} ${y0.toFixed(2)}`;
  for (let index = 2; index < points.length - 2; index += 2) {
    const [cx, cy] = xy(index);
    const [nx, ny] = xy(index + 2);
    d += ` Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${((cx + nx) / 2).toFixed(2)} ${((cy + ny) / 2).toFixed(2)}`;
  }
  const [lx, ly] = xy(points.length - 2);
  return `${d} L ${lx.toFixed(2)} ${ly.toFixed(2)}`;
};

type TextHit = {
  id: string;
  sourceIndex: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontRef: string;
  fontFamily: string;
  loadedFontName: string;
  fontMatch: FontMatch;
  bold: boolean;
  italic: boolean;
  ascent: number;
  descent: number;
  horizontalScale: number;
  letterSpacing?: number;
  ocr?: boolean;
  visualFallback?: boolean;
  confidence?: number;
  uncertain?: boolean;
  tableRow?: number;
  tableColumn?: number;
  tableCell?: { x: number; y: number; width: number; height: number };
  ocrFontSizeHint?: number;
  ocrFontFamilyHint?: string;
  ocrBoldHint?: boolean;
  ocrItalicHint?: boolean;
};

type ImageHit = {
  id: string;
  sourceIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type PageInstance = { instanceId: string; sourceIndex: number; rotation: number };
type Snapshot = { objects: EditorObject[]; pages: PageInstance[] };
type RestoreRecord = RuntimeRestoreRecord<EditorObject, PageInstance>;

type RasterSample = { canvas: HTMLCanvasElement; width: number; height: number; scale: number };
type OcrGranularity = "word" | "line" | "table";
type TableCellRegion = { row: number; column: number; x: number; y: number; width: number; height: number; pixelLeft: number; pixelTop: number; pixelRight: number; pixelBottom: number };
type TableGridModel = { canvas: HTMLCanvasElement; cells: TableCellRegion[]; horizontalLines: number[]; verticalLines: number[] };
type OcrRecognizeResult = { data?: { text?: string; tsv?: string; hocr?: string; blocks?: unknown; words?: unknown; [key: string]: unknown } };

const MAX_FILE_MB = 60;
const MAX_PAGES = 500;
const MIN_OBJECT_SIZE = 8;
const DEFAULT_ZOOM = 1.05;
const OCR_LANGUAGES = OCR_LANGUAGE_OPTIONS;

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const cloneObjects = (items: EditorObject[]) => items.map((item) => {
  const clean = { ...(item as EditorObject & { locked?: boolean }) } as EditorObject & { locked?: boolean };
  delete clean.locked;
  return clean as EditorObject;
});
const clonePages = (items: PageInstance[]) => items.map((item) => ({ ...item }));
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
/**
 * Visible box of a text hit in PDF space. pdf.js reports native text from its
 * baseline, so letters with descenders (g, j, p, y) reach below hit.y.
 */
const hitVisualY = (hit: { y: number; ocr?: boolean; descent: number; fontSize: number }) =>
  hit.ocr ? hit.y : hit.y + Math.min(0, hit.descent) * hit.fontSize;
const genericFontFamilies = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"]);

type FontDescriptor = { loadedFontName?: string; fontFamily?: string; fontRef?: string };
const safeFontToken = (value?: string) => (value ?? "").replace(/["'\\]/g, "").trim();
const cssFontFamily = (item: FontDescriptor) => {
  // PDF.js embedded fonts remap glyph codes and cannot render arbitrary typed Unicode.
  const candidates = [item.fontFamily]
    .map(safeFontToken)
    .filter(Boolean)
    .map((value) => genericFontFamilies.has(value.toLowerCase()) ? value : `"${value}"`);
  return [...new Set([...candidates, "Arial", "Helvetica", "sans-serif"])].join(", ");
};
const cssFont = (item: Pick<TextObject, "fontSize" | "bold" | "italic" | "loadedFontName" | "fontFamily">, size = item.fontSize) =>
  `${item.italic ? "italic" : "normal"} ${item.bold ? 700 : 400} ${Math.max(1, size)}px ${cssFontFamily(item)}`;

const hexToRgb = (hex: string) => {
  const value = hex.replace("#", "").padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(value, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const rgbHex = (r: number, g: number, b: number) => `#${[r, g, b].map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0")).join("")}`;
const colorDistance = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const OCR_FONT_CANDIDATES = [
  "Aptos", "Calibri", "Cambria", "Segoe UI", "Arial", "Helvetica",
  "Times New Roman", "Georgia", "Verdana", "Tahoma", "Trebuchet MS", "Courier New",
] as const;

// Only compare against fonts this device really has; otherwise every candidate
// silently falls back to the same default font and the "best match" is random.
let installedOcrFonts: string[] | null = null;
const availableOcrFonts = (): string[] => {
  if (installedOcrFonts) return installedOcrFonts;
  const ctx = document.createElement("canvas").getContext("2d");
  const generic = ["sans-serif", "serif", "monospace"];
  if (!ctx) return (installedOcrFonts = [...generic]);
  const sample = "mmmmmmmmmlliWWQ@#0";
  const widthWith = (font: string) => { ctx.font = `72px ${font}`; return ctx.measureText(sample).width; };
  const baseMono = widthWith("monospace");
  const baseSerif = widthWith("serif");
  const installed = OCR_FONT_CANDIDATES.filter((family) => widthWith(`"${family}", monospace`) !== baseMono || widthWith(`"${family}", serif`) !== baseSerif);
  installedOcrFonts = [...installed, ...generic];
  return installedOcrFonts;
};
const KNOWN_FONT_FAMILIES: Array<[RegExp, string]> = [
  [/^(arial|helvetica)/, "Arial"],
  [/^times/, "Times New Roman"],
  [/^calibri/, "Calibri"],
  [/^cambria/, "Cambria"],
  [/^aptos/, "Aptos"],
  [/^segoeui/, "Segoe UI"],
  [/^georgia/, "Georgia"],
  [/^verdana/, "Verdana"],
  [/^tahoma/, "Tahoma"],
  [/^trebuchet/, "Trebuchet MS"],
  [/^garamond|^ebgaramond/, "Garamond"],
  [/^bookantiqua|^palatino/, "Palatino Linotype"],
  [/^centurygothic/, "Century Gothic"],
  [/^courier/, "Courier New"],
  [/^consolas/, "Consolas"],
  [/^dejavusansmono/, "DejaVu Sans Mono"],
  [/^dejavusans/, "DejaVu Sans"],
  [/^dejavuserif/, "DejaVu Serif"],
  [/^liberationsans/, "Liberation Sans"],
  [/^liberationserif/, "Liberation Serif"],
  [/^opensans/, "Open Sans"],
  [/^roboto/, "Roboto"],
  [/^lato/, "Lato"],
  [/^montserrat/, "Montserrat"],
  [/^poppins/, "Poppins"],
  [/^inter/, "Inter"],
  [/^notosans/, "Noto Sans"],
  [/^notoserif/, "Noto Serif"],
  [/^sourcesans/, "Source Sans Pro"],
];
const normalizeDetectedFontFamily = (value: string) => {
  // Embedded names look like "ABCDEF+Calibri-Bold" or "TimesNewRomanPS-BoldMT".
  const token = safeFontToken(value).replace(/^[A-Z]{6}\+/, "");
  if (!token) return "Arial";
  if (genericFontFamilies.has(token.toLowerCase())) return token.toLowerCase();
  const compact = token.toLowerCase().replace(/[\s_,-]+/g, "");
  for (const [pattern, family] of KNOWN_FONT_FAMILIES) if (pattern.test(compact)) return family;
  // Unknown font: drop the style suffix ("Foo-BoldItalic" -> "Foo").
  return token.replace(/[-,_](bold|black|heavy|semi|demi|medium|light|thin|regular|book|italic|oblique|mt|ps).*$/i, "").trim() || token;
};
const scriptCompatible = (text: string, language: OcrLanguage) => {
  const compact = text.replace(/[\d\s\p{P}\p{S}]/gu, "");
  if (!compact) return true;
  if (language === "eng") return !/[\u0900-\u0D7F]/u.test(compact) && /^[A-Za-zÀ-ÖØ-öø-ÿ]+$/u.test(compact);
  const ranges = OCR_SCRIPT_RANGES;
  return ranges[language].test(compact);
};
const cleanOcrText = (text: string, language: OcrLanguage, confidence = 100) => {
  const cleaned = text.normalize("NFC").replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned || !scriptCompatible(cleaned, language)) return { text: "", uncertain: true };
  // Keep moderately confident OCR editable instead of turning recognized words into blank regions.
  // Very low-confidence output is still withheld so obvious OCR noise is not painted over the scan.
  if (confidence < 32) return { text: "", uncertain: true };
  return { text: cleaned, uncertain: confidence < 68 };
};

const inferOcrFontStyle = (
  text: string,
  targetWidth: number,
  glyphHeight: number,
  glyphInkDensity: number,
  language: OcrLanguage,
  italicHint = 0,
) => {
  const fallbackSize = clamp(glyphHeight * 1.08, 5.5, 48);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx || !text) return { family: language === "eng" ? "Arial" : "Noto Sans", size: fallbackSize, bold: glyphInkDensity > 0.40, italic: false, horizontalScale: 1, score: 1 };
  const probe = 100;
  const families = language === "eng" ? availableOcrFonts() : ["Noto Sans", "sans-serif"];
  let best = { family: language === "eng" ? "Arial" : "Noto Sans", size: fallbackSize, bold: false, italic: false, horizontalScale: 1, score: Number.POSITIVE_INFINITY };
  const hintedItalic = Math.abs(italicHint) >= 0.09;
  for (const family of families) {
    for (const bold of [false, true]) {
      for (const italic of [false, true]) {
        ctx.font = `${italic ? "italic" : "normal"} ${bold ? 700 : 400} ${probe}px "${family}"`;
        const metrics = ctx.measureText(text);
        const probeHeight = Math.max(36, (metrics.actualBoundingBoxAscent || 74) + (metrics.actualBoundingBoxDescent || 18));
        const size = clamp(glyphHeight * probe / probeHeight, 5.5, 48);
        const predictedWidth = Math.max(1, metrics.width * size / probe);
        const rawScale = targetWidth / predictedWidth;
        const horizontalScale = clamp(rawScale, 0.72, 1.34);
        const fittedWidth = predictedWidth * horizontalScale;
        const widthResidual = Math.abs(fittedWidth - targetWidth) / Math.max(5, targetWidth);
        const scalePenalty = Math.abs(Math.log(Math.max(0.01, horizontalScale))) * 0.42;
        const boldExpected = glyphInkDensity >= 0.40;
        const densityPenalty = bold === boldExpected ? 0 : 0.055;
        const italicPenalty = italic === hintedItalic ? 0 : hintedItalic ? 0.045 : 0.018;
        const monoPenalty = family === "Courier New" && !/^[A-Z0-9._:/\-]+$/i.test(text) ? 0.045 : 0;
        const score = widthResidual + scalePenalty + densityPenalty + italicPenalty + monoPenalty;
        if (score < best.score) best = { family, size, bold, italic, horizontalScale, score };
      }
    }
  }
  return best;
};

const dataUrlToBytes = (dataUrl: string) => {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("Invalid image data.");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const withOcrTimeout = async <T,>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> => {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
};

const verifyLocalOcrWasm = async () => {
  if (typeof WebAssembly === "undefined") {
    throw new Error("This browser does not support WebAssembly, which is required for scanned-document OCR.");
  }
  try {
    // Minimal valid WASM module. This catches CSP blocks before Tesseract worker startup.
    await withOcrTimeout(
      WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
      3000,
      "WebAssembly permission check timed out.",
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Local OCR WebAssembly is blocked by browser security policy. Refresh and try a supported browser. ${detail}`);
  }
};

const terminateOcrWorkerSafely = async (worker: any) => {
  if (!worker?.terminate) return;
  try {
    await withOcrTimeout(Promise.resolve(worker.terminate()), 2500, "");
  } catch {
    // A wedged OCR worker must never keep the editor in a permanent busy state.
  }
};

const normalizeImageToPng = async (file: File) => {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected image could not be decoded."));
      image.src = url;
    });
    const maxSide = 3000;
    const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image canvas is unavailable.");
    ctx.drawImage(image, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL("image/png"), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
};

const rasterizeMatchedText = async (item: TextObject) => {
  const scale = clamp(Math.ceil(320 / Math.max(24, item.fontSize)), 3, 6);
  const widthPx = Math.max(8, Math.ceil(item.width * scale));
  const heightPx = Math.max(8, Math.ceil(item.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("Matched-font canvas is unavailable.");
  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = item.color;
  ctx.font = cssFont(item, item.fontSize * scale);
  const lines = item.text.replace(/\r/g, "").split("\n");
  const lineHeight = item.fontSize * item.lineHeight * scale;
  const baseBaseline = item.source !== "new"
    ? (item.height - item.baselineOffset) * scale
    : Math.min(heightPx - item.fontSize * 0.14 * scale, item.fontSize * 0.88 * scale);
  lines.forEach((line, lineIndex) => {
    const measured = Math.max(0.01, ctx.measureText(line).width);
    const requestedScale = clamp(item.horizontalScale, 0.35, 2.5);
    const withPdfScale = measured * requestedScale;
    const fitScale = withPdfScale > widthPx ? widthPx / withPdfScale : 1;
    const scaleX = requestedScale * fitScale;
    const finalWidth = measured * scaleX;
    let x = 0;
    if (item.align === "center") x = Math.max(0, (widthPx - finalWidth) / 2);
    if (item.align === "right") x = Math.max(0, widthPx - finalWidth);
    const y = baseBaseline + lineIndex * lineHeight;
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(scaleX, 1);
    ctx.fillText(line, 0, y);
    if (item.underline) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1, item.fontSize * scale / 18);
      ctx.beginPath();
      ctx.moveTo(0, y + Math.max(1, item.fontSize * scale * 0.08));
      ctx.lineTo(measured, y + Math.max(1, item.fontSize * scale * 0.08));
      ctx.stroke();
    }
    if (item.strike) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1, item.fontSize * scale / 18);
      ctx.beginPath();
      ctx.moveTo(0, y - item.fontSize * scale * 0.3);
      ctx.lineTo(measured, y - item.fontSize * scale * 0.3);
      ctx.stroke();
    }
    ctx.restore();
  });
  return canvas.toDataURL("image/png");
};

const multiplyMatrix = (a: number[], b: number[]) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const imageHitsFromOperators = async (page: any, sourceIndex: number): Promise<ImageHit[]> => {
  try {
    const list = await page.getOperatorList();
    const OPS = (pdfjsLib as any).OPS ?? {};
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    const hits: ImageHit[] = [];
    for (let index = 0; index < list.fnArray.length; index += 1) {
      const fn = list.fnArray[index];
      const args = list.argsArray[index] ?? [];
      if (fn === OPS.save) { stack.push([...ctm]); continue; }
      if (fn === OPS.restore) { ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]; continue; }
      if (fn === OPS.transform) { ctm = multiplyMatrix(ctm, args.map(Number)); continue; }
      const isImage = fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject;
      if (!isImage) continue;
      const points = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => ({ x: ctm[0] * x + ctm[2] * y + ctm[4], y: ctm[1] * x + ctm[3] * y + ctm[5] }));
      const minX = Math.min(...points.map((point) => point.x));
      const maxX = Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y));
      const maxY = Math.max(...points.map((point) => point.y));
      const width = Math.abs(maxX - minX);
      const height = Math.abs(maxY - minY);
      if (width < 8 || height < 8) continue;
      hits.push({ id: `image-hit-${sourceIndex}-${index}`, sourceIndex, x: minX, y: minY, width, height });
    }
    return hits.slice(0, 250);
  } catch {
    return [];
  }
};

const isPageBackgroundImageHit = (hit: ImageHit, pageWidth: number, pageHeight: number) => {
  if (pageWidth <= 0 || pageHeight <= 0) return false;
  const widthRatio = hit.width / pageWidth;
  const heightRatio = hit.height / pageHeight;
  const areaRatio = (hit.width * hit.height) / (pageWidth * pageHeight);
  // A page-sized scan is a background even when the PDF also contains a tiny/hidden OCR text layer.
  // Treating it as an editable image would steal pointer events from OCR/native text.
  return (widthRatio >= 0.65 && heightRatio >= 0.65) || areaRatio >= 0.58;
};

const sanitizeRestoredObjectsForPdf = async (items: EditorObject[], pages: PageInstance[], pdf: any, discardLegacyOcr = false): Promise<EditorObject[]> => {
  const clean = cloneObjects(items);
  if (!clean.length || !pages.length) return clean;
  const pageByInstance = new Map(pages.map((page) => [page.instanceId, page]));
  const metrics = new Map<number, { width: number; height: number }>();
  for (const sourceIndex of [...new Set(pages.map((page) => page.sourceIndex))]) {
    try {
      const page = await pdf.getPage(sourceIndex + 1);
      const viewport = page.getViewport({ scale: 1, rotation: 0 });
      metrics.set(sourceIndex, { width: viewport.width, height: viewport.height });
    } catch { /* keep recovery usable even if one page metric fails */ }
  }
  const staleScanSourceIds = new Set<string>();
  if (discardLegacyOcr) {
    clean.forEach((item) => {
      if (item.type === "text" && item.source === "ocr" && item.sourceHitId && (item.fontRef === "ocr" || item.fontRef === "ocr-visual")) staleScanSourceIds.add(item.sourceHitId);
    });
  }
  clean.forEach((item) => {
    if (item.type !== "image" || !item.sourceHitId || !item.id.startsWith("existing-image-")) return;
    const page = pageByInstance.get(item.pageInstanceId);
    const metric = page ? metrics.get(page.sourceIndex) : undefined;
    if (!metric) return;
    const widthRatio = item.width / metric.width;
    const heightRatio = item.height / metric.height;
    const areaRatio = (item.width * item.height) / (metric.width * metric.height);
    if ((widthRatio >= 0.72 && heightRatio >= 0.72) || areaRatio >= 0.62) staleScanSourceIds.add(item.sourceHitId);
  });
  return staleScanSourceIds.size ? clean.filter((item) => !item.sourceHitId || !staleScanSourceIds.has(item.sourceHitId)) : clean;
};

function ToolbarButton({ active, disabled, title, onClick, children }: {
  active?: boolean;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick}
      className={`inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-xl border px-2 text-xs font-extrabold transition ${active ? "border-blue-600 bg-blue-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"} ${disabled ? "cursor-not-allowed opacity-40" : ""}`}>
      {children}
    </button>
  );
}

function SignaturePad({ onClose, onInsert }: { onClose: () => void; onInsert: (dataUrl: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(620 * ratio);
    canvas.height = Math.round(220 * ratio);
    canvas.style.width = "100%";
    canvas.style.height = "220px";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 620, 220);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 2.4;
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * 620, y: ((event.clientY - rect.top) / rect.height) * 220 };
  };
  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
    drawingRef.current = true;
    lastRef.current = point(event);
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastRef.current) return;
    const next = point(event);
    const ctx = event.currentTarget.getContext("2d");
    if (!ctx) return;
    ctx.beginPath();
    ctx.moveTo(lastRef.current.x, lastRef.current.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    lastRef.current = next;
  };
  const up = () => { drawingRef.current = false; lastRef.current = null; };
  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 620 * ratio, 220 * ratio);
  };
  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-slate-950/35 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div><h3 className="text-lg font-black">Draw signature</h3><p className="text-xs font-medium text-slate-500">Signature pixels stay in this browser session.</p></div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <canvas ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="mt-5 touch-none rounded-2xl border border-dashed border-slate-300 bg-white" />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={clear} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-black">Clear</button>
          <button type="button" onClick={() => { const canvas = canvasRef.current; if (canvas) onInsert(canvas.toDataURL("image/png")); }} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-black text-white">Insert signature</button>
        </div>
      </div>
    </div>
  );
}

export interface PdfEditorProps {
  /** The PDF to open. */
  initialFile: File;
  /** A locally saved session to continue (from IndexedDB). */
  restore?: RestoreRecord;
  /** Called when the user closes the editor. */
  onClose: () => void;
}

export type { RestoreRecord as EditorRestoreRecord };

export default function PdfEditor({ initialFile, restore, onClose }: PdfEditorProps) {
  const viewportRef = useRef<HTMLElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageSurfaceRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<any>(null);
  const fileBytesRef = useRef<ArrayBuffer | null>(null);
  const ocrSessionRef = useRef(0);
  const ocrWorkerRef = useRef<any>(null);
  const ocrRunRef = useRef(false);
  const pdfPickerInputRef = useRef<HTMLInputElement>(null);
  const openingPdfRef = useRef(false);
  const pendingPdfRef = useRef<File | null>(null);
  const uploadAttemptRef = useRef(0);
  const loadingTaskRef = useRef<any>(null);
  const analysedPdfRef = useRef<any>(null);
  const insertingPagesRef = useRef(false);
  const extractFromRef = useRef<number | null>(null);
  const insertPdfInputRef = useRef<HTMLInputElement>(null);
  const textMeasureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textEditStartRef = useRef<{ id: string; text: string; width: number; height: number; fontSize: number; horizontalScale: number } | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<"upload" | "editor">("editor");
  const [makeSearchable, setMakeSearchable] = useState(true);
  const [lastExport, setLastExport] = useState<{ blob: Blob; filename: string } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const lastExportRef = useRef<{ blob: Blob; filename: string } | null>(null);
  lastExportRef.current = lastExport;
  const [pdfEngineReady, setPdfEngineReady] = useState(false);
  const [canvasPreviewReady, setCanvasPreviewReady] = useState(false);
  const [selectedPdfName, setSelectedPdfName] = useState("");
  const [pendingPdf, setPendingPdf] = useState<File | null>(null);
  const [uploadStage, setUploadStage] = useState<"idle" | "selected" | "reading" | "parsing" | "analysing" | "ready" | "error">("idle");
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>("select");
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [pages, setPages] = useState<PageInstance[]>([]);
  const [activePageId, setActivePageId] = useState("");
  const [sourceRotation, setSourceRotation] = useState(0);
  const [pageSize, setPageSize] = useState({ width: 595, height: 842 });
  const [objects, setObjects] = useState<EditorObject[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [textHits, setTextHits] = useState<Record<number, TextHit[]>>({});
  const [imageHits, setImageHits] = useState<Record<number, ImageHit[]>>({});
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [clipboard, setClipboard] = useState<EditorObject | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [dragDraft, setDragDraft] = useState<{ startX: number; startY: number; x: number; y: number } | null>(null);
  const [inkDraft, setInkDraft] = useState<number[] | null>(null);
  const [sidewaysSources, setSidewaysSources] = useState<Record<number, boolean>>({});
  const [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ id: string; left: number; top: number } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [redactConfirm, setRedactConfirm] = useState<number | null>(null);
  const confirmedRedactionsRef = useRef("");
  const [penColor, setPenColor] = useState("#1d4ed8");
  const [penWidth, setPenWidth] = useState(2);
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>("eng");
  const [ocrGranularity, setOcrGranularity] = useState<OcrGranularity>("word");
  const [showImageHits, setShowImageHits] = useState(false);
  const [showTableGuides, setShowTableGuides] = useState(true);
  const [hoveredTextHitId, setHoveredTextHitId] = useState<string | null>(null);
  const [activatingTextHitId, setActivatingTextHitId] = useState<string | null>(null);
  const [previewRendering, setPreviewRendering] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewRenderNonce, setPreviewRenderNonce] = useState(0);

  const activePage = useMemo(() => pages.find((page) => page.instanceId === activePageId) ?? pages[0], [pages, activePageId]);
  const viewRotation = (sourceRotation + (activePage?.rotation || 0)) % 360;
  const pageObjects = useMemo(() => objects.filter((item) => item.pageInstanceId === activePage?.instanceId), [objects, activePage?.instanceId]);
  // Things a moving object can line up with: other objects and the page's text lines.
  const snapTargets = useMemo(() => {
    const boxes: Array<{ id: string; x: number; y: number; width: number; height: number }> = pageObjects.filter((item) => !(item.type === "whiteout" && item.sourceHitId)).map(({ id, x, y, width, height }) => ({ id, x, y, width, height }));
    const hits = activePage ? textHits[activePage.sourceIndex] ?? [] : [];
    for (const hit of hits.slice(0, 400)) if (!hit.ocr) boxes.push({ id: hit.id, x: hit.x, y: hit.y, width: hit.width, height: hit.height });
    return boxes;
  }, [activePage, pageObjects, textHits]);
  const selectedId = selectedIds.at(-1) ?? null;
  const selectedObject = useMemo(() => objects.find((item) => item.id === selectedId) ?? null, [objects, selectedId]);
  const activeSourceIndex = activePage?.sourceIndex;
  const currentTextHits = useMemo(
    () => activeSourceIndex === undefined ? [] : textHits[activeSourceIndex] ?? [],
    [activeSourceIndex, textHits],
  );
  const currentImageHits = useMemo(
    () => activeSourceIndex === undefined ? [] : imageHits[activeSourceIndex] ?? [],
    [activeSourceIndex, imageHits],
  );
  const convertedSourceIds = useMemo(() => new Set(pageObjects.map((item) => item.sourceHitId).filter(Boolean) as string[]), [pageObjects]);
  const interactiveTextHits = useMemo(() => currentTextHits.filter((hit) => !convertedSourceIds.has(hit.id)), [convertedSourceIds, currentTextHits]);
  const currentOcrHits = useMemo(() => currentTextHits.filter((hit) => hit.ocr), [currentTextHits]);
  const sourceHitById = useMemo(() => {
    const index = new Map<string, TextHit>();
    Object.values(textHits).forEach((hits) => hits.forEach((hit) => index.set(hit.id, hit)));
    return index;
  }, [textHits]);
  const currentTableHits = useMemo(() => currentOcrHits.filter((hit) => Number.isInteger(hit.tableRow) && Number.isInteger(hit.tableColumn)), [currentOcrHits]);
  const currentTableCells = useMemo(() => {
    const cells = new Map<string, NonNullable<TextHit["tableCell"]> & { row: number; column: number }>();
    for (const hit of currentTableHits) {
      if (!hit.tableCell || hit.tableRow === undefined || hit.tableColumn === undefined) continue;
      const key = `${hit.tableRow}:${hit.tableColumn}`;
      if (!cells.has(key)) cells.set(key, { ...hit.tableCell, row: hit.tableRow, column: hit.tableColumn });
    }
    return [...cells.values()];
  }, [currentTableHits]);
  const uniqueSourceIndexes = useMemo(() => [...new Set(pages.map((page) => page.sourceIndex))], [pages]);

  const findTextHitAtPdfPoint = useCallback((x: number, y: number) => {
    if (mode !== "select") return null;
    const padding = Math.max(1.5, 3 / Math.max(zoom, 0.25));
    const matches = interactiveTextHits.filter((hit) =>
      x >= hit.x - padding && x <= hit.x + hit.width + padding &&
      y >= hitVisualY(hit) - padding && y <= hitVisualY(hit) + hit.height + padding);
    if (!matches.length) return null;
    // Smallest box wins so word boxes beat any overlapping line/page fallback. OCR also wins over native text at equal size.
    return matches.sort((a, b) => {
      if (Boolean(a.ocr) !== Boolean(b.ocr)) return a.ocr ? -1 : 1;
      return (a.width * a.height) - (b.width * b.height);
    })[0] ?? null;
  }, [interactiveTextHits, mode, zoom]);

  const searchResults = useMemo<Array<{ pageId: string; sourceIndex: number; hit: TextHit }>>(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    const results: Array<{ pageId: string; sourceIndex: number; hit: TextHit }> = [];
    pages.forEach((page) => {
      (textHits[page.sourceIndex] ?? []).forEach((hit) => {
        if (hit.text.toLowerCase().includes(query)) results.push({ pageId: page.instanceId, sourceIndex: page.sourceIndex, hit });
      });
    });
    return results;
  }, [pages, searchQuery, textHits]);

  const currentPagesRef = useRef(pages);
  currentPagesRef.current = pages;
  const activePageIdRef = useRef(activePageId);
  activePageIdRef.current = activePageId;
  const currentDocumentRef = useRef({ objects, pages });
  currentDocumentRef.current = { objects, pages };
  const snapshot = useCallback((): Snapshot => ({ objects: cloneObjects(currentDocumentRef.current.objects), pages: clonePages(currentDocumentRef.current.pages) }), []);
  const commitMutation = useCallback((mutate: () => void) => {
    const before = snapshot();
    setHistory((current) => [...current.slice(-59), before]);
    setFuture([]);
    mutate();
  }, [snapshot]);

  const clearSelection = useCallback(() => { setSelectedIds([]); setInlineEditingId(null); }, []);
  const selectOnly = useCallback((id: string) => setSelectedIds([id]), []);
  const toggleSelection = useCallback((id: string) => {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }, []);

  const undo = useCallback(() => {
    const previous = history.at(-1);
    if (!previous) return;
    const before = snapshot();
    setFuture((current) => [before, ...current.slice(0, 59)]);
    setHistory((current) => current.slice(0, -1));
    setObjects(cloneObjects(previous.objects));
    setPages(clonePages(previous.pages));
    clearSelection();
    // Show a page that comes back, otherwise keep the current page when it still exists.
    const returned = previous.pages.find((page) => !before.pages.some((value) => value.instanceId === page.instanceId));
    if (returned) setActivePageId(returned.instanceId);
    else if (!previous.pages.some((page) => page.instanceId === activePageId)) setActivePageId(previous.pages[0]?.instanceId ?? "");
  }, [activePageId, clearSelection, history, snapshot]);

  const redo = useCallback(() => {
    const next = future[0];
    if (!next) return;
    const before = snapshot();
    setHistory((current) => [...current.slice(-59), before]);
    setFuture((current) => current.slice(1));
    setObjects(cloneObjects(next.objects));
    setPages(clonePages(next.pages));
    clearSelection();
    // Show a page that comes back, otherwise keep the current page when it still exists.
    const returned = next.pages.find((page) => !before.pages.some((value) => value.instanceId === page.instanceId));
    if (returned) setActivePageId(returned.instanceId);
    else if (!next.pages.some((page) => page.instanceId === activePageId)) setActivePageId(next.pages[0]?.instanceId ?? "");
  }, [activePageId, clearSelection, future, snapshot]);

  const updateObject = useCallback((id: string, patch: Partial<EditorObject>, recordHistory = true) => {
    const run = () => setObjects((current) => current.map((item) => item.id === id ? ({ ...item, ...patch } as EditorObject) : item));
    if (recordHistory) commitMutation(run); else run();
  }, [commitMutation]);

  const rememberTextEditStart = useCallback((item: TextObject) => {
    const current = textEditStartRef.current;
    if (!current || current.id !== item.id) textEditStartRef.current = {
      id: item.id, text: item.text, width: item.width, height: item.height, fontSize: item.fontSize, horizontalScale: item.horizontalScale,
    };
  }, []);

  const updateTextValue = useCallback((item: TextObject, value: string) => {
    if (!textMeasureCanvasRef.current) textMeasureCanvasRef.current = document.createElement("canvas");
    const ctx = textMeasureCanvasRef.current.getContext("2d");
    let width = item.width;
    let height = item.height;
    let fontSize = item.fontSize;
    let horizontalScale = item.horizontalScale;
    if (ctx) {
      const sourceHit = item.sourceHitId ? sourceHitById.get(item.sourceHitId) : undefined;
      const cell = sourceHit?.tableCell;
      const lines = value.split(/\r?\n/);
      // Source-backed text defaults to automatic style preservation. Keep the sampled
      // family/weight/color and original matched size; only shrink when a replacement
      // cannot fit the original word/line/table cell. Short replacements never get
      // stretched simply to fill the old word width.
      if (sourceHit && item.autoStyle !== false) {
        const baseSize = clamp(item.matchedFontSize ?? item.fontSize, 5, 200);
        const baseScale = clamp(item.matchedHorizontalScale ?? item.horizontalScale, 0.35, 2.5);
        ctx.font = cssFont(item, baseSize);
        const measuredLines = lines.map((line) => ctx.measureText(line || " ").width + Math.max(0, line.length - 1) * item.letterSpacing);
        const measured = Math.max(1, ...measuredLines) * baseScale;
        const sourceRight = sourceHit.x + sourceHit.width;
        // Longer replacements may grow to the right margin at the same size; only text
        // that still does not fit is condensed. Table cells keep their cell boundary.
        const rightBoundary = cell ? cell.x + cell.width - Math.max(1, baseSize * 0.06) : Math.max(item.x + item.width, sourceRight + Math.max(2, sourceHit.width * 0.08), pageSize.width - 18);
        const targetWidth = Math.max(MIN_OBJECT_SIZE, rightBoundary - item.x);
        const sourceTop = sourceHit.y + sourceHit.height;
        const topBoundary = cell ? cell.y + cell.height - Math.max(0.8, baseSize * 0.04) : Math.min(pageSize.height, Math.max(item.y + item.height, sourceTop + Math.max(2, sourceHit.height * 0.18)));
        const targetHeight = Math.max(MIN_OBJECT_SIZE, topBoundary - item.y);
        const widthRatio = targetWidth / Math.max(1, measured);
        const lineHeightAtBase = baseSize * item.lineHeight * Math.max(1, lines.length);
        const heightRatio = targetHeight / Math.max(1, lineHeightAtBase);
        const fitRatio = Math.min(1, widthRatio, heightRatio);
        fontSize = clamp(baseSize * fitRatio, Math.max(5, Math.min(baseSize, 5.5)), baseSize);
        horizontalScale = baseScale;
        ctx.font = cssFont(item, fontSize);
        const finalMeasured = Math.max(1, ...lines.map((line) => ctx.measureText(line || " ").width + Math.max(0, line.length - 1) * item.letterSpacing)) * horizontalScale;
        width = clamp(Math.max(sourceHit.width, Math.min(finalMeasured + Math.max(2, fontSize * 0.16), targetWidth)), MIN_OBJECT_SIZE, targetWidth);
        height = clamp(Math.max(sourceHit.height, lines.length * fontSize * item.lineHeight + Math.max(1, fontSize * 0.08)), MIN_OBJECT_SIZE, targetHeight);
      } else {
        ctx.font = cssFont(item);
        const measured = Math.max(0, ...lines.map((line) => ctx.measureText(line || " ").width + Math.max(0, line.length - 1) * item.letterSpacing));
        const rightBoundary = cell ? cell.x + cell.width - Math.max(0.8, item.fontSize * 0.04) : pageSize.width;
        const topBoundary = cell ? cell.y + cell.height - Math.max(0.6, item.fontSize * 0.03) : pageSize.height;
        const maxWidth = Math.max(MIN_OBJECT_SIZE, rightBoundary - item.x);
        const maxHeight = Math.max(MIN_OBJECT_SIZE, topBoundary - item.y);
        const desiredWidth = measured * item.horizontalScale + Math.max(5, item.fontSize * 0.35);
        width = clamp(Math.max(item.width, Math.min(desiredWidth, maxWidth)), MIN_OBJECT_SIZE, maxWidth);
        const wrappedLineEstimate = cell && width > 0
          ? lines.reduce((count, line) => count + Math.max(1, Math.ceil(((ctx.measureText(line || " ").width + Math.max(0, line.length - 1) * item.letterSpacing) * item.horizontalScale) / Math.max(1, width - 2))), 0)
          : lines.length;
        height = clamp(Math.max(item.height, wrappedLineEstimate * item.fontSize * item.lineHeight + 4), MIN_OBJECT_SIZE, maxHeight);
      }
    }
    updateObject(item.id, { text: value, width, height, fontSize, horizontalScale } as Partial<EditorObject>, false);
  }, [pageSize.height, pageSize.width, sourceHitById, updateObject]);

  const finishTextEdit = useCallback((id: string) => {
    const started = textEditStartRef.current;
    const currentObject = currentDocumentRef.current.objects.find((item) => item.id === id);
    if (started?.id === id && currentObject?.type === "text" && (
      currentObject.text !== started.text || currentObject.width !== started.width || currentObject.height !== started.height ||
      currentObject.fontSize !== started.fontSize || currentObject.horizontalScale !== started.horizontalScale
    )) {
      const currentSnapshot = snapshot();
      const before: Snapshot = {
        ...currentSnapshot,
        objects: currentSnapshot.objects.map((item) => item.id === id && item.type === "text" ? {
          ...item, text: started.text, width: started.width, height: started.height, fontSize: started.fontSize, horizontalScale: started.horizontalScale,
        } : item),
      };
      setHistory((historyItems) => [...historyItems.slice(-59), before]);
      setFuture([]);
    }
    if (started?.id === id) textEditStartRef.current = null;
    setInlineEditingId((current) => current === id ? null : current);
  }, [snapshot]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    // Source-backed OCR/PDF text and reconstructed images keep their internal cover when deleted.
    // That makes Delete mean “remove this visible content” instead of accidentally restoring the original pixels/text.
    commitMutation(() => {
      setObjects((current) => current.filter((item) => !selectedIds.includes(item.id)));
      clearSelection();
    });
    setStatus("Selected content removed — original source remains covered. Use Undo if you want it back.");
  }, [clearSelection, commitMutation, selectedIds]);

  const removeSelectedSourceText = useCallback(() => {
    if (!selectedObject || selectedObject.type !== "text" || !selectedObject.sourceHitId) return;
    updateObject(selectedObject.id, { text: "" } as Partial<EditorObject>, true);
    setInlineEditingId(selectedObject.id);
    setStatus("Original OCR/PDF text erased — type a replacement now, or use Restore original.");
  }, [selectedObject, updateObject]);

  const restoreOriginalSelected = useCallback(() => {
    const sourceIds = new Set(objects.filter((item) => selectedIds.includes(item.id)).map((item) => item.sourceHitId).filter(Boolean) as string[]);
    if (!sourceIds.size) return;
    commitMutation(() => {
      setObjects((current) => current.filter((item) => !item.sourceHitId || !sourceIds.has(item.sourceHitId)));
      clearSelection();
    });
    setStatus("Original PDF/image content restored for the selected source object.");
  }, [clearSelection, commitMutation, objects, selectedIds]);

  const addTextNearSelected = useCallback(() => {
    if (!activePage) return;
    const base = selectedObject?.type === "text" ? selectedObject : null;
    const fontSize = base?.fontSize ?? 14;
    const width = Math.min(220, Math.max(90, base?.width ?? 160));
    const x = clamp((base?.x ?? 36) + (base?.width ?? 0) + 8, 0, Math.max(0, pageSize.width - width));
    const y = clamp(base?.y ?? Math.max(36, pageSize.height - 100), 0, Math.max(0, pageSize.height - 34));
    const next: TextObject = {
      id: uid("image-text"), type: "text", pageInstanceId: activePage.instanceId, x, y, width, height: Math.max(30, fontSize * 1.45),
      rotation: 0, opacity: 1, text: "New text", fontSize, color: base?.color ?? "#111827", background: "transparent",
      bold: base?.bold ?? false, italic: base?.italic ?? false, underline: base?.underline ?? false, align: base?.align ?? "left",
      letterSpacing: base?.letterSpacing ?? 0, lineHeight: base?.lineHeight ?? 1.2, source: "new",
      fontRef: base?.fontRef ?? "manual", fontFamily: base?.fontFamily ?? "Arial", loadedFontName: base?.loadedFontName ?? "",
      fontMatch: base?.fontMatch === "exact" ? "family" : (base?.fontMatch ?? "family"), renderMode: "visual-match",
      ascent: base?.ascent ?? 0.82, descent: base?.descent ?? -0.2, baselineOffset: base?.baselineOffset ?? 3, horizontalScale: base?.horizontalScale ?? 1,
      autoStyle: false, matchedFontSize: fontSize, matchedHorizontalScale: base?.horizontalScale ?? 1,
    };
    commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); setInlineEditingId(next.id); setMode("select"); });
    setStatus("New text added beside the selected content — type directly on the page.");
  }, [activePage, commitMutation, pageSize.height, pageSize.width, selectOnly, selectedObject]);

  const copySelected = useCallback(() => { if (selectedObject) setClipboard({ ...selectedObject }); }, [selectedObject]);
  const pasteClipboard = useCallback(() => {
    if (!clipboard || !activePage) return;
    const next = {
      ...clipboard,
      id: uid(clipboard.type),
      sourceHitId: undefined,
      ...(clipboard.type === "text" ? { autoStyle: false } : {}),
      pageInstanceId: activePage.instanceId,
      x: Math.min(pageSize.width - clipboard.width, clipboard.x + 12),
      y: Math.max(0, clipboard.y - 12),
    } as EditorObject;
    commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); });
  }, [activePage, clipboard, commitMutation, pageSize.width, selectOnly]);

  const duplicateSelected = useCallback(() => {
    if (!selectedObject || !activePage) return;
    const next = {
      ...selectedObject,
      id: uid(selectedObject.type),
      sourceHitId: undefined,
      ...(selectedObject.type === "text" ? { autoStyle: false } : {}),
      pageInstanceId: activePage.instanceId,
      x: Math.min(pageSize.width - selectedObject.width, selectedObject.x + 12),
      y: Math.max(0, selectedObject.y - 12),
    } as EditorObject;
    commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); });
  }, [activePage, commitMutation, pageSize.width, selectOnly, selectedObject]);

  // The editor is a full-screen workspace: stop the page behind it from scrolling.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  // Short status messages fade after a few seconds; errors stay until dismissed.
  useEffect(() => {
    if (!status || exporting || loading || ocrBusy) return;
    const timer = window.setTimeout(() => setStatus((current) => (current === status ? "" : current)), 7000);
    return () => window.clearTimeout(timer);
  }, [exporting, loading, ocrBusy, status]);

  useEffect(() => () => {
    uploadAttemptRef.current += 1;
    ocrSessionRef.current += 1;
    void loadingTaskRef.current?.destroy().catch(() => undefined);
    if (ocrWorkerRef.current) void terminateOcrWorkerSafely(ocrWorkerRef.current);
  }, []);

  useEffect(() => {
    if (!file || !pdfEngineReady || !pages.length) return;
    const timer = window.setTimeout(() => {
      void saveRestoreRecord({ fileBlob: file, fileName: file.name, fileLastModified: file.lastModified, objects: cloneObjects(objects), pages: clonePages(pages), savedAt: Date.now(), schemaVersion: 70 })
        .then(() => setSavedAt(Date.now())).catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [file, objects, pages, pdfEngineReady]);

  const renderPageSample = useCallback(async (sourceIndex: number, scale = 1.45): Promise<RasterSample> => {
    if (!pdfRef.current) throw new Error("PDF is not loaded.");
    const page = await pdfRef.current.getPage(sourceIndex + 1);
    const base = page.getViewport({ scale: 1, rotation: 0 });
    const viewport = page.getViewport({ scale, rotation: 0 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Page sample canvas is unavailable.");
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    return { canvas, width: base.width, height: base.height, scale };
  }, []);

  const sampleFromRaster = useCallback((hit: Pick<TextHit, "x" | "y" | "width" | "height">, raster: RasterSample) => {
    const fallback = { background: "#ffffff", color: "#111827", inkDensity: 0.12, glyphInkDensity: 0.18, glyphHeight: Math.max(5, hit.height * 0.72), italicHint: 0, contrast: 0, strokeWidth: 0, strokeContrast: 0, baselineY: undefined as number | undefined };
    const ctx = raster.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return fallback;
    const left = clamp(Math.floor(hit.x * raster.scale), 0, raster.canvas.width - 1);
    const top = clamp(Math.floor((raster.height - hit.y - hit.height) * raster.scale), 0, raster.canvas.height - 1);
    const right = clamp(Math.ceil((hit.x + hit.width) * raster.scale), left, raster.canvas.width - 1);
    const bottom = clamp(Math.ceil((raster.height - hit.y) * raster.scale), top, raster.canvas.height - 1);
    const pad = Math.max(3, Math.round(raster.scale * 2.1));
    const exLeft = clamp(left - pad, 0, raster.canvas.width - 1);
    const exTop = clamp(top - pad, 0, raster.canvas.height - 1);
    const exRight = clamp(right + pad, exLeft, raster.canvas.width - 1);
    const exBottom = clamp(bottom + pad, exTop, raster.canvas.height - 1);
    const ringBuckets = new Map<string, { count: number; r: number; g: number; b: number }>();
    const quantKey = (r: number, g: number, b: number, step = 16) => `${Math.round(r / step)}:${Math.round(g / step)}:${Math.round(b / step)}`;
    try {
      const expanded = ctx.getImageData(exLeft, exTop, exRight - exLeft + 1, exBottom - exTop + 1).data;
      const ew = exRight - exLeft + 1;
      const eh = exBottom - exTop + 1;
      const innerL = left - exLeft; const innerT = top - exTop; const innerR = right - exLeft; const innerB = bottom - exTop;
      const stride = Math.max(1, Math.floor((ew * eh) / 12000));
      for (let pixel = 0; pixel < ew * eh; pixel += stride) {
        const x = pixel % ew; const y = Math.floor(pixel / ew);
        const inside = x >= innerL && x <= innerR && y >= innerT && y <= innerB;
        if (inside) continue;
        const offset = pixel * 4;
        if (expanded[offset + 3] < 180) continue;
        const rr = expanded[offset]; const gg = expanded[offset + 1]; const bb = expanded[offset + 2];
        const key = quantKey(rr, gg, bb, 20);
        const bucket = ringBuckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
        bucket.count += 1; bucket.r += rr; bucket.g += gg; bucket.b += bb; ringBuckets.set(key, bucket);
      }
    } catch { return fallback; }
    const bestBucket = [...ringBuckets.values()].sort((a, b) => b.count - a.count)[0];
    let background = bestBucket ? rgbHex(bestBucket.r / bestBucket.count, bestBucket.g / bestBucket.count, bestBucket.b / bestBucket.count) : "#ffffff";
    let bg: [number, number, number] = [Number.parseInt(background.slice(1, 3), 16), Number.parseInt(background.slice(3, 5), 16), Number.parseInt(background.slice(5, 7), 16)];
    const width = clamp(right - left + 1, 1, 1400);
    const height = clamp(bottom - top + 1, 1, 600);
    try {
      const pixels = ctx.getImageData(left, top, width, height).data;

      // OCR boxes can sit inside a colored badge/table cell while the small outer ring
      // leaks into the surrounding page. In that case the ring color is not the text
      // background (for example WHITE text inside a dark rectangle on a white page).
      // Estimate the local background from the dominant color INSIDE the OCR box first.
      // A real glyph normally occupies the minority of the box; a solid cell/badge
      // background occupies the majority. Fall back to the outer ring on textured areas.
      const localBackgroundBuckets = new Map<string, { count: number; r: number; g: number; b: number }>();
      let localOpaquePixels = 0;
      const localStride = Math.max(1, Math.floor((width * height) / 16000));
      for (let pixel = 0; pixel < width * height; pixel += localStride) {
        const offset = pixel * 4;
        if (pixels[offset + 3] < 100) continue;
        const rr = pixels[offset]; const gg = pixels[offset + 1]; const bb = pixels[offset + 2];
        const key = quantKey(rr, gg, bb, 20);
        const bucket = localBackgroundBuckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
        bucket.count += 1; bucket.r += rr; bucket.g += gg; bucket.b += bb;
        localBackgroundBuckets.set(key, bucket);
        localOpaquePixels += 1;
      }
      const localBackgroundBucket = [...localBackgroundBuckets.values()].sort((a, b) => b.count - a.count)[0];
      const localCoverage = localBackgroundBucket ? localBackgroundBucket.count / Math.max(1, localOpaquePixels) : 0;
      if (localBackgroundBucket && localCoverage >= 0.24) {
        background = rgbHex(
          localBackgroundBucket.r / localBackgroundBucket.count,
          localBackgroundBucket.g / localBackgroundBucket.count,
          localBackgroundBucket.b / localBackgroundBucket.count,
        );
        bg = [
          Number.parseInt(background.slice(1, 3), 16),
          Number.parseInt(background.slice(3, 5), 16),
          Number.parseInt(background.slice(5, 7), 16),
        ];
      }

      const candidates: Array<{ rgb: [number, number, number]; distance: number; x: number; y: number }> = [];
      let maxDistance = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          if (pixels[offset + 3] < 100) continue;
          const value: [number, number, number] = [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
          const distance = colorDistance(value, bg);
          maxDistance = Math.max(maxDistance, distance);
          if (distance >= 26) candidates.push({ rgb: value, distance, x, y });
        }
      }
      if (!candidates.length) return { ...fallback, background };
      // Keep the strongest source-ink pixels. Unlike a dark-pixel-only test, this also
      // detects white/light text on dark backgrounds and saturated colored text.
      candidates.sort((a, b) => b.distance - a.distance);
      const strongCut = Math.max(8, Math.ceil(candidates.length * 0.62));
      const strongest = candidates.slice(0, strongCut);
      const foregroundBuckets = new Map<string, { count: number; r: number; g: number; b: number; distance: number }>();
      for (const pixel of strongest) {
        const key = quantKey(pixel.rgb[0], pixel.rgb[1], pixel.rgb[2], 18);
        const bucket = foregroundBuckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0, distance: 0 };
        bucket.count += 1; bucket.r += pixel.rgb[0]; bucket.g += pixel.rgb[1]; bucket.b += pixel.rgb[2]; bucket.distance += pixel.distance;
        foregroundBuckets.set(key, bucket);
      }
      const foregroundCandidates = [...foregroundBuckets.values()]
        .map((bucket) => ({ ...bucket, averageDistance: bucket.distance / Math.max(1, bucket.count) }))
        .filter((bucket) => bucket.count >= Math.max(2, Math.floor(strongest.length * 0.008)));
      const inkBucket = foregroundCandidates.sort((a, b) => {
        // Prefer a well-supported color that is genuinely far from the local
        // background. Count-only scoring can mistake the dark badge background
        // for ink when the OCR box is tight around white lettering.
        const aScore = a.averageDistance * Math.sqrt(a.count);
        const bScore = b.averageDistance * Math.sqrt(b.count);
        return bScore - aScore;
      })[0] ?? [...foregroundBuckets.values()].sort((a, b) => b.distance - a.distance)[0];
      let color = inkBucket ? rgbHex(inkBucket.r / inkBucket.count, inkBucket.g / inkBucket.count, inkBucket.b / inkBucket.count) : "#111827";

      // Final polarity guard. On a clearly dark local background, a selected
      // foreground that is still dark cannot represent light lettering. Choose
      // the brightest well-supported high-contrast cluster instead. The mirror
      // case protects ordinary dark text on light paper.
      const luminance = (value: [number, number, number]) => 0.2126 * value[0] + 0.7152 * value[1] + 0.0722 * value[2];
      const bgLum = luminance(bg);
      const inkRgbForGuard: [number, number, number] = [
        Number.parseInt(color.slice(1, 3), 16),
        Number.parseInt(color.slice(3, 5), 16),
        Number.parseInt(color.slice(5, 7), 16),
      ];
      const inkLum = luminance(inkRgbForGuard);
      if (foregroundCandidates.length && bgLum < 105 && inkLum < bgLum + 55) {
        const lightCluster = [...foregroundCandidates]
          .filter((bucket) => bucket.averageDistance >= 55)
          .sort((a, b) => luminance([b.r / b.count, b.g / b.count, b.b / b.count]) - luminance([a.r / a.count, a.g / a.count, a.b / a.count]))[0];
        if (lightCluster) {
          color = rgbHex(lightCluster.r / lightCluster.count, lightCluster.g / lightCluster.count, lightCluster.b / lightCluster.count);
        }
      } else if (foregroundCandidates.length && bgLum > 190 && inkLum > bgLum - 35) {
        const darkCluster = [...foregroundCandidates]
          .filter((bucket) => bucket.averageDistance >= 55)
          .sort((a, b) => luminance([a.r / a.count, a.g / a.count, a.b / a.count]) - luminance([b.r / b.count, b.g / b.count, b.b / b.count]))[0];
        if (darkCluster) {
          color = rgbHex(darkCluster.r / darkCluster.count, darkCluster.g / darkCluster.count, darkCluster.b / darkCluster.count);
        }
      }
      const inkRgb: [number, number, number] = [Number.parseInt(color.slice(1, 3), 16), Number.parseInt(color.slice(3, 5), 16), Number.parseInt(color.slice(5, 7), 16)];
      const inkThreshold = Math.max(24, colorDistance(inkRgb, bg) * 0.28);
      const active: Array<{ x: number; y: number }> = [];
      for (const pixel of candidates) if (pixel.distance >= inkThreshold) active.push({ x: pixel.x, y: pixel.y });
      if (!active.length) return { ...fallback, background, color, contrast: maxDistance };
      const minX = Math.min(...active.map((v) => v.x)); const maxX = Math.max(...active.map((v) => v.x));
      const minY = Math.min(...active.map((v) => v.y)); const maxY = Math.max(...active.map((v) => v.y));
      const activeWidth = Math.max(1, maxX - minX + 1); const activeHeight = Math.max(1, maxY - minY + 1);
      const glyphHeight = activeHeight / raster.scale;
      const inkDensity = active.length / Math.max(1, width * height);
      const glyphInkDensity = active.length / Math.max(1, activeWidth * activeHeight);
      // Estimate italic shear by finding the horizontal de-skew that makes vertical
      // strokes most column-aligned. This is more stable than comparing top/bottom
      // centroids, which changes heavily with the letters themselves.
      const sampledActive = active.length > 1400
        ? active.filter((_, index) => index % Math.ceil(active.length / 1400) === 0)
        : active;
      const centerY = (minY + maxY) / 2;
      let bestShear = 0;
      let bestConcentration = -1;
      for (let step = -6; step <= 6; step += 1) {
        const shear = step * 0.05;
        const columns = new Map<number, number>();
        for (const point of sampledActive) {
          const projectedX = Math.round(point.x - shear * (centerY - point.y));
          columns.set(projectedX, (columns.get(projectedX) ?? 0) + 1);
        }
        let concentration = 0;
        for (const count of columns.values()) concentration += count * count;
        concentration /= Math.max(1, sampledActive.length);
        if (concentration > bestConcentration + 0.02 || (Math.abs(concentration - bestConcentration) <= 0.02 && Math.abs(shear) < Math.abs(bestShear))) {
          bestConcentration = concentration;
          bestShear = shear;
        }
      }
      const italicHint = Math.abs(bestShear) >= 0.09 ? bestShear : 0;
      // Stroke thickness (median horizontal ink run) separates bold from regular type,
      // and the row profile finds the baseline: the lowest row most letters sit on.
      // Use only solid ink (not anti-aliased edges) so stroke widths are not inflated.
      const solidCut = colorDistance(inkRgb, bg) * 0.5;
      const solid = candidates.filter((pixel) => pixel.distance >= solidCut).map((pixel) => ({ x: pixel.x, y: pixel.y }));
      const strokePixels = solid.length >= 12 ? solid : active;
      const rows = new Map<number, number[]>();
      for (const point of strokePixels) {
        const row = rows.get(point.y);
        if (row) row.push(point.x); else rows.set(point.y, [point.x]);
      }
      const runs: number[] = [];
      let maxRowCount = 0;
      for (const xs of rows.values()) {
        maxRowCount = Math.max(maxRowCount, xs.length);
        xs.sort((a, b) => a - b);
        let run = 1;
        for (let i = 1; i <= xs.length; i += 1) {
          if (i < xs.length && xs[i] === xs[i - 1] + 1) run += 1;
          else { runs.push(run); run = 1; }
        }
      }
      runs.sort((a, b) => a - b);
      const strokeWidth = runs.length ? runs[Math.floor(runs.length / 2)] / raster.scale : 0;
      // Serif faces (Times…) have thick vertical stems and thin horizontal strokes;
      // sans faces (Arial, Calibri…) are close to uniform.
      const columns = new Map<number, number[]>();
      for (const point of strokePixels) {
        const column = columns.get(point.x);
        if (column) column.push(point.y); else columns.set(point.x, [point.y]);
      }
      const verticalRuns: number[] = [];
      for (const ys of columns.values()) {
        ys.sort((a, b) => a - b);
        let run = 1;
        for (let i = 1; i <= ys.length; i += 1) {
          if (i < ys.length && ys[i] === ys[i - 1] + 1) run += 1;
          else { verticalRuns.push(run); run = 1; }
        }
      }
      verticalRuns.sort((a, b) => a - b);
      const median = (values: number[]) => values[Math.floor(values.length / 2)] ?? 0;
      const strokeContrast = verticalRuns.length && runs.length ? median(runs) / Math.max(0.5, median(verticalRuns)) : 0;
      let baselineRow = maxY;
      for (let y = maxY; y >= minY; y -= 1) {
        if ((rows.get(y)?.length ?? 0) >= maxRowCount * 0.35) { baselineRow = y; break; }
      }
      const baselineY = raster.height - (top + baselineRow + 1) / raster.scale;
      return { background, color, inkDensity, glyphInkDensity, glyphHeight, italicHint, contrast: maxDistance, strokeWidth, strokeContrast, baselineY };
    } catch {
      return { ...fallback, background };
    }
  }, []);

  const buildEditablePair = useCallback((hit: TextHit, pageInstanceId: string, raster: RasterSample) => {
    const sampled = sampleFromRaster(hit, raster);
    const isOcr = Boolean(hit.ocr);
    const style = isOcr && hit.text
      ? inferOcrFontStyle(hit.text, hit.width, sampled.glyphHeight, sampled.glyphInkDensity, ocrLanguage, sampled.italicHint)
      : null;
    const inferredOcrSize = style?.size ?? sampled.glyphHeight * 1.08;
    // Measured glyph geometry is the main signal; Tesseract's size hint only refines it when the two agree.
    const hintAgrees = hit.ocrFontSizeHint !== undefined && hit.ocrFontSizeHint / Math.max(1, inferredOcrSize) > 0.75 && hit.ocrFontSizeHint / Math.max(1, inferredOcrSize) < 1.33;
    const fontSize = isOcr
      ? clamp(hintAgrees ? inferredOcrSize * 0.6 + (hit.ocrFontSizeHint ?? inferredOcrSize) * 0.4 : inferredOcrSize, 5.5, 72)
      : clamp(hit.fontSize, 6, 160);
    const guessedFamily = normalizeDetectedFontFamily(hit.ocrFontFamilyHint || style?.family || hit.fontFamily);
    const looksSerif = sampled.strokeContrast >= 1.38;
    const fontFamily = isOcr
      ? (ocrLanguage !== "eng" ? guessedFamily : looksSerif ? (/times|georgia|cambria|garamond|serif/i.test(guessedFamily) ? guessedFamily : "Times New Roman") : (/times|georgia|cambria|garamond|^serif$/i.test(guessedFamily) ? "Arial" : guessedFamily))
      : normalizeDetectedFontFamily(hit.fontFamily);
    // Regular text strokes are ~7–11% of the font size, bold ~13–16%.
    const strokeRatio = sampled.strokeWidth / Math.max(1, fontSize);
    const bold = isOcr ? (hit.ocrBoldHint ?? (sampled.strokeWidth > 0 ? strokeRatio > 0.118 : Boolean(style?.bold))) : hit.bold;
    const italic = isOcr ? (hit.ocrItalicHint ?? Boolean(style?.italic)) : hit.italic;
    const horizontalScale = isOcr ? clamp(style?.horizontalScale ?? 1, 0.72, 1.34) : hit.horizontalScale;
    const lineHeight = isOcr ? 1.0 : 1.2;
    const objectHeight = isOcr ? Math.max(fontSize * 1.18, Math.min(Math.max(hit.height, sampled.glyphHeight), fontSize * 1.65)) : Math.max(hit.height, fontSize * 1.15);
    const objectY = isOcr ? Math.max(0, hit.y - Math.max(0, (objectHeight - hit.height) / 2)) : Math.max(0, hit.y - Math.max(0, -hit.descent * fontSize));
    const baselineOffset = isOcr
      ? (sampled.baselineY !== undefined ? clamp(sampled.baselineY - objectY, 0.5, Math.max(0.5, objectHeight - fontSize * 0.5)) : Math.max(0.5, fontSize * 0.18))
      : Math.max(0, hit.y - objectY);
    const isTableCell = hit.tableRow !== undefined && hit.tableColumn !== undefined;
    const coverPadX = isTableCell ? 0.2 : isOcr ? 0.8 : 1.5;
    const coverPadY = isTableCell ? 0.15 : isOcr ? 0.6 : 1.5;
    const whiteout: RectObject = {
      id: uid("source-cover"), type: "whiteout", sourceHitId: hit.id, pageInstanceId,
      x: Math.max(0, hit.x - coverPadX), y: Math.max(0, hitVisualY(hit) - coverPadY), width: Math.max(3, hit.width + coverPadX * 2), height: Math.max(3, hit.height + coverPadY * 2),
      rotation: 0, opacity: 1, fill: sampled.background, stroke: sampled.background, strokeWidth: 0,
    };
    const text: TextObject = {
      id: uid(isOcr ? "ocr-text" : "replacement"), type: "text", sourceHitId: hit.id, pageInstanceId,
      x: hit.x, y: objectY, width: Math.max(hit.width, fontSize * 1.25), height: objectHeight, rotation: 0, opacity: 1,
      text: hit.text, fontSize, color: sampled.color, background: "transparent", bold, italic,
      underline: false, align: "left", letterSpacing: hit.letterSpacing ?? 0, lineHeight, source: isOcr ? "ocr" : "replacement",
      fontRef: hit.fontRef, fontFamily, loadedFontName: isOcr ? "" : hit.loadedFontName,
      fontMatch: isOcr ? "ocr" : hit.fontMatch, renderMode: "visual-match", ascent: isOcr ? 0.82 : hit.ascent, descent: isOcr ? -0.18 : hit.descent,
      baselineOffset, horizontalScale, autoStyle: true, matchedFontSize: fontSize, matchedHorizontalScale: horizontalScale,
      styleConfidence: isOcr
        ? clamp(
            clamp(1 - (style?.score ?? 1), 0, 1) * 0.45 +
            clamp((hit.confidence ?? 72) / 100, 0, 1) * 0.30 +
            clamp(sampled.contrast / 120, 0, 1) * 0.15 +
            (hit.ocrFontSizeHint ? 0.06 : 0) +
            (hit.ocrFontFamilyHint ? 0.04 : 0),
            0, 1,
          )
        : hit.fontMatch === "exact" ? 1 : hit.fontMatch === "family" ? 0.86 : 0.66,
    };
    return { whiteout, text };
  }, [ocrLanguage, sampleFromRaster]);

  const prepareOcrCanvas = useCallback((raster: RasterSample, variant: "contrast" | "binary") => {
    const canvas = document.createElement("canvas");
    canvas.width = raster.canvas.width;
    canvas.height = raster.canvas.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("OCR preprocessing canvas is unavailable.");
    ctx.drawImage(raster.canvas, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    const histogram = new Uint32Array(256);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const gray = Math.round(pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114);
      histogram[gray] += 1;
    }
    const total = Math.max(1, canvas.width * canvas.height);
    const percentile = (ratio: number) => {
      const target = Math.floor(total * ratio);
      let seen = 0;
      for (let value = 0; value < 256; value += 1) {
        seen += histogram[value];
        if (seen >= target) return value;
      }
      return 255;
    };
    const low = Math.min(220, percentile(0.02));
    const high = Math.max(low + 18, percentile(0.985));
    let threshold = 190;
    if (variant === "binary") {
      let sum = 0;
      for (let i = 0; i < 256; i += 1) sum += i * histogram[i];
      let sumBackground = 0; let weightBackground = 0; let best = -1;
      for (let i = 0; i < 256; i += 1) {
        weightBackground += histogram[i];
        if (!weightBackground) continue;
        const weightForeground = total - weightBackground;
        if (!weightForeground) break;
        sumBackground += i * histogram[i];
        const meanBackground = sumBackground / weightBackground;
        const meanForeground = (sum - sumBackground) / weightForeground;
        const between = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
        if (between > best) { best = between; threshold = i; }
      }
      threshold = clamp(threshold + 8, 145, 225);
    }
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const gray = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114;
      const stretched = clamp(((gray - low) / Math.max(1, high - low)) * 255, 0, 255);
      const value = variant === "binary" ? (gray < threshold ? 0 : 255) : Math.round(stretched);
      pixels[offset] = value; pixels[offset + 1] = value; pixels[offset + 2] = value; pixels[offset + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }, []);


  const detectTableGrid = useCallback((raster: RasterSample, binaryCanvas: HTMLCanvasElement, sourceCanvas: HTMLCanvasElement): TableGridModel | null => {
    const binaryCtx = binaryCanvas.getContext("2d", { willReadFrequently: true });
    if (!binaryCtx) return null;
    const width = binaryCanvas.width;
    const height = binaryCanvas.height;
    if (width < 80 || height < 80) return null;
    const pixels = binaryCtx.getImageData(0, 0, width, height).data;
    const inkMask = new Uint8Array(width * height);
    const rowCounts = new Uint32Array(height);
    const colCounts = new Uint32Array(width);
    const rowLongestRun = new Uint32Array(height);
    const colLongestRun = new Uint32Array(width);
    for (let y = 0; y < height; y += 1) {
      let run = 0;
      for (let x = 0; x < width; x += 1) {
        if (pixels[(y * width + x) * 4] >= 128) { run = 0; continue; }
        inkMask[y * width + x] = 1;
        rowCounts[y] += 1;
        colCounts[x] += 1;
        run += 1;
        if (run > rowLongestRun[y]) rowLongestRun[y] = run;
      }
    }
    for (let x = 0; x < width; x += 1) {
      let run = 0;
      for (let y = 0; y < height; y += 1) {
        if (!inkMask[y * width + x]) { run = 0; continue; }
        run += 1;
        if (run > colLongestRun[x]) colLongestRun[x] = run;
      }
    }
    const cluster = (values: number[]) => {
      if (!values.length) return [] as number[];
      const groups: number[][] = [[values[0]]];
      for (const value of values.slice(1)) {
        const group = groups[groups.length - 1];
        if (value - group[group.length - 1] <= 3) group.push(value);
        else groups.push([value]);
      }
      return groups.map((group) => Math.round(group.reduce((sum, value) => sum + value, 0) / group.length));
    };
    const horizontalLines = cluster(Array.from({ length: height }, (_, y) => y).filter((y) =>
      rowCounts[y] >= Math.max(45, Math.round(width * 0.24)) && rowLongestRun[y] >= Math.max(35, Math.round(width * 0.20))));
    const verticalLines = cluster(Array.from({ length: width }, (_, x) => x).filter((x) =>
      colCounts[x] >= Math.max(45, Math.round(height * 0.12)) && colLongestRun[x] >= Math.max(40, Math.round(height * 0.10))));
    if (horizontalLines.length < 2 || verticalLines.length < 2) return null;
    if (horizontalLines.length < 3 && verticalLines.length < 3) return null;
    if (horizontalLines.length > 90 || verticalLines.length > 90) return null;

    const cleaned = document.createElement("canvas");
    cleaned.width = sourceCanvas.width;
    cleaned.height = sourceCanvas.height;
    const cleanedCtx = cleaned.getContext("2d");
    if (!cleanedCtx) return null;
    cleanedCtx.fillStyle = "#ffffff";
    cleanedCtx.fillRect(0, 0, cleaned.width, cleaned.height);
    cleanedCtx.drawImage(sourceCanvas, 0, 0);
    const rulePad = Math.max(1, Math.round(raster.scale * 0.55));
    cleanedCtx.fillStyle = "#ffffff";
    for (const y of horizontalLines) cleanedCtx.fillRect(0, Math.max(0, y - rulePad), width, rulePad * 2 + 1);
    for (const x of verticalLines) cleanedCtx.fillRect(Math.max(0, x - rulePad), 0, rulePad * 2 + 1, height);

    const cells: TableCellRegion[] = [];
    for (let row = 0; row < horizontalLines.length - 1; row += 1) {
      const top = horizontalLines[row] + rulePad + 1;
      const bottom = horizontalLines[row + 1] - rulePad - 1;
      if (bottom - top < Math.max(10, Math.round(raster.scale * 4))) continue;
      for (let column = 0; column < verticalLines.length - 1; column += 1) {
        const left = verticalLines[column] + rulePad + 1;
        const right = verticalLines[column + 1] - rulePad - 1;
        if (right - left < Math.max(14, Math.round(raster.scale * 5))) continue;
        let ink = 0;
        const step = Math.max(1, Math.floor(Math.max(right - left, bottom - top) / 240));
        let sampled = 0;
        for (let y = top; y <= bottom; y += step) {
          for (let x = left; x <= right; x += step) {
            sampled += 1;
            if (pixels[(y * width + x) * 4] < 128) ink += 1;
          }
        }
        if (ink < Math.max(3, sampled * 0.0015)) continue;
        const pdfX = left / raster.scale;
        const pdfTop = top / raster.scale;
        const pdfRight = right / raster.scale;
        const pdfBottom = bottom / raster.scale;
        cells.push({
          row, column, x: pdfX, y: Math.max(0, raster.height - pdfBottom),
          width: Math.max(1, pdfRight - pdfX), height: Math.max(1, pdfBottom - pdfTop),
          pixelLeft: left, pixelTop: top, pixelRight: right, pixelBottom: bottom,
        });
      }
    }
    return cells.length >= 2 ? { canvas: cleaned, cells, horizontalLines, verticalLines } : null;
  }, []);

  const markTableHits = useCallback((hits: TextHit[], cells: TableCellRegion[]) => hits.map((hit) => {
    const cx = hit.x + hit.width / 2;
    const cy = hit.y + hit.height / 2;
    const cell = cells.find((candidate) => cx >= candidate.x && cx <= candidate.x + candidate.width && cy >= candidate.y && cy <= candidate.y + candidate.height);
    return cell ? { ...hit, tableRow: cell.row, tableColumn: cell.column, tableCell: { x: cell.x, y: cell.y, width: cell.width, height: cell.height } } : hit;
  }), []);

  const mergeOcrHits = useCallback((groups: TextHit[][]) => {
    const merged: TextHit[] = [];
    const overlapRatio = (a: TextHit, b: TextHit) => {
      const left = Math.max(a.x, b.x); const right = Math.min(a.x + a.width, b.x + b.width);
      const bottom = Math.max(a.y, b.y); const top = Math.min(a.y + a.height, b.y + b.height);
      const area = Math.max(0, right - left) * Math.max(0, top - bottom);
      return area / Math.max(1, Math.min(a.width * a.height, b.width * b.height));
    };
    const quality = (hit: TextHit) => (hit.text ? 1000 : 0) + (hit.confidence ?? 0) + (hit.tableRow !== undefined ? 15 : 0) - (hit.visualFallback ? 400 : 0);
    for (const candidate of groups.flat()) {
      const normalized = candidate.text.replace(/\s+/g, "").toLowerCase();
      const index = merged.findIndex((existing) => {
        const sameText = Boolean(normalized) && existing.text.replace(/\s+/g, "").toLowerCase() === normalized;
        return overlapRatio(existing, candidate) >= (sameText ? 0.34 : 0.68);
      });
      if (index < 0) merged.push(candidate);
      else if (quality(candidate) > quality(merged[index])) merged[index] = candidate;
      else if (merged[index].tableRow === undefined && candidate.tableRow !== undefined) merged[index] = { ...merged[index], tableRow: candidate.tableRow, tableColumn: candidate.tableColumn, tableCell: candidate.tableCell };
    }
    return merged.sort((a, b) => (b.y - a.y) || (a.x - b.x)).slice(0, 5000);
  }, []);


  const groupTableHitsByCell = useCallback((hits: TextHit[]) => {
    const buckets = new Map<string, TextHit[]>();
    for (const hit of hits) {
      if (hit.tableRow === undefined || hit.tableColumn === undefined || !hit.tableCell) continue;
      const key = `${hit.tableRow}:${hit.tableColumn}`;
      const bucket = buckets.get(key) ?? [];
      bucket.push(hit);
      buckets.set(key, bucket);
    }
    const grouped: TextHit[] = [];
    for (const bucket of buckets.values()) {
      const ordered = [...bucket].sort((a, b) => (b.y - a.y) || (a.x - b.x));
      const readable = ordered.filter((hit) => Boolean(hit.text.trim()));
      const base = [...(readable.length ? readable : ordered)].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0];
      if (!base) continue;
      const lineTolerance = Math.max(2, ordered.reduce((sum, hit) => sum + hit.height, 0) / Math.max(1, ordered.length) * 0.62);
      const lines: TextHit[][] = [];
      for (const hit of readable) {
        const center = hit.y + hit.height / 2;
        const line = lines.find((items) => {
          const average = items.reduce((sum, item) => sum + item.y + item.height / 2, 0) / items.length;
          return Math.abs(average - center) <= lineTolerance;
        });
        if (line) line.push(hit); else lines.push([hit]);
      }
      lines.sort((a, b) => {
        const ay = a.reduce((sum, item) => sum + item.y + item.height / 2, 0) / a.length;
        const by = b.reduce((sum, item) => sum + item.y + item.height / 2, 0) / b.length;
        return by - ay;
      });
      const text = lines.map((line) => [...line].sort((a, b) => a.x - b.x).map((hit) => hit.text.trim()).filter(Boolean).join(" ")).filter(Boolean).join("\n");
      const geometryHits = readable.length ? readable : ordered;
      const left = Math.min(...geometryHits.map((hit) => hit.x));
      const bottom = Math.min(...geometryHits.map((hit) => hit.y));
      const right = Math.max(...geometryHits.map((hit) => hit.x + hit.width));
      const top = Math.max(...geometryHits.map((hit) => hit.y + hit.height));
      const confidences = readable.map((hit) => hit.confidence).filter((value): value is number => Number.isFinite(value));
      grouped.push({
        ...base,
        id: `ocr-table-cell-hit-${base.sourceIndex}-${base.tableRow}-${base.tableColumn}`,
        text,
        x: left, y: bottom, width: Math.max(4, right - left), height: Math.max(7, top - bottom),
        confidence: confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : base.confidence,
        uncertain: !text || ordered.some((hit) => hit.uncertain),
        visualFallback: !text,
      });
    }
    return grouped.sort((a, b) => ((a.tableRow ?? 0) - (b.tableRow ?? 0)) || ((a.tableColumn ?? 0) - (b.tableColumn ?? 0)));
  }, []);

  const buildOcrContentCrop = useCallback((sourceCanvas: HTMLCanvasElement, binaryCanvas: HTMLCanvasElement, raster: RasterSample) => {
    const binaryCtx = binaryCanvas.getContext("2d", { willReadFrequently: true });
    if (!binaryCtx) return { canvas: sourceCanvas, offsetX: 0, offsetY: 0, scaleFactor: 1 };
    const { width, height } = binaryCanvas;
    const pixels = binaryCtx.getImageData(0, 0, width, height).data;
    let minX = width; let minY = height; let maxX = -1; let maxY = -1;
    const step = Math.max(1, Math.floor(Math.max(width, height) / 1800));
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const offset = (y * width + x) * 4;
        if (pixels[offset] >= 150) continue;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    if (maxX < minX || maxY < minY) return { canvas: sourceCanvas, offsetX: 0, offsetY: 0, scaleFactor: 1 };
    const marginX = Math.max(12, Math.round((maxX - minX + 1) * 0.04));
    const marginY = Math.max(12, Math.round((maxY - minY + 1) * 0.06));
    minX = clamp(minX - marginX, 0, width - 1); maxX = clamp(maxX + marginX, minX + 1, width - 1);
    minY = clamp(minY - marginY, 0, height - 1); maxY = clamp(maxY + marginY, minY + 1, height - 1);
    const cropWidth = Math.max(1, maxX - minX + 1);
    const cropHeight = Math.max(1, maxY - minY + 1);
    const contentRatio = (cropWidth * cropHeight) / Math.max(1, width * height);
    if (contentRatio > 0.92) return { canvas: sourceCanvas, offsetX: 0, offsetY: 0, scaleFactor: 1 };

    const targetMinWidth = Math.min(2600, Math.max(1700, Math.round(raster.width * raster.scale * 0.95)));
    const scaleFactor = clamp(targetMinWidth / cropWidth, 1, 2.2);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cropWidth * scaleFactor));
    canvas.height = Math.max(1, Math.round(cropHeight * scaleFactor));
    const ctx = canvas.getContext("2d");
    if (!ctx) return { canvas: sourceCanvas, offsetX: 0, offsetY: 0, scaleFactor: 1 };
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(sourceCanvas, minX, minY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    return { canvas, offsetX: minX, offsetY: minY, scaleFactor };
  }, []);

  const detectVisualTextRegions = useCallback((raster: RasterSample, sourceIndex: number): TextHit[] => {
    const binaryCanvas = prepareOcrCanvas(raster, "binary");
    const ctx = binaryCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    const width = binaryCanvas.width;
    const height = binaryCanvas.height;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const ink = new Uint8Array(width * height);
    const rowCounts = new Uint32Array(height);
    const colCounts = new Uint32Array(width);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        if (pixels[offset] >= 128) continue;
        const index = y * width + x;
        ink[index] = 1;
        rowCounts[y] += 1;
        colCounts[x] += 1;
      }
    }

    const blockedRows = new Uint8Array(height);
    const blockedCols = new Uint8Array(width);
    const rowRuleThreshold = Math.max(36, Math.round(width * 0.30));
    const colRuleThreshold = Math.max(48, Math.round(height * 0.22));
    for (let y = 0; y < height; y += 1) if (rowCounts[y] >= rowRuleThreshold) {
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy += 1) blockedRows[yy] = 1;
    }
    for (let x = 0; x < width; x += 1) if (colCounts[x] >= colRuleThreshold) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx += 1) blockedCols[xx] = 1;
    }

    const cleanRowCounts = new Uint32Array(height);
    for (let y = 0; y < height; y += 1) {
      if (blockedRows[y]) continue;
      let count = 0;
      for (let x = 0; x < width; x += 1) {
        if (blockedCols[x]) continue;
        count += ink[y * width + x];
      }
      cleanRowCounts[y] = count;
    }

    const activeThreshold = Math.max(2, Math.round(width * 0.001));
    const maxRowGap = Math.max(2, Math.round(raster.scale * 1.1));
    const bands: Array<{ top: number; bottom: number }> = [];
    let start = -1; let lastInk = -1; let gap = 0;
    for (let y = 0; y < height; y += 1) {
      if (cleanRowCounts[y] >= activeThreshold) {
        if (start < 0) start = y;
        lastInk = y; gap = 0;
      } else if (start >= 0) {
        gap += 1;
        if (gap > maxRowGap) {
          bands.push({ top: start, bottom: lastInk });
          start = -1; lastInk = -1; gap = 0;
        }
      }
    }
    if (start >= 0 && lastInk >= start) bands.push({ top: start, bottom: lastInk });

    const hits: TextHit[] = [];
    for (const band of bands) {
      const bandHeight = band.bottom - band.top + 1;
      if (bandHeight < Math.max(3, Math.round(raster.scale * 1.4)) || bandHeight > Math.max(100, Math.round(raster.scale * 42))) continue;
      const columnHasInk = new Uint8Array(width);
      for (let x = 0; x < width; x += 1) {
        if (blockedCols[x]) continue;
        let count = 0;
        for (let y = band.top; y <= band.bottom; y += 1) {
          if (blockedRows[y]) continue;
          count += ink[y * width + x];
        }
        if (count > 0) columnHasInk[x] = 1;
      }
      const raw: Array<{ left: number; right: number }> = [];
      let left = -1; let right = -1;
      for (let x = 0; x < width; x += 1) {
        if (columnHasInk[x]) {
          if (left < 0) left = x;
          right = x;
        } else if (left >= 0) {
          raw.push({ left, right });
          left = -1; right = -1;
        }
      }
      if (left >= 0) raw.push({ left, right });
      const mergeGap = Math.max(2, Math.round(bandHeight * 0.34));
      const merged: Array<{ left: number; right: number }> = [];
      for (const segment of raw) {
        const previous = merged[merged.length - 1];
        if (!previous || segment.left - previous.right - 1 > mergeGap) merged.push({ ...segment });
        else previous.right = segment.right;
      }

      for (const segment of merged) {
        const boxWidth = segment.right - segment.left + 1;
        if (boxWidth < Math.max(4, Math.round(bandHeight * 0.35))) continue;
        let dark = 0;
        for (let y = band.top; y <= band.bottom; y += 1) {
          for (let x = segment.left; x <= segment.right; x += 1) {
            if (blockedRows[y] || blockedCols[x]) continue;
            dark += ink[y * width + x];
          }
        }
        const density = dark / Math.max(1, boxWidth * bandHeight);
        if (density < 0.018 || density > 0.72) continue;
        const padX = Math.max(1, Math.round(raster.scale * 0.6));
        const padY = Math.max(1, Math.round(raster.scale * 0.35));
        const x0 = clamp(segment.left - padX, 0, width - 1);
        const x1 = clamp(segment.right + padX, x0 + 1, width - 1);
        const y0 = clamp(band.top - padY, 0, height - 1);
        const y1 = clamp(band.bottom + padY, y0 + 1, height - 1);
        const x = x0 / raster.scale;
        const top = y0 / raster.scale;
        const right = x1 / raster.scale;
        const bottom = y1 / raster.scale;
        const pdfWidth = Math.max(4, right - x);
        const pdfHeight = Math.max(7, bottom - top);
        const pdfY = Math.max(0, raster.height - bottom);
        hits.push({
          id: `ocr-visual-hit-${sourceIndex}-${hits.length}-${Math.round(x0)}-${Math.round(y0)}`,
          sourceIndex,
          text: "",
          x,
          y: pdfY,
          width: pdfWidth,
          height: pdfHeight,
          fontSize: clamp(Math.max(5.5, (bandHeight / raster.scale) * 1.08), 5.5, 28),
          fontRef: "ocr-visual",
          fontFamily: "Times New Roman",
          loadedFontName: "",
          fontMatch: "ocr" as FontMatch,
          bold: false,
          italic: false,
          ascent: 0.82,
          descent: -0.2,
          horizontalScale: 1,
          ocr: true,
          visualFallback: true,
        });
        if (hits.length >= 1800) return hits;
      }
    }
    return hits;
  }, [prepareOcrCanvas]);

  const collectOcrBoxes = useCallback((data: any, sourceIndex: number, pageWidth: number, pageHeight: number, scale: number, granularity: OcrGranularity, coordinateMap: { offsetX: number; offsetY: number; scaleFactor: number } = { offsetX: 0, offsetY: 0, scaleFactor: 1 }): TextHit[] => {
    const resolvedGranularity: "word" | "line" = granularity === "table" ? "word" : granularity;
    type OcrRow = {
      text: string;
      bbox: { x0: number; y0: number; x1: number; y1: number };
      confidence?: number;
      fontSizeHint?: number;
      fontFamilyHint?: string;
      boldHint?: boolean;
      italicHint?: boolean;
    };
    type TsvWord = OcrRow & { block: string; paragraph: string; line: string };
    const rows: OcrRow[] = [];
    const blocks = Array.isArray(data?.blocks) ? data.blocks : [];

    const parseTsvWords = (): TsvWord[] => {
      const tsv = typeof data?.tsv === "string" ? data.tsv : "";
      if (!tsv.trim()) return [];
      const lines = tsv.replace(/\r/g, "").split("\n").filter(Boolean);
      if (lines.length < 2) return [];
      const header = lines[0].split("\t");
      const indexOf = (name: string) => header.indexOf(name);
      const ix = {
        level: indexOf("level"), block: indexOf("block_num"), paragraph: indexOf("par_num"), line: indexOf("line_num"),
        left: indexOf("left"), top: indexOf("top"), width: indexOf("width"), height: indexOf("height"), conf: indexOf("conf"), text: indexOf("text"),
      };
      if ([ix.level, ix.left, ix.top, ix.width, ix.height, ix.text].some((value) => value < 0)) return [];
      const words: TsvWord[] = [];
      for (const line of lines.slice(1)) {
        const cols = line.split("\t");
        if (Number(cols[ix.level]) !== 5) continue;
        const text = String(cols[ix.text] ?? "").trim();
        if (!text) continue;
        const left = Number(cols[ix.left]); const top = Number(cols[ix.top]);
        const width = Number(cols[ix.width]); const height = Number(cols[ix.height]);
        const confidence = ix.conf >= 0 ? Number(cols[ix.conf]) : 100;
        if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
        words.push({
          text, confidence: Number.isFinite(confidence) ? confidence : 100,
          bbox: { x0: left, y0: top, x1: left + width, y1: top + height },
          block: ix.block >= 0 ? String(cols[ix.block] ?? "0") : "0",
          paragraph: ix.paragraph >= 0 ? String(cols[ix.paragraph] ?? "0") : "0",
          line: ix.line >= 0 ? String(cols[ix.line] ?? "0") : "0",
        });
      }
      return words;
    };

    const parseHocrRows = (wanted: OcrGranularity): OcrRow[] => {
      const hocr = typeof data?.hocr === "string" ? data.hocr : "";
      if (!hocr.trim() || typeof DOMParser === "undefined") return [];
      try {
        const doc = new DOMParser().parseFromString(hocr, "text/html");
        const selector = wanted === "word" ? ".ocrx_word" : ".ocr_line";
        return Array.from(doc.querySelectorAll(selector)).flatMap((node) => {
          const text = String(node.textContent ?? "").replace(/\s+/g, " ").trim();
          const title = String(node.getAttribute("title") ?? "");
          const match = title.match(/bbox\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/i);
          if (!text || !match) return [];
          const confidenceMatch = title.match(/x_wconf\s+(-?\d+(?:\.\d+)?)/i);
          const fontSizeMatch = title.match(/x_fsize\s+(-?\d+(?:\.\d+)?)/i);
          const fontFamilyMatch = title.match(/x_font\s+([^;]+)/i);
          const boldMatch = title.match(/x_bold\s+(true|false|1|0)/i);
          const italicMatch = title.match(/x_italic\s+(true|false|1|0)/i);
          return [{
            text,
            confidence: confidenceMatch ? Number(confidenceMatch[1]) : 50,
            bbox: { x0: Number(match[1]), y0: Number(match[2]), x1: Number(match[3]), y1: Number(match[4]) },
            fontSizeHint: fontSizeMatch ? Number(fontSizeMatch[1]) : undefined,
            fontFamilyHint: fontFamilyMatch ? fontFamilyMatch[1].trim().replace(/^['"]|['"]$/g, "") : undefined,
            boldHint: boldMatch ? /^(true|1)$/i.test(boldMatch[1]) : undefined,
            italicHint: italicMatch ? /^(true|1)$/i.test(italicMatch[1]) : undefined,
          }];
        });
      } catch {
        return [];
      }
    };

    const tsvWords = parseTsvWords();
    const hocrRows = parseHocrRows(resolvedGranularity);
    if (resolvedGranularity === "word") {
      // hOCR is preferred when available because hocr_font_info supplies a source-size hint.
      // Blocks/TSV remain fallbacks for engines/builds that do not return hOCR geometry.
      if (hocrRows.length) rows.push(...hocrRows);
      if (!rows.length) {
        for (const block of blocks) for (const paragraph of block?.paragraphs ?? []) for (const line of paragraph?.lines ?? []) {
          for (const word of line?.words ?? []) {
            const text = String(word?.text ?? "").trim();
            if (text && word?.bbox) rows.push({
              text, bbox: word.bbox, confidence: word.confidence,
              fontSizeHint: Number.isFinite(word?.pointsize) ? Number(word.pointsize) : undefined,
              fontFamilyHint: typeof word?.font_name === "string" ? word.font_name : undefined,
              boldHint: typeof word?.bold === "boolean" ? word.bold : undefined,
              italicHint: typeof word?.italic === "boolean" ? word.italic : undefined,
            });
          }
        }
      }
      if (!rows.length && Array.isArray(data?.words)) {
        for (const word of data.words) {
          const text = String(word?.text ?? "").trim();
          if (text && word?.bbox) rows.push({
            text, bbox: word.bbox, confidence: word.confidence,
            fontSizeHint: Number.isFinite(word?.pointsize) ? Number(word.pointsize) : undefined,
            fontFamilyHint: typeof word?.font_name === "string" ? word.font_name : undefined,
            boldHint: typeof word?.bold === "boolean" ? word.bold : undefined,
            italicHint: typeof word?.italic === "boolean" ? word.italic : undefined,
          });
        }
      }
      if (!rows.length && tsvWords.length) rows.push(...tsvWords);
    }

    if (resolvedGranularity === "line" && tsvWords.length) {
      const groups = new Map<string, TsvWord[]>();
      for (const word of tsvWords) {
        const key = `${word.block}:${word.paragraph}:${word.line}`;
        groups.set(key, [...(groups.get(key) ?? []), word]);
      }
      for (const words of groups.values()) {
        words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
        rows.push({
          text: words.map((word) => word.text).join(" "),
          confidence: words.reduce((sum, word) => sum + (word.confidence ?? 100), 0) / Math.max(1, words.length),
          bbox: {
            x0: Math.min(...words.map((word) => word.bbox.x0)), y0: Math.min(...words.map((word) => word.bbox.y0)),
            x1: Math.max(...words.map((word) => word.bbox.x1)), y1: Math.max(...words.map((word) => word.bbox.y1)),
          },
        });
      }
    }

    if (!rows.length && resolvedGranularity === "line" && hocrRows.length) rows.push(...hocrRows);

    if (!rows.length) {
      for (const block of blocks) for (const paragraph of block?.paragraphs ?? []) for (const line of paragraph?.lines ?? []) {
        const text = String(line?.text ?? "").trim();
        if (text && line?.bbox) rows.push({ text, bbox: line.bbox, confidence: line.confidence });
      }
    }
    const confidentRows = rows.filter((row) => (row.confidence ?? 100) >= 15);
    const usableRows = confidentRows.length ? confidentRows : rows.filter((row) => (row.confidence ?? 100) >= 0);
    return usableRows.map((row, index) => {
      const mapScale = Math.max(0.0001, coordinateMap.scaleFactor || 1);
      const mappedX0 = coordinateMap.offsetX + row.bbox.x0 / mapScale;
      const mappedY0 = coordinateMap.offsetY + row.bbox.y0 / mapScale;
      const mappedX1 = coordinateMap.offsetX + row.bbox.x1 / mapScale;
      const mappedY1 = coordinateMap.offsetY + row.bbox.y1 / mapScale;
      const x = clamp(mappedX0 / scale, 0, pageWidth);
      const top = clamp(mappedY0 / scale, 0, pageHeight);
      const right = clamp(mappedX1 / scale, x, pageWidth);
      const bottom = clamp(mappedY1 / scale, top, pageHeight);
      const width = Math.max(4, right - x);
      const height = Math.max(5, bottom - top);
      const y = Math.max(0, pageHeight - bottom);
      const confidence = Number.isFinite(row.confidence) ? Number(row.confidence) : 100;
      const cleaned = cleanOcrText(row.text, ocrLanguage, confidence);
      const geometry = cleaned.text ? inferOcrFontStyle(cleaned.text, width, Math.max(4, height * 0.72), 0.12, ocrLanguage) : null;
      const geometryUncertain = Boolean(geometry && geometry.score > 0.42);
      const safeText = cleaned.text;
      // hOCR x_fsize is in points at the 300 dpi we pass to Tesseract: convert it to
      // pixels on the OCR canvas, then back to PDF points.
      const hintedSize = Number.isFinite(row.fontSizeHint) && Number(row.fontSizeHint) > 0 ? (Number(row.fontSizeHint) * (300 / 72)) / mapScale / scale : undefined;
      const fontSize = clamp(hintedSize ?? height * 0.68, 5.5, 48);
      return {
        id: `ocr-${resolvedGranularity}-hit-${sourceIndex}-${index}-${Math.round(x)}-${Math.round(y)}`, sourceIndex, text: safeText,
        x, y, width, height, fontSize, fontRef: "ocr", fontFamily: normalizeDetectedFontFamily(row.fontFamilyHint || (ocrLanguage === "eng" ? "Arial" : "Noto Sans")), loadedFontName: "",
        fontMatch: "ocr" as FontMatch, bold: row.boldHint ?? false, italic: row.italicHint ?? false, ascent: 0.78, descent: -0.18, horizontalScale: 1, ocr: true,
        confidence, uncertain: cleaned.uncertain || geometryUncertain,
        ocrFontSizeHint: hintedSize, ocrFontFamilyHint: row.fontFamilyHint, ocrBoldHint: row.boldHint, ocrItalicHint: row.italicHint,
      };
    }).slice(0, 5000);
  }, [ocrLanguage]);

  const cancelOcr = useCallback(() => {
    ocrSessionRef.current += 1;
    ocrRunRef.current = false;
    const worker = ocrWorkerRef.current;
    ocrWorkerRef.current = null;
    if (worker) void terminateOcrWorkerSafely(worker);
    setOcrBusy(false);
    setHoveredTextHitId(null);
    setStatus("OCR stopped — you can retry the current page.");
  }, []);

  const runOcrForSources = useCallback(async (sourceIndexes: number[], automatic = false, granularityOverride?: OcrGranularity, region?: { x: number; y: number; width: number; height: number }) => {
    const pdf = pdfRef.current;
    if (!pdf || ocrRunRef.current) return {} as Record<number, TextHit[]>;
    const requestedSources = [...new Set(sourceIndexes)].filter((sourceIndex) => Number.isInteger(sourceIndex) && sourceIndex >= 0 && sourceIndex < pdf.numPages);
    if (!requestedSources.length) return {} as Record<number, TextHit[]>;
    const requestedGranularity = granularityOverride ?? ocrGranularity;
    const session = ocrSessionRef.current;
    ocrRunRef.current = true;
    const detectedBySource: Record<number, TextHit[]> = {};
    let totalHits = 0;
    let visualFallbackTotal = 0;
    setOcrBusy(true);
    setHoveredTextHitId(null);
    setError("");
    try {
      setStatus("Checking local OCR WebAssembly permission…");
      await verifyLocalOcrWasm();
      if (session !== ocrSessionRef.current) return detectedBySource;
      setStatus(automatic ? "Scanned/image page found — loading the text recognition engine…" : `Loading the text recognition engine for ${requestedGranularity} text…`);
      if (session !== ocrSessionRef.current) return detectedBySource;
      setStatus("Starting text recognition…");
      let lateWorker: Promise<any> | null = null;
      let worker: any = null;
      const logger = (message: any) => {
        if (session !== ocrSessionRef.current) return;
        const stage = String(message?.status ?? "Preparing OCR").replace(/_/g, " ");
        const progress = Number(message?.progress);
        const percent = Number.isFinite(progress) ? ` • ${Math.max(0, Math.min(100, Math.round(progress * 100)))}%` : "";
        setStatus(`OCR setup • ${stage}${percent}`);
      };
      // Engine and language files are served from this site (/ocr), never a CDN.
      const workerPromise = createLocalOcrWorker(ocrLanguage, logger);
      lateWorker = workerPromise;
      try {
        worker = await withOcrTimeout(
          workerPromise,
          45000,
          "Local OCR worker did not initialize within 45 seconds. Refresh the page and retry; AJN PDF stopped the scan instead of leaving it loading forever.",
        );
      } catch (workerError) {
        // If createWorker eventually resolves after the watchdog, terminate that late worker immediately.
        void lateWorker?.then((resolvedWorker) => terminateOcrWorkerSafely(resolvedWorker)).catch(() => undefined);
        throw workerError;
      }
      ocrWorkerRef.current = worker;
      try {
        for (let index = 0; index < requestedSources.length; index += 1) {
          if (session !== ocrSessionRef.current) break;
          const sourceIndex = requestedSources[index];
          setStatus(`Rendering page ${sourceIndex + 1} for OCR • ${index + 1}/${requestedSources.length}`);
          // Small scanned forms often place tiny text inside a large white page. Render at a higher
          // resolution and run a two-pass local OCR pipeline before giving up on word boxes.
          const raster = await withOcrTimeout(
            renderPageSample(sourceIndex, 2.8),
            25000,
            `Page ${sourceIndex + 1} could not be prepared for OCR within 25 seconds.`,
          );
          if (region) {
            // Area OCR: blank everything outside the chosen box; coordinates stay page-based.
            const ctx = raster.canvas.getContext("2d");
            if (ctx) {
              const left = Math.max(0, region.x * raster.scale);
              const top = Math.max(0, (raster.height - region.y - region.height) * raster.scale);
              const right = Math.min(raster.canvas.width, (region.x + region.width) * raster.scale);
              const bottom = Math.min(raster.canvas.height, (raster.height - region.y) * raster.scale);
              ctx.save();
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.rect(0, 0, raster.canvas.width, raster.canvas.height);
              ctx.rect(left, top, right - left, bottom - top);
              ctx.fill("evenodd");
              ctx.restore();
            }
          }
          const contrastCanvas = prepareOcrCanvas(raster, "contrast");
          const binaryCanvas = prepareOcrCanvas(raster, "binary");
          const contentCrop = buildOcrContentCrop(contrastCanvas, binaryCanvas, raster);
          const recognizePass = async (canvas: HTMLCanvasElement, psm: string, label: string) => {
            if (typeof worker.setParameters === "function") {
              await withOcrTimeout(
                Promise.resolve(worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: "1", user_defined_dpi: "300", hocr_font_info: "1" })),
                12000,
                `OCR ${label} setup did not finish in time.`,
              );
            }
            setStatus(`Recognizing page ${sourceIndex + 1} • ${label} • ${ocrLanguage.toUpperCase()} • ${requestedGranularity}`);
            return withOcrTimeout<OcrRecognizeResult>(
              Promise.resolve(worker.recognize(canvas, {}, { text: true, tsv: true, hocr: true, blocks: true })) as Promise<OcrRecognizeResult>,
              90000,
              `OCR page ${sourceIndex + 1} ${label} pass exceeded 90 seconds and was cancelled.`,
            );
          };

          const tableGrid = detectTableGrid(raster, binaryCanvas, contrastCanvas);
          const cropMap = { offsetX: contentCrop.offsetX, offsetY: contentCrop.offsetY, scaleFactor: contentCrop.scaleFactor };
          const hitGroups: TextHit[][] = [];
          let result: OcrRecognizeResult | null = null;

          // Normal document pass remains useful for paragraphs, labels and text outside tables.
          if (requestedGranularity !== "table") {
            result = await recognizePass(contentCrop.canvas, "6", contentCrop.scaleFactor > 1.01 || contentCrop.offsetX > 0 || contentCrop.offsetY > 0 ? "focused document area" : "enhanced document");
            hitGroups.push(collectOcrBoxes(result?.data ?? {}, sourceIndex, raster.width, raster.height, raster.scale, requestedGranularity, cropMap));
          }

          // Table-aware OCR removes long grid rules before recognition and maps each word back to its original cell.
          if (tableGrid && requestedGranularity !== "line") {
            setStatus(`Table detected on page ${sourceIndex + 1} • recognizing cell text…`);
            const tableResult = await recognizePass(tableGrid.canvas, "6", "table grid removed");
            let tableHits = collectOcrBoxes(tableResult?.data ?? {}, sourceIndex, raster.width, raster.height, raster.scale, "word");
            tableHits = markTableHits(tableHits, tableGrid.cells);
            hitGroups.push(tableHits);
            const tableTextCount = tableHits.filter((hit) => hit.text).length;
            if (requestedGranularity === "table" || tableTextCount < Math.max(4, Math.round(tableGrid.cells.length * 0.45))) {
              const sparseTableResult = await recognizePass(tableGrid.canvas, "11", "table sparse text");
              hitGroups.push(markTableHits(collectOcrBoxes(sparseTableResult?.data ?? {}, sourceIndex, raster.width, raster.height, raster.scale, "word"), tableGrid.cells));
            }
          }

          let hits = mergeOcrHits(hitGroups);
          const readableHits = hits.filter((hit) => Boolean(hit.text));
          const sourceTextLength = String(result?.data?.text ?? "").trim().length;
          const shouldRetrySparse = requestedGranularity !== "table" && (readableHits.length < 4 || (sourceTextLength > 28 && readableHits.length < 7));
          if (shouldRetrySparse) {
            setStatus(`Improving OCR boxes on page ${sourceIndex + 1} with high-contrast sparse-text recognition…`);
            const sparseResult = await recognizePass(binaryCanvas, "11", "high-contrast sparse text");
            hitGroups.push(collectOcrBoxes(sparseResult?.data ?? {}, sourceIndex, raster.width, raster.height, raster.scale, requestedGranularity === "line" ? "line" : "word"));
            hits = mergeOcrHits(hitGroups);
          }

          // Keep visual word-like regions for unread table cells and difficult scans. They stay blank until
          // the user types a replacement, so the editor never invents text that OCR did not read.
          const visualRegions = detectVisualTextRegions(raster, sourceIndex);
          const tableVisualRegions = tableGrid ? markTableHits(visualRegions, tableGrid.cells).filter((hit) => hit.tableRow !== undefined) : [];
          if (requestedGranularity === "table" && tableGrid) {
            const recognizedTableHits = hits.filter((hit) => hit.tableRow !== undefined && Boolean(hit.text.trim()));
            const outsideTableHits = hits.filter((hit) => hit.tableRow === undefined);
            const recognizedCellKeys = new Set(recognizedTableHits.map((hit) => `${hit.tableRow}:${hit.tableColumn}`));
            const unreadCellRegions = tableVisualRegions.filter((hit) => !recognizedCellKeys.has(`${hit.tableRow}:${hit.tableColumn}`));
            const tableCells = groupTableHitsByCell([...recognizedTableHits, ...unreadCellRegions]);
            hits = mergeOcrHits([outsideTableHits, tableCells]);
          }
          if (!hits.length) {
            setStatus(`OCR could not read reliable labels • detecting editable image-text regions on page ${sourceIndex + 1}…`);
            hits = visualRegions;
          }
          visualFallbackTotal += hits.filter((hit) => hit.visualFallback).length;
          detectedBySource[sourceIndex] = hits;
          totalHits += hits.length;
          setTextHits((current) => {
            // Force-OCR must work even when a scanned PDF carries a small/hidden native text layer.
            // Keep genuine native PDF hits and replace only the previous OCR layer.
            const inRegion = (hit: TextHit) => region ? hit.x + hit.width / 2 >= region.x && hit.x + hit.width / 2 <= region.x + region.width && hit.y + hit.height / 2 >= region.y && hit.y + hit.height / 2 <= region.y + region.height : true;
            const kept = (current[sourceIndex] ?? []).filter((hit) => !hit.ocr || !inRegion(hit));
            return { ...current, [sourceIndex]: [...kept, ...hits.filter(inRegion)] };
          });
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
      } finally {
        if (ocrWorkerRef.current === worker) ocrWorkerRef.current = null;
        await terminateOcrWorkerSafely(worker);
      }
      if (session === ocrSessionRef.current) {
        setShowImageHits(false);
        setMode("select");
        if (totalHits > 0) {
          if (visualFallbackTotal > 0) {
            setStatus(`Image-text regions ready • ${totalHits} editable region${totalHits === 1 ? "" : "s"} — OCR could not read every label, so hover a violet region, click once, and type the replacement`);
            setError("");
          } else {
            setStatus(`OCR ready • ${totalHits} editable ${requestedGranularity === "table" ? "table/word" : requestedGranularity} box${totalHits === 1 ? "" : "es"} — hover text, click once, then type`);
          }
        } else {
          setStatus("No editable text regions were detected on this page");
          setError("AJN PDF could not find OCR boxes or safe visual text regions on this scan. Try a clearer source image or use Add text/whiteout.");
        }
      }
      return detectedBySource;
    } catch (caught) {
      if (session !== ocrSessionRef.current) {
        setStatus("OCR stopped — you can retry the current page.");
        return detectedBySource;
      }
      setError(`${caught instanceof Error ? caught.message : "OCR could not run."} The PDF itself was not uploaded; manual text/whiteout tools remain available.`);
      setStatus("OCR unavailable");
      return detectedBySource;
    } finally {
      if (session === ocrSessionRef.current) {
        ocrRunRef.current = false;
        setOcrBusy(false);
      }
    }
  }, [buildOcrContentCrop, collectOcrBoxes, detectTableGrid, detectVisualTextRegions, groupTableHitsByCell, markTableHits, mergeOcrHits, ocrGranularity, ocrLanguage, prepareOcrCanvas, renderPageSample]);

  const scanCurrentPage = useCallback(async (granularity: OcrGranularity = ocrGranularity) => {
    if (activeSourceIndex === undefined || ocrBusy) return;
    setOcrGranularity(granularity);
    await runOcrForSources([activeSourceIndex], false, granularity);
  }, [activeSourceIndex, ocrBusy, ocrGranularity, runOcrForSources]);

  const scanAllPages = useCallback(async () => {
    if (!uniqueSourceIndexes.length || ocrBusy) return;
    await runOcrForSources(uniqueSourceIndexes, false, ocrGranularity);
  }, [ocrBusy, ocrGranularity, runOcrForSources, uniqueSourceIndexes]);

  const checkSideways = useCallback(async (sourceIndex: number) => {
    try {
      const sample = await renderPageSample(sourceIndex, 0.5);
      const sideways = textLooksSideways(sample.canvas);
      setSidewaysSources((current) => ({ ...current, [sourceIndex]: sideways }));
      return sideways;
    } catch {
      return false;
    }
  }, [renderPageSample]);

  const extractPageModel = useCallback(async (pdf: any, startIndex = 0) => {
    const hitMap: Record<number, TextHit[]> = {};
    const imageMap: Record<number, ImageHit[]> = {};
    const thumbMap: Record<number, string> = {};
    const ocrCandidatePages: number[] = [];
    const warnings: string[] = [];
    for (let sourceIndex = startIndex; sourceIndex < pdf.numPages; sourceIndex += 1) {
      if (pdfRef.current !== pdf) return { ocrCandidatePages: [], warnings: [], textlessPages: [] as number[] };
      let page: any = null;
      try {
        page = await pdf.getPage(sourceIndex + 1);
      } catch {
        hitMap[sourceIndex] = [];
        imageMap[sourceIndex] = [];
        ocrCandidatePages.push(sourceIndex);
        warnings.push(`page ${sourceIndex + 1} could not be inspected`);
        continue;
      }

      try {
        // Large documents get lighter thumbnails to keep memory low.
        const thumbViewport = page.getViewport({ scale: pdf.numPages > 150 ? 0.12 : 0.18 });
        const thumbCanvas = document.createElement("canvas");
        thumbCanvas.width = Math.max(1, Math.floor(thumbViewport.width));
        thumbCanvas.height = Math.max(1, Math.floor(thumbViewport.height));
        const thumbCtx = thumbCanvas.getContext("2d");
        if (thumbCtx) {
          await page.render({ canvasContext: thumbCtx, canvas: thumbCanvas, viewport: thumbViewport }).promise;
          thumbMap[sourceIndex] = thumbCanvas.toDataURL("image/jpeg", pdf.numPages > 150 ? 0.5 : 0.6);
        }
      } catch {
        warnings.push(`page ${sourceIndex + 1} thumbnail skipped`);
      }

      const hits: TextHit[] = [];
      try {
        const content = await page.getTextContent();
        const styles = (content.styles || {}) as Record<string, { fontFamily?: string; ascent?: number; descent?: number; vertical?: boolean }>;
        const commonObjs = (page as any).commonObjs;
        (content.items as any[]).forEach((item, index) => {
          if (!("str" in item) || !String(item.str).trim()) return;
          const transform = item.transform as number[];
          // Rotated or skewed text cannot be framed by an upright box; leave it as it is.
          if (Math.abs(transform[1] ?? 0) > 0.01 || Math.abs(transform[2] ?? 0) > 0.01) return;
          const fontSize = Math.max(6, Math.hypot(transform[2] ?? 0, transform[3] ?? 0));
          const style = styles[String(item.fontName)] || {};
          let fontObj: any = null;
          try { fontObj = commonObjs?.get?.(item.fontName) || null; } catch { fontObj = null; }
          const loadedFontName = String(fontObj?.loadedName || "").trim();
          // pdf.js exposes the real font name for some fonts only; otherwise map its
          // generic family to a common font so the editor and export stay consistent.
          const genericFamily = String(style.fontFamily || "sans-serif").toLowerCase();
          const realName = [fontObj?.name, /^g_d\d/.test(loadedFontName) ? "" : loadedFontName].map((value) => String(value || "").trim()).find(Boolean) || "";
          const fontFamily = realName || (genericFamily.includes("mono") ? "Courier New" : genericFamily === "serif" ? "Times New Roman" : "Arial");
          const fontMeta = `${item.fontName || ""} ${loadedFontName} ${fontFamily}`.toLowerCase();
          const bold = fontObj?.bold === true || fontObj?.black === true || /(bold|black|heavy|demi|semibold|semi-bold)/.test(fontMeta);
          const italic = fontObj?.italic === true || /(italic|oblique)/.test(fontMeta);
          const ascent = Number.isFinite(style.ascent) ? Number(style.ascent) : 0.82;
          const descent = Number.isFinite(style.descent) ? Number(style.descent) : -0.2;
          const width = Math.max(3, Number(item.width) || String(item.str).length * fontSize * 0.45);
          const height = Math.max(fontSize * Math.max(0.7, ascent - descent), Number(item.height) || fontSize);
          const familyLower = fontFamily.toLowerCase();
          const loadedAvailable = Boolean(loadedFontName) && Boolean(document.fonts?.check?.(`12px "${safeFontToken(loadedFontName)}"`));
          const refAvailable = Boolean(item.fontName) && Boolean(document.fonts?.check?.(`12px "${safeFontToken(String(item.fontName))}"`));
          const familySpecific = Boolean(fontFamily) && !genericFontFamilies.has(familyLower);
          const familyAvailable = familySpecific && Boolean(document.fonts?.check?.(`12px "${safeFontToken(fontFamily)}"`));
          const fontMatch: FontMatch = loadedAvailable || refAvailable ? "exact" : familyAvailable ? "family" : "fallback";
          const measureCanvas = document.createElement("canvas");
          const measureCtx = measureCanvas.getContext("2d");
          let horizontalScale = 1;
          let letterSpacing = 0;
          // Letter-spaced text ("S p a c e d") comes out of pdf.js with a space between
          // every character: edit it as the real word and keep the spacing as a style.
          let text = String(item.str);
          const spacedOut = /^(\S ){2,}\S$/.test(text);
          if (spacedOut) text = text.replace(/ /g, "");
          if (measureCtx) {
            measureCtx.font = `${italic ? "italic" : "normal"} ${bold ? 700 : 400} ${fontSize}px ${cssFontFamily({ fontFamily: normalizeDetectedFontFamily(fontFamily) })}`;
            const measured = measureCtx.measureText(text).width;
            if (spacedOut && measured > 0.1 && text.length > 1) letterSpacing = clamp((width - measured) / (text.length - 1), 0, fontSize);
            else if (measured > 0.1) horizontalScale = clamp(width / measured, 0.35, 2.5);
          }
          hits.push({
            id: `hit-${sourceIndex}-${index}`, sourceIndex, text, x: Number(transform[4]) || 0, y: Number(transform[5]) || 0,
            width, height, fontSize, fontRef: String(item.fontName || ""), fontFamily, loadedFontName, fontMatch,
            bold, italic, ascent, descent, horizontalScale, letterSpacing,
          });
        });
      } catch {
        warnings.push(`page ${sourceIndex + 1} text analysis skipped`);
      }
      hitMap[sourceIndex] = hits;

      let rawImageHits: ImageHit[] = [];
      let hasPageRaster = false;
      try {
        const baseViewport = page.getViewport({ scale: 1, rotation: 0 });
        rawImageHits = await imageHitsFromOperators(page, sourceIndex);
        hasPageRaster = rawImageHits.some((hit) => isPageBackgroundImageHit(hit, baseViewport.width, baseViewport.height));
        imageMap[sourceIndex] = rawImageHits.filter((hit) => !isPageBackgroundImageHit(hit, baseViewport.width, baseViewport.height));
      } catch {
        imageMap[sourceIndex] = [];
        warnings.push(`page ${sourceIndex + 1} image analysis skipped`);
      }

      // Missing text, a full-page raster, or failed optional analysis should never block preview.
      if (!hits.length || hasPageRaster) ocrCandidatePages.push(sourceIndex);
      if (pdfRef.current !== pdf) return { ocrCandidatePages: [], warnings: [], textlessPages: [] as number[] };
      // Appended pages merge into the existing model; a fresh document replaces it.
      if (startIndex) {
        setTextHits((current) => ({ ...current, ...hitMap }));
        setImageHits((current) => ({ ...current, ...imageMap }));
        setThumbnails((current) => ({ ...current, ...thumbMap }));
      } else {
        setTextHits({ ...hitMap });
        setImageHits({ ...imageMap });
        setThumbnails({ ...thumbMap });
      }
      if (sourceIndex % 3 === 0) {
        setStatus(`Preview ready • analysing page ${sourceIndex + 1} of ${pdf.numPages}…`);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
    if (pdfRef.current !== pdf) return { ocrCandidatePages: [], warnings: [], textlessPages: [] as number[] };
    const textlessPages = Object.keys(hitMap).map(Number).filter((index) => !hitMap[index].length);
    return { ocrCandidatePages: [...new Set(ocrCandidatePages)], warnings, textlessPages };
  }, []);

  // Picker, drop, retry and recovery all enter this single document transaction.
  const openFile = useCallback(async (nextFile: File, restore?: RestoreRecord) => {
    const attempt = ++uploadAttemptRef.current;
    ocrSessionRef.current += 1;
    const previousTask = loadingTaskRef.current;
    loadingTaskRef.current = null;
    pdfRef.current = null;
    analysedPdfRef.current = null;
    fileBytesRef.current = null;
    void previousTask?.destroy().catch(() => undefined);
    if (ocrWorkerRef.current) void terminateOcrWorkerSafely(ocrWorkerRef.current);
    ocrWorkerRef.current = null;
    ocrRunRef.current = false;
    setOcrBusy(false);
    openingPdfRef.current = true;
    pendingPdfRef.current = nextFile;
    setWorkspaceMode("editor");
    setFile(nextFile);
    setPendingPdf(nextFile);
    setSelectedPdfName(nextFile.name);
    setLoading(true);
    setPdfEngineReady(false);
    setCanvasPreviewReady(false);
    setPreviewError("");
    setError("");
    setPages([]);
    setObjects([]);
    setTextHits({});
    setImageHits({});
    setThumbnails({});
    setHistory([]);
    setFuture([]);
    clearSelection();
    setUploadStage("reading");
    setStatus(`Opening ${nextFile.name}…`);
    let task: any = null;
    const current = () => attempt === uploadAttemptRef.current;
    try {
      const validation = await withOcrTimeout(validatePdfFile(nextFile, MAX_FILE_MB), 15000, "Reading this PDF timed out. Try a local copy.");
      await ensurePdfJs();
      if (validation) throw new Error(validation);
      if (!current()) return false;
      const bytes = await withOcrTimeout(nextFile.arrayBuffer(), 20000, "Reading this PDF timed out.");
      if (!current()) return false;
      setUploadStage("parsing");
      task = pdfjsLib.getDocument(pdfDocumentOptions(new Uint8Array(bytes.slice(0))));
      loadingTaskRef.current = task;
      const pdf = await withOcrTimeout<any>(task.promise, 45000, "Opening this PDF timed out. Retry or choose another file.");
      if (!current()) { await task.destroy(); return false; }
      if (!pdf.numPages || pdf.numPages > MAX_PAGES) throw new Error(`Choose a PDF with 1–${MAX_PAGES} pages.`);
      // Encrypted inputs must be explicitly unlocked, never silently exported with permissions bypassed.
      await PDFDocument.load(bytes.slice(0), { ignoreEncryption: false, updateMetadata: false });
      if (!current()) { await task.destroy(); return false; }
      const restoredPages = restore?.pages?.filter((page) => Number.isInteger(page.sourceIndex) && page.sourceIndex >= 0 && page.sourceIndex < pdf.numPages && typeof page.instanceId === "string");
      const initialPages = restoredPages?.length ? clonePages(restoredPages) : Array.from({ length: pdf.numPages }, (_, sourceIndex) => ({ instanceId: uid("page"), sourceIndex, rotation: 0 }));
      const firstPage = await pdf.getPage(initialPages[0].sourceIndex + 1);
      if (!current()) return false;
      const viewport = firstPage.getViewport({ scale: 1, rotation: 0 });
      fileBytesRef.current = bytes;
      pdfRef.current = pdf;
      setPageSize({ width: viewport.width, height: viewport.height });
      const available = (viewportRef.current?.clientWidth ?? window.innerWidth) - (window.innerWidth < 640 ? 24 : 48);
      setZoom(clamp(available / Math.max(1, viewport.width), 0.35, DEFAULT_ZOOM));
      if (restore) {
        const restored = await sanitizeRestoredObjectsForPdf(restore.objects, initialPages, pdf, restore.schemaVersion !== 70);
        if (!current()) return false;
        setObjects(restored);
      }
      setPages(initialPages);
      setActivePageId(initialPages[0].instanceId);
      setPdfEngineReady(true);
      setUploadStage("ready");
      setStatus(`Rendering page 1 of ${pdf.numPages}…`);
      setPendingPdf(null);
      pendingPdfRef.current = null;
      return true;
    } catch (caught) {
      void task?.destroy().catch(() => undefined);
      if (!current()) return false;
      pdfRef.current = null;
      fileBytesRef.current = null;
      setPdfEngineReady(false);
      setUploadStage("error");
      const message = caught instanceof Error ? caught.message : "This PDF could not be opened.";
      setError(/password|encrypt/i.test(message)
        ? "This PDF is password protected. Unlock a copy using Unlock PDF, then open it here."
        : /invalid pdf|structure|xref|unexpected|bad|corrupt|missing pdf|format error/i.test(message)
          ? "This PDF is damaged and could not be opened. Try Repair PDF first, then open the repaired copy here."
          : message);
      setStatus("Choose another PDF or retry opening this file.");
      return false;
    } finally {
      if (current()) { openingPdfRef.current = false; setLoading(false); }
    }
  }, [clearSelection]);

  // Optional inspection starts only after a real canvas has rendered successfully.
  useEffect(() => {
    const pdf = pdfRef.current;
    if (!canvasPreviewReady || !pdf || analysedPdfRef.current === pdf) return;
    analysedPdfRef.current = pdf;
    setUploadStage("analysing");
    void extractPageModel(pdf).then(({ ocrCandidatePages, warnings, textlessPages }) => {
      if (pdfRef.current !== pdf) return;
      setUploadStage("ready");
      setStatus(warnings.length ? "Preview ready. Some content could not be detected; you can still add edits." : ocrCandidatePages.length ? "Preview ready. Use Scan page to recognize text in scanned pages." : "Preview ready. Tap or click any text to edit it.");
      // A scanned page has no text to click: recognize the page being viewed right away.
      const viewing = currentPagesRef.current.find((page) => page.instanceId === activePageIdRef.current)?.sourceIndex ?? currentPagesRef.current[0]?.sourceIndex;
      // Sideways scans are straightened first (OCR cannot read rotated lines).
      if (viewing !== undefined && textlessPages.includes(viewing)) void checkSideways(viewing).then((sideways) => { if (!sideways && pdfRef.current === pdf) void runOcrForSources([viewing], true); });
    }).catch(() => {
      if (pdfRef.current === pdf) { setUploadStage("ready"); setStatus("Preview ready. Content detection is unavailable; you can still add edits."); }
    });
  }, [canvasPreviewReady, checkSideways, extractPageModel, runOcrForSources]);

  // Check scanned pages for sideways text when they are first viewed.
  useEffect(() => {
    if (activeSourceIndex === undefined || uploadStage !== "ready" || sidewaysSources[activeSourceIndex] !== undefined) return;
    const hits = textHits[activeSourceIndex];
    if (!hits || hits.length) return;
    void checkSideways(activeSourceIndex);
  }, [activeSourceIndex, checkSideways, sidewaysSources, textHits, uploadStage]);

  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    void openFile(initialFile, restore);
  }, [initialFile, openFile, restore]);

  const retryEditorEngine = useCallback(() => {
    const retryFile = pendingPdfRef.current ?? pendingPdf ?? file;
    if (!retryFile) {
      setError("Choose a PDF first, then retry the editor engine.");
      return;
    }
    if (openingPdfRef.current) {
      setStatus(`Editor engine is still opening ${retryFile.name}…`);
      return;
    }
    void openFile(retryFile);
  }, [file, openFile, pendingPdf]);

  useEffect(() => {
    if (!activePage || !pdfRef.current) {
      setCanvasPreviewReady(false);
      return;
    }
    let cancelled = false;
    let activeRenderTask: any = null;

    const renderIntoCanvas = async (page: any, viewport: any, canvas: HTMLCanvasElement, ratio: number) => {
      canvas.width = Math.max(1, Math.ceil(viewport.width * ratio));
      canvas.height = Math.max(1, Math.ceil(viewport.height * ratio));
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("PDF preview canvas is unavailable.");
      if (typeof ctx.resetTransform === "function") ctx.resetTransform();
      else ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      activeRenderTask = page.render({
        canvasContext: ctx,
        canvas,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        background: "rgb(255,255,255)",
      });
      await withOcrTimeout(activeRenderTask.promise, 30000, "PDF preview rendering timed out after 30 seconds.");
    };

    const render = async () => {
      setCanvasPreviewReady(false);
      setPreviewRendering(true);
      setPreviewError("");
      try {
        const page = await withOcrTimeout<any>(pdfRef.current.getPage(activePage.sourceIndex + 1), 15000, "This PDF page could not be loaded for preview.");
        const baseViewport = page.getViewport({ scale: 1, rotation: 0 });
        if (!cancelled) { setPageSize({ width: baseViewport.width, height: baseViewport.height }); setSourceRotation(page.rotate || 0); }
        const viewport = page.getViewport({ scale: zoom, rotation: 0 });
        const canvas = canvasRef.current;
        if (!canvas) throw new Error("PDF preview surface is not mounted yet.");
        const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
        try {
          await renderIntoCanvas(page, viewport, canvas, ratio);
        } catch (primaryError) {
          if (cancelled) return;
          // Conservative fallback for browser/GPU/canvas edge cases: render at CSS resolution.
          try { activeRenderTask?.cancel?.(); } catch { /* no-op */ }
          activeRenderTask = null;
          await renderIntoCanvas(page, viewport, canvas, 1);
          if (!cancelled) setStatus("Preview ready • compatibility canvas mode enabled");
          void primaryError;
        }
        if (!cancelled) {
          setCanvasPreviewReady(true);
          setPdfEngineReady(true);
        }
      } catch (caught) {
        if (!cancelled) {
          const message = caught instanceof Error ? caught.message : "This page could not be rendered.";
          setCanvasPreviewReady(false);
          setPreviewError(message);
          setError(`Page preview failed: ${message}. Retry the preview or choose another PDF.`);
        }
      } finally {
        if (!cancelled) setPreviewRendering(false);
      }
    };
    void render();
    return () => {
      cancelled = true;
      try { activeRenderTask?.cancel?.(); } catch { /* no-op */ }
    };
  }, [activePage, previewRenderNonce, zoom]);

  const screenToPdf = useCallback((clientX: number, clientY: number) => {
    const surface = pageSurfaceRef.current;
    if (!surface) return { x: 0, y: 0 };
    const rect = surface.getBoundingClientRect();
    const dx = (clientX - rect.left) / zoom, dy = (clientY - rect.top) / zoom;
    const [x, top] = viewRotation === 90 ? [dy, pageSize.height - dx] : viewRotation === 180 ? [pageSize.width - dx, pageSize.height - dy] : viewRotation === 270 ? [pageSize.width - dy, dx] : [dx, dy];
    return { x: clamp(x, 0, pageSize.width), y: clamp(pageSize.height - top, 0, pageSize.height) };
  }, [pageSize.height, pageSize.width, viewRotation, zoom]);

  const replaceTextHit = useCallback(async (hit: TextHit, pageInstanceId = activePage?.instanceId, focus = true) => {
    if (!pageInstanceId || convertedSourceIds.has(hit.id)) return;
    setStatus("Matching original text style…");
    try {
      const raster = await renderPageSample(hit.sourceIndex, hit.ocr ? 3.2 : 1.45);
      const pair = buildEditablePair(hit, pageInstanceId, raster);
      commitMutation(() => {
        setObjects((current) => [...current, pair.whiteout, pair.text]);
        if (focus) { selectOnly(pair.text.id); setInlineEditingId(pair.text.id); }
        setMode("select");
      });
      setStatus(hit.visualFallback || hit.uncertain ? "Image-text region ready — OCR was uncertain, type the replacement" : hit.ocr ? "OCR text converted with matched size/color/font estimate" : "Existing text converted to editable text");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Text could not be made editable.");
    }
  }, [activePage?.instanceId, buildEditablePair, commitMutation, convertedSourceIds, renderPageSample, selectOnly]);

  const activateTextHit = useCallback(async (hit: TextHit, pageInstanceId = activePage?.instanceId) => {
    if (!pageInstanceId || activatingTextHitId || convertedSourceIds.has(hit.id)) return;
    setActivatingTextHitId(hit.id);
    setHoveredTextHitId(hit.id);
    try {
      await replaceTextHit(hit, pageInstanceId, true);
    } finally {
      setActivatingTextHitId(null);
      setHoveredTextHitId(null);
    }
  }, [activePage?.instanceId, activatingTextHitId, convertedSourceIds, replaceTextHit]);

  const rematchSelectedTextStyle = useCallback(async () => {
    const item = selectedObject;
    if (!item || item.type !== "text" || !item.sourceHitId || loading || ocrBusy) return;
    const hit = sourceHitById.get(item.sourceHitId);
    if (!hit) { setStatus("Original text style source is no longer available for this object."); return; }
    setLoading(true);
    setError("");
    setStatus("Re-sampling original font, size and text color…");
    try {
      const raster = await renderPageSample(hit.sourceIndex, hit.ocr ? 3.4 : 1.8);
      const matched = buildEditablePair(hit, item.pageInstanceId, raster).text;
      let fontSize = matched.fontSize;
      const horizontalScale = matched.horizontalScale;
      let width = Math.max(hit.width, matched.width);
      let height = Math.max(hit.height, matched.height);
      if (!textMeasureCanvasRef.current) textMeasureCanvasRef.current = document.createElement("canvas");
      const ctx = textMeasureCanvasRef.current.getContext("2d");
      if (ctx && item.text) {
        const probe = { ...item, fontFamily: matched.fontFamily, fontSize: matched.fontSize, bold: matched.bold, italic: matched.italic } as TextObject;
        ctx.font = cssFont(probe, matched.fontSize);
        const lines = item.text.split(/\r?\n/);
        const measured = Math.max(1, ...lines.map((line) => ctx.measureText(line || " ").width)) * horizontalScale;
        const cell = hit.tableCell;
        const maxWidth = cell ? Math.max(MIN_OBJECT_SIZE, cell.x + cell.width - item.x - 1) : Math.max(MIN_OBJECT_SIZE, hit.width * 1.08);
        const maxHeight = cell ? Math.max(MIN_OBJECT_SIZE, cell.y + cell.height - item.y - 1) : Math.max(MIN_OBJECT_SIZE, hit.height * 1.18);
        const fit = Math.min(1, maxWidth / measured, maxHeight / Math.max(1, lines.length * matched.fontSize * matched.lineHeight));
        fontSize = clamp(matched.fontSize * fit, 5, matched.fontSize);
        width = clamp(Math.max(hit.width, Math.min(measured * (fontSize / matched.fontSize) + 2, maxWidth)), MIN_OBJECT_SIZE, maxWidth);
        height = clamp(Math.max(hit.height, lines.length * fontSize * matched.lineHeight + 1), MIN_OBJECT_SIZE, maxHeight);
      }
      updateObject(item.id, {
        fontFamily: matched.fontFamily, loadedFontName: matched.loadedFontName, fontMatch: matched.fontMatch, renderMode: "visual-match",
        fontSize, matchedFontSize: matched.fontSize, color: matched.color, bold: matched.bold, italic: matched.italic,
        horizontalScale, matchedHorizontalScale: horizontalScale, lineHeight: matched.lineHeight, baselineOffset: matched.baselineOffset,
        width, height, autoStyle: true, styleConfidence: matched.styleConfidence,
      } as Partial<EditorObject>, true);
      setStatus(`Original style matched automatically • ${matched.fontFamily} • ${matched.fontSize.toFixed(1)} pt • ${matched.color}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Original text style could not be re-sampled.");
    } finally {
      setLoading(false);
    }
  }, [buildEditablePair, loading, ocrBusy, renderPageSample, selectedObject, sourceHitById, updateObject]);

  const makeDetectedScanTextEditable = useCallback(async (tableOnly = false) => {
    if (!activePage || activeSourceIndex === undefined || loading || ocrBusy) return;
    const hits = (textHits[activeSourceIndex] ?? []).filter((hit) =>
      hit.ocr && !hit.visualFallback && !convertedSourceIds.has(hit.id) && (!tableOnly || hit.tableRow !== undefined));
    if (!hits.length) {
      setStatus(tableOnly ? "No recognized table words are waiting to be converted" : "No recognized scan words are waiting to be converted");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const raster = await renderPageSample(activeSourceIndex, 2.8);
      const additions: EditorObject[] = [];
      const created: string[] = [];
      for (const hit of hits) {
        const pair = buildEditablePair(hit, activePage.instanceId, raster);
        additions.push(pair.whiteout, pair.text);
        created.push(pair.text.id);
      }
      commitMutation(() => {
        setObjects((current) => [...current, ...additions]);
        setSelectedIds(created.length ? [created[0]] : []);
        setMode("select");
      });
      setStatus(`${created.length} ${tableOnly ? "table cell" : "scan word"}${created.length === 1 ? "" : "s"} made editable — double-click any ${tableOnly ? "cell" : "word"} to type`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Detected scan text could not be converted safely.");
    } finally {
      setLoading(false);
    }
  }, [activePage, activeSourceIndex, buildEditablePair, commitMutation, convertedSourceIds, loading, ocrBusy, renderPageSample, textHits]);

  const bulkMakeEditable = useCallback(async (scope: "page" | "document") => {
    if (!pages.length) return;
    setLoading(true);
    setError("");
    try {
      const targetPages = scope === "page" && activePage ? [activePage] : pages;
      const newObjects: EditorObject[] = [];
      const createdIds: string[] = [];
      for (let pageIndex = 0; pageIndex < targetPages.length; pageIndex += 1) {
        const page = targetPages[pageIndex];
        const hits = (textHits[page.sourceIndex] ?? []).filter((hit) => !hit.visualFallback && !convertedSourceIds.has(hit.id));
        if (!hits.length) continue;
        setStatus(`Making text editable • page ${pages.findIndex((value) => value.instanceId === page.instanceId) + 1} • ${pageIndex + 1}/${targetPages.length}`);
        // Scanned words need a sharper render so stroke weight and serifs can be measured.
        const raster = await renderPageSample(page.sourceIndex, hits.some((hit) => hit.ocr) ? 2.8 : 1.35);
        for (const hit of hits) {
          const pair = buildEditablePair(hit, page.instanceId, raster);
          newObjects.push(pair.whiteout, pair.text);
          createdIds.push(pair.text.id);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      if (!newObjects.length) { setStatus("All detected text in this scope is already editable"); return; }
      commitMutation(() => {
        setObjects((current) => [...current, ...newObjects]);
        setSelectedIds(createdIds.length ? [createdIds[0]] : []);
        setMode("select");
      });
      setStatus(`${createdIds.length} text block${createdIds.length === 1 ? "" : "s"} made editable — click any text to select, double-click to type`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Bulk text conversion stopped safely.");
    } finally {
      setLoading(false);
    }
  }, [activePage, buildEditablePair, commitMutation, convertedSourceIds, pages, renderPageSample, textHits]);

  const replaceAllMatches = useCallback(async () => {
    const query = searchQuery.trim();
    if (!query) return;
    setLoading(true);
    setError("");
    try {
      const lower = query.toLowerCase();
      const additions: EditorObject[] = [];
      let detectedCount = 0;
      const pageGroups = new Map<number, Array<{ page: PageInstance; hit: TextHit }>>();
      pages.forEach((page) => {
        (textHits[page.sourceIndex] ?? []).forEach((hit) => {
          if (hit.text.toLowerCase().includes(lower) && !convertedSourceIds.has(hit.id)) {
            const group = pageGroups.get(page.sourceIndex) ?? [];
            group.push({ page, hit });
            pageGroups.set(page.sourceIndex, group);
          }
        });
      });
      for (const [sourceIndex, group] of pageGroups) {
        setStatus(`Preparing Find & Replace on page ${sourceIndex + 1}…`);
        const raster = await renderPageSample(sourceIndex, group.some(({ hit }) => hit.ocr) ? 2.8 : 1.35);
        for (const { page, hit } of group) {
          const pair = buildEditablePair(hit, page.instanceId, raster);
          pair.text.text = pair.text.text.replace(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), replaceValue);
          additions.push(pair.whiteout, pair.text);
          detectedCount += 1;
        }
      }
      let editableCount = 0;
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matcher = new RegExp(escaped, "gi");
      commitMutation(() => {
        setObjects((current) => [
          ...current.map((item) => {
            if (item.type !== "text" || !item.text.toLowerCase().includes(lower)) return item;
            editableCount += 1;
            return { ...item, text: item.text.replace(matcher, replaceValue) };
          }),
          ...additions,
        ]);
        clearSelection();
      });
      setStatus(`Find & Replace complete • ${detectedCount + editableCount} text block${detectedCount + editableCount === 1 ? "" : "s"} updated`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Find & Replace could not complete.");
    } finally {
      setLoading(false);
    }
  }, [buildEditablePair, clearSelection, commitMutation, convertedSourceIds, pages, renderPageSample, replaceValue, searchQuery, textHits]);

  const replaceImageHit = useCallback(async (hit: ImageHit) => {
    if (!activePage || convertedSourceIds.has(hit.id)) return;
    try {
      setStatus("Preparing existing image for editing…");
      const raster = await renderPageSample(hit.sourceIndex, 1.8);
      const crop = document.createElement("canvas");
      crop.width = Math.max(1, Math.round(hit.width * raster.scale));
      crop.height = Math.max(1, Math.round(hit.height * raster.scale));
      const ctx = crop.getContext("2d");
      if (!ctx) throw new Error("Image crop canvas is unavailable.");
      const sx = Math.round(hit.x * raster.scale);
      const sy = Math.round((raster.height - hit.y - hit.height) * raster.scale);
      ctx.drawImage(raster.canvas, sx, sy, crop.width, crop.height, 0, 0, crop.width, crop.height);
      const cover: RectObject = {
        id: uid("image-cover"), type: "whiteout", sourceHitId: hit.id, pageInstanceId: activePage.instanceId,
        x: hit.x, y: hit.y, width: hit.width, height: hit.height, rotation: 0, opacity: 1, fill: "#ffffff", stroke: "#ffffff", strokeWidth: 0,
      };
      const image: ImageObject = {
        id: uid("existing-image"), type: "image", sourceHitId: hit.id, pageInstanceId: activePage.instanceId,
        x: hit.x, y: hit.y, width: hit.width, height: hit.height, rotation: 0, opacity: 1, dataUrl: crop.toDataURL("image/png"),
      };
      commitMutation(() => { setObjects((current) => [...current, cover, image]); selectOnly(image.id); });
      setStatus("Existing image is now movable, resizable and replaceable");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Existing image could not be extracted.");
    }
  }, [activePage, commitMutation, convertedSourceIds, renderPageSample, selectOnly]);

  const replaceSelectedImageFile = useCallback(async (picked: File) => {
    if (!selectedObject || selectedObject.type !== "image") return;
    try {
      const normalized = await normalizeImageToPng(picked);
      updateObject(selectedObject.id, { dataUrl: normalized.dataUrl } as Partial<EditorObject>, true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Replacement image could not be loaded.");
    }
  }, [selectedObject, updateObject]);

  const beginSurfaceAction = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!activePage || event.button !== 0) return;
    const point = screenToPdf(event.clientX, event.clientY);
    if (mode === "select") {
      const textHit = findTextHitAtPdfPoint(point.x, point.y);
      if (textHit) {
        event.preventDefault();
        event.stopPropagation();
        void activateTextHit(textHit);
        return;
      }
    }
    if (mode === "text") {
      event.preventDefault();
      event.stopPropagation();
      const next: TextObject = {
        id: uid("text"), type: "text", pageInstanceId: activePage.instanceId, x: point.x, y: Math.max(0, point.y - 24), width: 200, height: 34,
        rotation: 0, opacity: 1, text: "Edit text", fontSize: 14, color: "#111827", background: "transparent",
        bold: false, italic: false, underline: false, align: "left", letterSpacing: 0, lineHeight: 1.2, source: "new",
        fontRef: "manual", fontFamily: "Arial", loadedFontName: "", fontMatch: "fallback", renderMode: "vector",
        ascent: 0.82, descent: -0.2, baselineOffset: 3, horizontalScale: 1, autoStyle: false, matchedFontSize: 14, matchedHorizontalScale: 1,
      };
      commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); setInlineEditingId(next.id); setMode("select"); });
      return;
    }
    if (mode === "draw") {
      event.preventDefault();
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
      setInkDraft([point.x, point.y]);
      return;
    }
    if (mode === "note") {
      event.preventDefault();
      event.stopPropagation();
      const note: NoteObject = {
        id: uid("note"), type: "note", pageInstanceId: activePage.instanceId,
        x: clamp(point.x - NOTE_SIZE / 2, 0, pageSize.width - NOTE_SIZE), y: clamp(point.y - NOTE_SIZE / 2, 0, pageSize.height - NOTE_SIZE),
        width: NOTE_SIZE, height: NOTE_SIZE, rotation: 0, opacity: 1, text: "", color: "#facc15",
      };
      commitMutation(() => { setObjects((current) => [...current, note]); selectOnly(note.id); setMode("select"); setPanelOpen(true); });
      return;
    }
    if (["whiteout", "highlight", "rect", "ellipse", "redact", "link", "ocrRegion"].includes(mode)) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
      setDragDraft({ startX: point.x, startY: point.y, x: point.x, y: point.y });
      return;
    }
    if (mode === "select") clearSelection();
  };

  const moveSurfaceAction = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = screenToPdf(event.clientX, event.clientY);
    if (mode === "select" && !dragDraft && !inlineEditingId) {
      const hit = findTextHitAtPdfPoint(point.x, point.y);
      setHoveredTextHitId((current) => current === hit?.id ? current : (hit?.id ?? null));
    }
    if (inkDraft) {
      const lastX = inkDraft[inkDraft.length - 2];
      const lastY = inkDraft[inkDraft.length - 1];
      // Skip jitter: keep points at least ~0.6pt apart.
      if (Math.hypot(point.x - lastX, point.y - lastY) * zoom >= 1.5) setInkDraft((current) => current ? [...current, point.x, point.y] : current);
      return;
    }
    if (!dragDraft) return;
    setDragDraft((current) => current ? { ...current, x: point.x, y: point.y } : null);
  };

  const finishInk = () => {
    const raw = inkDraft;
    setInkDraft(null);
    if (!raw || !activePage) return;
    const xs = raw.filter((_, index) => index % 2 === 0);
    const ys = raw.filter((_, index) => index % 2 === 1);
    const pad = penWidth / 2 + 1;
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    const width = Math.max(MIN_OBJECT_SIZE, Math.max(...xs) + pad - x);
    const height = Math.max(MIN_OBJECT_SIZE, Math.max(...ys) + pad - y);
    const points = raw.map((value, index) => index % 2 === 0 ? (value - x) / width : (value - y) / height);
    const ink: InkObject = { id: uid("ink"), type: "ink", pageInstanceId: activePage.instanceId, x, y, width, height, rotation: 0, opacity: 1, points, stroke: penColor, strokeWidth: penWidth };
    // The pen stays active so several strokes can be drawn in a row.
    commitMutation(() => setObjects((current) => [...current, ink]));
  };

  const endSurfaceAction = () => {
    if (inkDraft) { finishInk(); return; }
    if (!dragDraft || !activePage) return;
    const x = Math.min(dragDraft.startX, dragDraft.x);
    const y = Math.min(dragDraft.startY, dragDraft.y);
    const width = Math.max(MIN_OBJECT_SIZE, Math.abs(dragDraft.x - dragDraft.startX));
    const height = Math.max(MIN_OBJECT_SIZE, Math.abs(dragDraft.y - dragDraft.startY));
    setDragDraft(null);
    if (mode === "ocrRegion") {
      setMode("select");
      if (width < 12 || height < 6) { setStatus("Drag a box around the text you want to recognize."); return; }
      void runOcrForSources([activePage.sourceIndex], false, ocrGranularity, { x, y, width, height });
      return;
    }
    if (mode === "link") {
      const item: LinkObject = { id: uid("link"), type: "link", pageInstanceId: activePage.instanceId, x, y, width, height, rotation: 0, opacity: 1, url: "https://" };
      commitMutation(() => { setObjects((current) => [...current, item]); selectOnly(item.id); setMode("select"); });
      return;
    }
    if (!["whiteout", "highlight", "rect", "ellipse", "redact"].includes(mode)) return;
    const type = mode as RectObject["type"];
    const item: RectObject = {
      id: uid(type), type, pageInstanceId: activePage.instanceId, x, y, width, height, rotation: 0,
      opacity: type === "highlight" ? 0.35 : 1,
      fill: type === "redact" ? "#000000" : type === "whiteout" ? "#ffffff" : type === "highlight" ? "#fde047" : "#ffffff",
      stroke: type === "rect" || type === "ellipse" ? "#2563eb" : type === "redact" ? "#000000" : "transparent",
      strokeWidth: type === "rect" || type === "ellipse" ? 1.5 : 0,
    };
    commitMutation(() => { setObjects((current) => [...current, item]); selectOnly(item.id); setMode("select"); });
  };

  const addImage = async (picked: File) => {
    if (!activePage) return;
    setError("");
    try {
      if (picked.size > 15 * 1024 * 1024) throw new Error("Image must be 15 MB or smaller.");
      const normalized = await normalizeImageToPng(picked);
      const width = Math.min(220, pageSize.width * 0.45);
      const height = Math.max(40, width * normalized.height / normalized.width);
      const next: ImageObject = {
        id: uid("image"), type: "image", pageInstanceId: activePage.instanceId,
        x: Math.max(20, (pageSize.width - width) / 2), y: Math.max(20, (pageSize.height - height) / 2),
        width, height, rotation: 0, opacity: 1, dataUrl: normalized.dataUrl,
      };
      commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Image could not be added.");
    }
  };

  const addSignature = (dataUrl: string) => {
    if (!activePage) return;
    const width = Math.min(210, pageSize.width * 0.4);
    const height = 75;
    const next: ImageObject = {
      id: uid("signature"), type: "signature", pageInstanceId: activePage.instanceId,
      x: Math.max(20, (pageSize.width - width) / 2), y: Math.max(20, pageSize.height * 0.2),
      width, height, rotation: 0, opacity: 1, dataUrl,
    };
    commitMutation(() => { setObjects((current) => [...current, next]); selectOnly(next.id); setSignatureOpen(false); });
  };

  const movePage = (direction: -1 | 1) => {
    if (!activePage) return;
    const index = pages.findIndex((page) => page.instanceId === activePage.instanceId);
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    commitMutation(() => setPages((current) => {
      const next = [...current];
      const [picked] = next.splice(index, 1);
      next.splice(target, 0, picked);
      return next;
    }));
  };

  const deletePage = () => {
    if (!activePage || pages.length <= 1) { setError("A PDF must keep at least one page."); return; }
    const index = pages.findIndex((page) => page.instanceId === activePage.instanceId);
    const remaining = pages.filter((page) => page.instanceId !== activePage.instanceId);
    commitMutation(() => {
      setPages(remaining);
      setObjects((current) => current.filter((item) => item.pageInstanceId !== activePage.instanceId));
      setActivePageId(remaining[Math.min(index, remaining.length - 1)]?.instanceId ?? "");
      clearSelection();
    });
  };

  const duplicatePage = () => {
    if (!activePage) return;
    const index = pages.findIndex((page) => page.instanceId === activePage.instanceId);
    const duplicate: PageInstance = { ...activePage, instanceId: uid("page-copy") };
    const clones = objects.filter((item) => item.pageInstanceId === activePage.instanceId).map((item) => ({ ...item, id: uid(item.type), pageInstanceId: duplicate.instanceId, sourceHitId: undefined })) as EditorObject[];
    commitMutation(() => {
      setPages((current) => { const next = [...current]; next.splice(index + 1, 0, duplicate); return next; });
      setObjects((current) => [...current, ...clones]);
      setActivePageId(duplicate.instanceId);
      clearSelection();
    });
  };

  const rotatePage = (delta: number) => {
    if (!activePage) return;
    commitMutation(() => setPages((current) => current.map((page) => page.instanceId === activePage.instanceId ? { ...page, rotation: (page.rotation + delta + 360) % 360 } : page)));
  };

  /**
   * Pages are added by appending them to the source PDF and reloading it.
   * Existing page indexes, detected text and edits stay valid because the
   * original pages are untouched and keep their positions.
   */
  const insertSourcePages = useCallback(async (build: (doc: PDFDocument) => Promise<void>, label: string, replaceActive = false) => {
    const anchor = activePage;
    if (!fileBytesRef.current || !pdfRef.current || !anchor) return;
    if (insertingPagesRef.current) { setStatus("Still adding pages — try again in a moment."); return; }
    insertingPagesRef.current = true;
    setError("");
    setStatus(`Adding ${label}…`);
    try {
      const doc = await PDFDocument.load(fileBytesRef.current.slice(0), { updateMetadata: false });
      const before = doc.getPageCount();
      await build(doc);
      const added = doc.getPageCount() - before;
      if (!added) { setStatus("No pages were added."); return; }
      if (currentPagesRef.current.length + added > MAX_PAGES) throw new Error(`A document can have up to ${MAX_PAGES} pages in the editor.`);
      const bytes = await doc.save();
      await ensurePdfJs();
      const pdf = await withOcrTimeout<any>(pdfjsLib.getDocument(pdfDocumentOptions(bytes.slice())).promise, 45000, "The new pages could not be opened.");
      const previous = pdfRef.current;
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      fileBytesRef.current = buffer;
      sourcePdfRef.current = null;
      analysedPdfRef.current = pdf;
      pdfRef.current = pdf;
      setFile((current) => current ? new File([buffer], current.name, { type: "application/pdf", lastModified: Date.now() }) : current);
      const inserted: PageInstance[] = Array.from({ length: added }, (_, offset) => ({ instanceId: uid("page"), sourceIndex: before + offset, rotation: 0 }));
      commitMutation(() => {
        setPages((current) => {
          const index = current.findIndex((page) => page.instanceId === anchor.instanceId);
          const next = [...current];
          next.splice(index < 0 ? next.length : replaceActive ? index : index + 1, replaceActive && index >= 0 ? 1 : 0, ...inserted);
          return next;
        });
        if (replaceActive) setObjects((current) => current.filter((item) => item.pageInstanceId !== anchor.instanceId));
        setActivePageId(inserted[0].instanceId);
        clearSelection();
      });
      setPreviewRenderNonce((value) => value + 1);
      // Let any render that still uses the old document finish first.
      window.setTimeout(() => { void previous?.destroy?.().catch?.(() => undefined); }, 8000);
      setStatus(replaceActive ? "Page straightened." : `Added ${added} page${added === 1 ? "" : "s"}.`);
      // The document is consistent again: further inserts may start while the new pages are analysed.
      insertingPagesRef.current = false;
      // If an earlier insert's analysis was cut short by this one, cover its pages too.
      const from = Math.min(extractFromRef.current ?? before, before);
      extractFromRef.current = from;
      const { textlessPages } = await extractPageModel(pdf, from);
      if (pdfRef.current === pdf) extractFromRef.current = null;
      if (pdfRef.current === pdf && textlessPages.includes(before) && label !== "a blank page") void runOcrForSources([before], true);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Pages could not be added.";
      setError(/encrypt|password/i.test(message) ? "That PDF is password protected. Unlock it first, then insert its pages." : message);
      setStatus("");
    } finally {
      insertingPagesRef.current = false;
    }
  }, [activePage, clearSelection, commitMutation, extractPageModel, runOcrForSources]);

  /** Rotate the page content itself (lossless, as a form XObject) so text runs left to right. */
  const straightenPage = (clockwise: number) => {
    const sourceIndex = activePage?.sourceIndex;
    if (sourceIndex === undefined) return;
    const turn = ((clockwise % 360) + 360) % 360;
    void insertSourcePages(async (doc) => {
      const original = doc.getPage(sourceIndex);
      const { width, height } = original.getSize();
      const embedded = await doc.embedPage(original);
      const page = doc.addPage(turn % 180 ? [height, width] : [width, height]);
      const matrix: [number, number, number, number, number, number] = turn === 90 ? [0, -1, 1, 0, 0, width] : turn === 180 ? [-1, 0, 0, -1, width, height] : turn === 270 ? [0, 1, -1, 0, height, 0] : [1, 0, 0, 1, 0, 0];
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
      page.drawPage(embedded, { x: 0, y: 0, width, height });
      page.pushOperators(popGraphicsState());
    }, "upright page", true);
  };

  const insertBlankPage = () => {
    const size = { width: pageSize.width || 595.28, height: pageSize.height || 841.89 };
    void insertSourcePages(async (doc) => { doc.addPage([size.width, size.height]); }, "a blank page");
  };

  const insertPagesFromPdf = (picked: File | undefined) => {
    if (!picked) return;
    void insertSourcePages(async (doc) => {
      const validation = await validatePdfFile(picked, MAX_FILE_MB);
      if (validation) throw new Error(validation);
      const other = await PDFDocument.load(await picked.arrayBuffer(), { ignoreEncryption: false, updateMetadata: false });
      const copied = await doc.copyPages(other, other.getPageIndices());
      copied.forEach((page) => doc.addPage(page));
    }, `pages from ${picked.name}`);
  };

  const renderSecureRedactedPage = useCallback(async (sourceIndex: number, redactions: RectObject[]) => {
    const raster = await renderPageSample(sourceIndex, 2.0);
    const ctx = raster.canvas.getContext("2d");
    if (!ctx) throw new Error("Secure redaction canvas is unavailable.");
    for (const item of redactions) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000000";
      ctx.fillRect(item.x * raster.scale, (raster.height - item.y - item.height) * raster.scale, item.width * raster.scale, item.height * raster.scale);
      ctx.restore();
    }
    return { dataUrl: raster.canvas.toDataURL("image/png"), width: raster.width, height: raster.height };
  }, [renderPageSample]);

  const addNoteAnnotation = useCallback((output: PDFDocument, page: any, item: NoteObject) => {
    const [r, g, b] = (() => { const c = hexToRgb(item.color) as unknown as { red: number; green: number; blue: number }; return [c.red, c.green, c.blue]; })();
    const annotation = output.context.obj({
      Type: "Annot",
      Subtype: "Text",
      Rect: [item.x, item.y, item.x + NOTE_SIZE, item.y + NOTE_SIZE],
      Contents: PDFHexString.fromText(item.text),
      T: PDFHexString.fromText("AJN PDF"),
      Name: "Comment",
      C: [r, g, b],
      F: 4,
      Open: false,
      M: PDFString.fromDate(new Date()),
    });
    const annotationRef = output.context.register(annotation);
    let annots: any = null;
    const existing = page.node.get(PDFName.of("Annots"));
    if (existing) {
      try { annots = output.context.lookup(existing); } catch { annots = null; }
    }
    if (!annots || typeof annots.push !== "function") {
      annots = output.context.obj([]);
      page.node.set(PDFName.of("Annots"), annots);
    }
    annots.push(annotationRef);
  }, []);

  const addLinkAnnotation = useCallback((output: PDFDocument, page: any, item: LinkObject) => {
    const url = item.url.trim();
    if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) return;
    const annotation = output.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [item.x, item.y, item.x + item.width, item.y + item.height],
      Border: [0, 0, 0],
      A: { S: "URI", URI: PDFString.of(url) },
    });
    const annotationRef = output.context.register(annotation);
    let annots: any = null;
    const existing = page.node.get(PDFName.of("Annots"));
    if (existing) {
      try { annots = output.context.lookup(existing); } catch { annots = null; }
    }
    if (!annots || typeof annots.push !== "function") {
      annots = output.context.obj([]);
      page.node.set(PDFName.of("Annots"), annots);
    }
    annots.push(annotationRef);
  }, []);

  const exportPdf = useCallback(async () => {
    if (!fileBytesRef.current || !pages.length) return;
    setExporting(true);
    setError("");
    setStatus("Preparing edited PDF…");
    try {
      await ensurePdfJs();
      const source = await PDFDocument.load(fileBytesRef.current.slice(0), { ignoreEncryption: false, updateMetadata: false });
      const output = await PDFDocument.create();
      const fonts = new FontCache(output);
      let usedSecureRedaction = false;
      let removedCharacters = 0;
      let imageTextCount = 0;
      let searchableWords = 0;
      let exactFontCount = 0;
      let searchableScriptCount = 0;
      for (let index = 0; index < pages.length; index += 1) {
        const plan = pages[index];
        setStatus(`Building page ${index + 1} of ${pages.length}…`);
        const ops = objects.filter((item) => item.pageInstanceId === plan.instanceId);
        const redactions = ops.filter((item): item is RectObject => item.type === "redact");
        const pageHits = textHits[plan.sourceIndex] ?? [];
        const convertedHere = new Set(ops.map((item) => item.sourceHitId).filter(Boolean) as string[]);
        const skippedCovers = new Set<string>();
        const reuseBySourceHit = new Map<string, ReusableFont>();
        let targetPage: any;
        if (redactions.length) {
          usedSecureRedaction = true;
          const secure = await renderSecureRedactedPage(plan.sourceIndex, redactions);
          targetPage = output.addPage([secure.width, secure.height]);
          const embedded = await output.embedPng(dataUrlToBytes(secure.dataUrl));
          targetPage.drawImage(embedded, { x: 0, y: 0, width: secure.width, height: secure.height });
        } else {
          const [copied] = await output.copyPages(source, [plan.sourceIndex]);
          output.addPage(copied);
          targetPage = copied;
          // Delete the original glyphs under edited text and white-out areas, so the old
          // words cannot be copied, searched or extracted from the new file.
          const covers = ops.filter((item): item is RectObject => item.type === "whiteout" && (!item.sourceHitId || sourceHitById.has(item.sourceHitId)));
          if (covers.length) {
            const boxes: RemovalBox[] = covers.map((item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }));
            try {
              const report = removeTextInBoxes(copied, boxes);
              covers.forEach((cover, coverIndex) => {
                removedCharacters += report.removed[coverIndex];
                const hit = cover.sourceHitId ? sourceHitById.get(cover.sourceHitId) : undefined;
                const fontUnder = report.fonts[coverIndex];
                if (hit && !hit.ocr && cover.sourceHitId && fontUnder) {
                  const reusable = reusableFontByKey(copied, fontUnder.key);
                  if (reusable) reuseBySourceHit.set(cover.sourceHitId, reusable);
                }
                // A native-text cover is no longer needed once every glyph under it is gone:
                // dropping it keeps table lines and colored backgrounds intact.
                if (hit && !hit.ocr && report.removed[coverIndex] > 0 && report.blocked[coverIndex] === 0 && !report.formsHaveText) skippedCovers.add(cover.id);
              });
            } catch (removalError) {
              console.warn("[AJN PDF] Text removal skipped on page", index + 1, removalError);
            }
          }
        }
        targetPage.setRotation(degrees(((source.getPage(plan.sourceIndex).getRotation().angle || 0) + plan.rotation) % 360));
        const rectangles = ops.filter((item): item is RectObject => ["whiteout", "highlight", "rect", "ellipse"].includes(item.type) && !skippedCovers.has(item.id));
        const images = ops.filter((item): item is ImageObject => item.type === "image" || item.type === "signature");
        const texts = ops.filter((item): item is TextObject => item.type === "text");
        const links = ops.filter((item): item is LinkObject => item.type === "link");
        const inks = ops.filter((item): item is InkObject => item.type === "ink");
        const notes = ops.filter((item): item is NoteObject => item.type === "note");
        for (const item of rectangles) {
          if (item.type === "ellipse") {
            targetPage.drawEllipse({ x: item.x + item.width / 2, y: item.y + item.height / 2, xScale: item.width / 2, yScale: item.height / 2, color: item.fill === "transparent" ? undefined : hexToRgb(item.fill), borderColor: item.stroke === "transparent" ? undefined : hexToRgb(item.stroke), borderWidth: item.strokeWidth, opacity: item.opacity });
          } else {
            targetPage.drawRectangle({ x: item.x, y: item.y, width: item.width, height: item.height, color: item.fill === "transparent" ? undefined : hexToRgb(item.fill), borderColor: item.stroke === "transparent" ? undefined : hexToRgb(item.stroke), borderWidth: item.strokeWidth, opacity: item.opacity });
          }
        }
        const drawPicture = async (dataUrl: string, item: { x: number; y: number; width: number; height: number; rotation: number; opacity: number; flipX?: boolean; flipY?: boolean }) => {
          const embedded = await output.embedPng(dataUrlToBytes(dataUrl));
          const rotation = rotationAroundCenter(item.x, item.y, item.width, item.height, item.rotation);
          const flipped = Boolean(item.flipX || item.flipY);
          if (rotation || flipped) targetPage.pushOperators(pushGraphicsState());
          if (rotation) targetPage.pushOperators(concatTransformationMatrix(...rotation));
          if (flipped) {
            // Mirror around the image centre (screen flips use the same centre).
            const fx = item.flipX ? -1 : 1;
            const fy = item.flipY ? -1 : 1;
            const cx = item.x + item.width / 2;
            const cy = item.y + item.height / 2;
            targetPage.pushOperators(concatTransformationMatrix(fx, 0, 0, fy, cx - fx * cx, cy - fy * cy));
          }
          targetPage.drawImage(embedded, { x: item.x, y: item.y, width: item.width, height: item.height, opacity: item.opacity });
          if (rotation || flipped) targetPage.pushOperators(popGraphicsState());
        };
        for (const item of images) await drawPicture(item.dataUrl, item);
        for (const item of texts) {
          if (item.background !== "transparent") targetPage.drawRectangle({ x: item.x, y: item.y, width: item.width, height: item.height, color: hexToRgb(item.background), opacity: item.opacity });
          const sourceHit = item.sourceHitId ? sourceHitById.get(item.sourceHitId) : undefined;
          const calibrate = sourceHit?.text && item.autoStyle !== false ? { calibrateText: sourceHit.text, calibrateWidth: sourceHit.width } : {};
          // Exact match: the original embedded font is reused when the style is unchanged
          // and every new character exists in it.
          const sameStyle = sourceHit && !sourceHit.ocr && item.fontFamily === normalizeDetectedFontFamily(sourceHit.fontFamily) && item.bold === sourceHit.bold && item.italic === sourceHit.italic;
          const reuse = sameStyle && item.sourceHitId ? reuseBySourceHit.get(item.sourceHitId) ?? null : null;
          const drawn = await drawVectorText(output, targetPage, { ...item, ...calibrate }, fonts, reuse);
          if (drawn === "exact") exactFontCount += 1;
          if (!drawn) {
            // Scripts the standard PDF fonts cannot encode (Hindi, Telugu…) keep the
            // browser's shaping by embedding a high-resolution image of the text.
            imageTextCount += 1;
            await ensureFontLoaded(item.fontFamily, item.bold, item.italic);
            await drawPicture(await rasterizeMatchedText(item), item);
            // …and add the same words as invisible text so they stay searchable.
            if (await drawInvisibleScriptText(targetPage, item, fonts)) searchableScriptCount += 1;
          }
        }
        // Scanned pages that were recognized become searchable: unedited OCR words are
        // laid down as invisible text exactly over the scan.
        if (makeSearchable && !redactions.length && pageHits.length && pageHits.every((hit) => hit.ocr)) {
          const words = pageHits.filter((hit) => hit.text && !hit.visualFallback && !convertedHere.has(hit.id));
          searchableWords += await drawInvisibleWords(targetPage, words, fonts);
        }
        for (const item of inks) {
          const d = inkPath(item.points, item.width, item.height);
          if (!d) continue;
          const rotation = rotationAroundCenter(item.x, item.y, item.width, item.height, item.rotation);
          if (rotation) targetPage.pushOperators(pushGraphicsState(), concatTransformationMatrix(...rotation));
          // Vector ink: sharp at any zoom and small in size.
          targetPage.drawSvgPath(d, { x: item.x, y: item.y + item.height, borderColor: hexToRgb(item.stroke), borderWidth: item.strokeWidth, borderOpacity: item.opacity, borderLineCap: LineCapStyle.Round });
          if (rotation) targetPage.pushOperators(popGraphicsState());
        }
        for (const item of links) addLinkAnnotation(output, targetPage, item);
        for (const item of notes) addNoteAnnotation(output, targetPage, item);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      output.setProducer("AJN PDF Browser Editor");
      output.setCreator("AJN PDF");
      setStatus("Saving PDF…");
      const bytes = await output.save({ useObjectStreams: true, addDefaultPage: false });
      if (bytes.length < 64 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error("Output validation failed before download.");
      setStatus("Checking the new PDF…");
      const checkTask = pdfjsLib.getDocument(pdfDocumentOptions(bytes.slice()));
      try {
        const check = await checkTask.promise;
        if (check.numPages !== pages.length) throw new Error("Output page-count validation failed.");
        await check.getPage(1);
      } finally {
        await checkTask.destroy();
      }
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      const filename = `${file?.name.replace(/\.pdf$/i, "") || "document"}_edited.pdf`;
      await downloadBlob(blob, filename);
      trackToolRun("edit-pdf", 1, pages.length);
      const notes = [
        removedCharacters ? `${removedCharacters} old characters removed from the file` : "",
        exactFontCount ? `${exactFontCount} edit${exactFontCount === 1 ? "" : "s"} in the original font` : "",
        searchableWords ? `${searchableWords} scanned words made searchable` : "",
        usedSecureRedaction ? "redacted pages flattened securely" : "",
        imageTextCount ? `${imageTextCount} Indian-language block${imageTextCount === 1 ? "" : "s"} saved as sharp image${searchableScriptCount ? " + searchable text" : ""}` : "",
      ].filter(Boolean);
      setStatus(`Edited PDF downloaded${notes.length ? ` • ${notes.join(" • ")}` : ""}`);
      setLastExport({ blob, filename });
      await clearRestoreRecord().catch(() => undefined);
      setSavedAt(null);
    } catch (caught) {
      setError(`${caught instanceof Error ? caught.message : "The edited PDF could not be exported."} Your editor session has been kept.`);
      setStatus("Export stopped safely");
    } finally {
      setExporting(false);
    }
  }, [addLinkAnnotation, addNoteAnnotation, file?.name, makeSearchable, objects, pages, renderSecureRedactedPage, sourceHitById, textHits]);

  /** Redaction destroys content, so the first download with new redactions asks first. */
  const requestExport = useCallback(() => {
    const redactions = objects.filter((item) => item.type === "redact");
    const signature = redactions.map((item) => `${item.id}:${Math.round(item.x)}:${Math.round(item.y)}:${Math.round(item.width)}:${Math.round(item.height)}`).join("|");
    if (redactions.length && signature !== confirmedRedactionsRef.current) { setRedactConfirm(redactions.length); return; }
    void exportPdf();
  }, [exportPdf, objects]);

  const confirmRedactedExport = () => {
    confirmedRedactionsRef.current = objects.filter((item) => item.type === "redact").map((item) => `${item.id}:${Math.round(item.x)}:${Math.round(item.y)}:${Math.round(item.width)}:${Math.round(item.height)}`).join("|");
    setRedactConfirm(null);
    void exportPdf();
  };

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if ((event.ctrlKey || event.metaKey) && key === "y") { event.preventDefault(); redo(); return; }
      if ((event.ctrlKey || event.metaKey) && key === "f") { event.preventDefault(); setSearchOpen(true); return; }
      if ((event.ctrlKey || event.metaKey) && key === "s") { event.preventDefault(); if (!exporting) requestExport(); return; }
      if (typing) return;
      if (event.key === "?" || (event.shiftKey && key === "/")) { event.preventDefault(); setShortcutsOpen(true); return; }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const toolKeys: Record<string, Mode> = { v: "select", t: "text", p: "draw", h: "highlight", r: "rect", w: "whiteout", n: "note" };
        if (toolKeys[key]) { event.preventDefault(); setMode(toolKeys[key]); if (key !== "v") clearSelection(); return; }
      }
      if ((event.ctrlKey || event.metaKey) && key === "a") {
        event.preventDefault();
        const textIds = pageObjects.filter((item) => item.type === "text").map((item) => item.id);
        if (textIds.length) setSelectedIds(textIds); else void bulkMakeEditable("page");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "c") { event.preventDefault(); copySelected(); }
      else if ((event.ctrlKey || event.metaKey) && key === "v") { event.preventDefault(); pasteClipboard(); }
      else if ((event.ctrlKey || event.metaKey) && key === "d") { event.preventDefault(); duplicateSelected(); }
      else if (event.key === "Delete" || event.key === "Backspace") { if (selectedIds.length) { event.preventDefault(); deleteSelected(); } }
      else if (event.key === "Escape") { clearSelection(); setMode("select"); setContextMenu(null); setShortcutsOpen(false); }
      else if (selectedObject && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        const amount = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0;
        const dy = event.key === "ArrowDown" ? -amount : event.key === "ArrowUp" ? amount : 0;
        updateObject(selectedObject.id, {
          x: clamp(selectedObject.x + dx, 0, Math.max(0, pageSize.width - selectedObject.width)),
          y: clamp(selectedObject.y + dy, 0, Math.max(0, pageSize.height - selectedObject.height)),
        }, true);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [bulkMakeEditable, clearSelection, copySelected, deleteSelected, duplicateSelected, exporting, requestExport, pageObjects, pageSize.height, pageSize.width, pasteClipboard, redo, selectedIds.length, selectedObject, undo, updateObject]);

  const beginObjectDrag = (event: React.PointerEvent<HTMLDivElement>, item: EditorObject) => {
    if (inlineEditingId === item.id) return;
    // While drawing or placing a note, objects let the pointer through to the page.
    if (mode === "draw" || mode === "note") return;
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey || event.shiftKey) toggleSelection(item.id); else if (!selectedIds.includes(item.id)) selectOnly(item.id);
    const start = { clientX: event.clientX, clientY: event.clientY, x: item.x, y: item.y };
    let moved = false;
    let historyBeforeMove: Snapshot | null = null;
    const pointerId = event.pointerId;
    try { event.currentTarget.setPointerCapture(pointerId); } catch { /* pointer already released */ }
    const move = (moveEvent: PointerEvent) => {
      const screenDx = moveEvent.clientX - start.clientX;
      const screenDy = moveEvent.clientY - start.clientY;
      if (!moved && Math.hypot(screenDx, screenDy) < 4) return;
      if (!moved) { moved = true; historyBeforeMove = snapshot(); }
      const [localDx, localDy] = viewRotation === 90 ? [screenDy, -screenDx] : viewRotation === 180 ? [-screenDx, -screenDy] : viewRotation === 270 ? [-screenDy, screenDx] : [screenDx, screenDy];
      const dx = localDx / zoom;
      const dy = -localDy / zoom;
      let nextX = clamp(start.x + dx, 0, Math.max(0, pageSize.width - item.width));
      let nextY = clamp(start.y + dy, 0, Math.max(0, pageSize.height - item.height));
      // Snap edges and centres to the page, other objects and existing text lines (hold Alt to move freely).
      const guide: { x?: number; y?: number } = {};
      if (!moveEvent.altKey) {
        const threshold = 5 / zoom;
        const snap = (value: number, offsets: number[], targets: number[]) => {
          let best: { delta: number; line: number } | null = null;
          for (const offset of offsets) for (const target of targets) {
            const delta = target - (value + offset);
            if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, line: target };
          }
          return best;
        };
        const others = snapTargets.filter((target) => target.id !== item.id);
        const sx = snap(nextX, [0, item.width / 2, item.width], [pageSize.width / 2, ...others.flatMap((target) => [target.x, target.x + target.width / 2, target.x + target.width])]);
        const sy = snap(nextY, [0, item.height / 2, item.height], [pageSize.height / 2, ...others.flatMap((target) => [target.y, target.y + target.height / 2, target.y + target.height])]);
        if (sx) { nextX += sx.delta; guide.x = sx.line; }
        if (sy) { nextY += sy.delta; guide.y = sy.line; }
      }
      setGuides(guide.x !== undefined || guide.y !== undefined ? guide : null);
      setObjects((current) => current.map((value) => value.id === item.id ? { ...value, x: nextX, y: nextY } as EditorObject : value));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGuides(null);
      if (moved && historyBeforeMove) {
        setHistory((current) => [...current.slice(-59), historyBeforeMove as Snapshot]);
        setFuture([]);
        setStatus(item.type === "text" ? "Text moved — click without dragging to edit" : "Object moved");
      } else if (item.type === "text") {
        selectOnly(item.id);
        setInlineEditingId(item.id);
        setStatus(item.source === "ocr" ? "Image text editing — type directly; drag the word to move it" : "Text editing — type directly; drag to move it");
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const beginResize = (event: React.PointerEvent<HTMLButtonElement>, item: EditorObject) => {
    event.stopPropagation();
    const before = snapshot();
    const start = { clientX: event.clientX, clientY: event.clientY, width: item.width, height: item.height, y: item.y };
    const top = item.y + item.height;
    const keepRatio = (item.type === "image" || item.type === "signature") && item.lockAspect !== false;
    const ratio = item.height / Math.max(1, item.width);
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - start.clientX, dy = moveEvent.clientY - start.clientY;
      const [localDx, localDy] = viewRotation === 90 ? [dy, -dx] : viewRotation === 180 ? [-dx, -dy] : viewRotation === 270 ? [-dy, dx] : [dx, dy];
      let width = clamp(start.width + localDx / zoom, MIN_OBJECT_SIZE, Math.max(MIN_OBJECT_SIZE, pageSize.width - item.x));
      // The handle is at the bottom-right on screen: growing downwards keeps the top edge fixed.
      let height = clamp(start.height + localDy / zoom, MIN_OBJECT_SIZE, Math.max(MIN_OBJECT_SIZE, top));
      if (keepRatio) {
        height = clamp(width * ratio, MIN_OBJECT_SIZE, Math.max(MIN_OBJECT_SIZE, top));
        width = height / ratio;
      }
      setObjects((current) => current.map((value) => value.id === item.id ? { ...value, width, height, y: top - height } as EditorObject : value));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setHistory((current) => [...current.slice(-59), before]);
      setFuture([]);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  // Long text is squeezed to its box (as in the downloaded PDF) instead of wrapping.
  const screenFitFor = (item: TextObject) => {
    if (!textMeasureCanvasRef.current) textMeasureCanvasRef.current = document.createElement("canvas");
    const ctx = textMeasureCanvasRef.current.getContext("2d");
    if (!ctx || !item.text) return 1;
    ctx.font = cssFont(item);
    const widest = Math.max(1, ...item.text.split(/\r?\n/).map((line) => ctx.measureText(line).width + Math.max(0, line.length - 1) * item.letterSpacing));
    const scaled = widest * clamp(item.horizontalScale || 1, 0.35, 2.5);
    return scaled > item.width + 0.5 ? item.width / scaled : 1;
  };

  const renderObject = (item: EditorObject) => {
    const selected = selectedIds.includes(item.id);
    const internalCover = item.type === "whiteout" && Boolean(item.sourceHitId);
    const layerClass = item.type === "text" ? "z-[80]" : internalCover ? "z-20" : item.type === "image" || item.type === "signature" ? "z-[25]" : "z-30";
    const top = (pageSize.height - item.y - item.height) * zoom;
    const textHorizontalScale = item.type === "text" ? clamp((item.horizontalScale || 1) * screenFitFor(item), 0.3, 2.5) : 1;
    const textScaleStyle: React.CSSProperties | undefined = item.type === "text" ? {
      transform: `scaleX(${textHorizontalScale})`, transformOrigin: "left top", width: `${100 / textHorizontalScale}%`,
    } : undefined;
    const commonStyle: React.CSSProperties = {
      left: item.x * zoom,
      top,
      width: item.width * zoom,
      height: item.height * zoom,
      opacity: item.opacity,
      transform: `rotate(${-item.rotation}deg)`,
      transformOrigin: "center center",
    };
    return (
      <div key={item.id} data-editor-object={item.type} data-ajn-object-id={item.id}
        data-ajn-selected={String(selected)}
        data-ajn-source-hit-id={item.sourceHitId ?? undefined}
        data-ajn-auto-style={item.type === "text" ? String(Boolean(item.sourceHitId) && item.autoStyle !== false) : undefined}
        data-ajn-font-family={item.type === "text" ? item.fontFamily : undefined}
        data-ajn-font-size={item.type === "text" ? item.fontSize.toFixed(2) : undefined}
        data-ajn-text-color={item.type === "text" ? item.color : undefined}
        data-ajn-font-weight={item.type === "text" ? (item.bold ? "700" : "400") : undefined}
        data-ajn-font-style={item.type === "text" ? (item.italic ? "italic" : "normal") : undefined}
        data-ajn-horizontal-scale={item.type === "text" ? item.horizontalScale.toFixed(4) : undefined}
        data-ajn-style-confidence={item.type === "text" && item.styleConfidence !== undefined ? item.styleConfidence.toFixed(3) : undefined}
        onPointerDown={(event) => beginObjectDrag(event, item)} onContextMenu={(event) => { if (internalCover) return; event.preventDefault(); event.stopPropagation(); selectOnly(item.id); setContextMenu({ id: item.id, left: event.clientX, top: event.clientY }); }} onDoubleClick={(event) => { event.stopPropagation(); selectOnly(item.id); if (item.type === "text") setInlineEditingId(item.id); }}
        className={`absolute ${layerClass} ${internalCover ? "pointer-events-none" : `touch-none select-none ${item.type === "text" ? "cursor-text" : "cursor-move"}`} ${selected ? "ring-2 ring-blue-500 ring-offset-1" : ""}`} style={commonStyle}>
        {item.type === "text" && (inlineEditingId === item.id ? (
          <textarea autoFocus wrap="off" value={item.text} placeholder={item.source === "ocr" && !item.text ? "Type replacement…" : undefined} onFocus={() => rememberTextEditStart(item)} onInput={(event) => updateTextValue(item, event.currentTarget.value)} onBlur={() => finishTextEdit(item.id)} onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); finishTextEdit(item.id); } }}
            aria-label={item.source === "ocr" ? "Edit OCR image text" : "Edit PDF text"} className="h-full w-full resize-none overflow-hidden border-0 bg-white/95 p-0 outline-none ring-2 ring-violet-500/70" style={{ ...textScaleStyle, fontFamily: cssFontFamily(item), fontSize: item.fontSize * zoom, lineHeight: item.lineHeight, fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? "italic" : "normal", textDecoration: [item.underline ? "underline" : "", item.strike ? "line-through" : ""].filter(Boolean).join(" ") || "none", color: item.color, backgroundColor: "transparent", textAlign: item.align, letterSpacing: item.letterSpacing * zoom }} />
        ) : (
          <div className="pointer-events-none h-full w-full overflow-hidden whitespace-pre" style={{ ...textScaleStyle, fontFamily: cssFontFamily(item), fontSize: item.fontSize * zoom, lineHeight: item.lineHeight, fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? "italic" : "normal", textDecoration: [item.underline ? "underline" : "", item.strike ? "line-through" : ""].filter(Boolean).join(" ") || "none", color: item.color, background: item.background === "transparent" ? "transparent" : item.background, textAlign: item.align, letterSpacing: item.letterSpacing * zoom }}>{item.text}</div>
        ))}
        {(item.type === "image" || item.type === "signature") && <img src={item.dataUrl} alt="" draggable={false} className="pointer-events-none h-full w-full object-fill" style={{ transform: `scale(${item.flipX ? -1 : 1}, ${item.flipY ? -1 : 1})` }} />}
        {(item.type === "whiteout" || item.type === "highlight" || item.type === "rect" || item.type === "redact") && <div className="pointer-events-none h-full w-full" style={{ background: item.fill === "transparent" ? "transparent" : item.fill, border: item.stroke === "transparent" ? undefined : `${Math.max(1, item.strokeWidth * zoom)}px solid ${item.stroke}` }} />}
        {item.type === "ellipse" && <div className="pointer-events-none h-full w-full rounded-[50%]" style={{ background: item.fill === "transparent" ? "transparent" : item.fill, border: item.stroke === "transparent" ? undefined : `${Math.max(1, item.strokeWidth * zoom)}px solid ${item.stroke}` }} />}
        {item.type === "ink" && <svg className="pointer-events-none h-full w-full overflow-visible" viewBox={`0 0 ${item.width} ${item.height}`} preserveAspectRatio="none"><path d={inkPath(item.points, item.width, item.height)} fill="none" stroke={item.stroke} strokeWidth={item.strokeWidth} strokeLinecap="round" strokeLinejoin="round" /></svg>}
        {item.type === "note" && <div className="pointer-events-none grid h-full w-full place-items-center rounded-md border border-black/20 shadow-md" style={{ background: item.color }} title={item.text || "Comment"}><StickyNote className="h-3/4 w-3/4 text-slate-800/80" /></div>}
        {item.type === "link" && <div className="pointer-events-none grid h-full w-full place-items-center border-2 border-dashed border-cyan-500 bg-cyan-100/20 text-[10px] font-black text-cyan-700"><Link2 className="h-4 w-4" /></div>}
        {selected && !internalCover && item.type !== "note" && <button type="button" aria-label="Resize selected object" onPointerDown={(event) => beginResize(event, item)} className="absolute -bottom-2 -right-2 h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow" />}
      </div>
    );
  };

  const draftRect = useMemo(() => {
    if (!dragDraft) return null;
    const x = Math.min(dragDraft.startX, dragDraft.x);
    const y = Math.max(dragDraft.startY, dragDraft.y);
    const width = Math.abs(dragDraft.x - dragDraft.startX);
    const height = Math.abs(dragDraft.y - dragDraft.startY);
    return { left: x * zoom, top: (pageSize.height - y) * zoom, width: width * zoom, height: height * zoom } as React.CSSProperties;
  }, [dragDraft, pageSize.height, zoom]);

  const resetEditor = useCallback(async () => {
    const hadEdits = currentDocumentRef.current.objects.length > 0;
    const exported = Boolean(lastExportRef.current);
    uploadAttemptRef.current += 1;
    ocrSessionRef.current += 1;
    void loadingTaskRef.current?.destroy().catch(() => undefined);
    loadingTaskRef.current = null;
    if (ocrWorkerRef.current) void terminateOcrWorkerSafely(ocrWorkerRef.current);
    ocrWorkerRef.current = null;
    ocrRunRef.current = false;
    pdfRef.current = null;
    fileBytesRef.current = null;
    setLoading(false);
    setPdfEngineReady(false);
    setCanvasPreviewReady(false);
    setWorkspaceMode("upload");
    setFile(null);
    setSelectedPdfName("");
    setPendingPdf(null);
    pendingPdfRef.current = null;
    setUploadStage("idle");
    setPreviewRendering(false);
    setPreviewError("");
    setPreviewRenderNonce(0);
    openingPdfRef.current = false;
    if (pdfPickerInputRef.current) pdfPickerInputRef.current.value = "";
    setPages([]);
    setObjects([]);
    setTextHits({});
    setImageHits({});
    setThumbnails({});
    clearSelection();
    setHistory([]);
    setFuture([]);
    setStatus("");
    setError("");
    setOcrBusy(false);
    setHoveredTextHitId(null);
    setActivatingTextHitId(null);
    // Unsaved edits stay recoverable from the Edit PDF page ("Continue editing").
    if (!hadEdits || exported) await clearRestoreRecord().catch(() => undefined);
    onClose();
  }, [clearSelection, onClose]);


  /* ---------- Exact font check (original embedded font) ---------- */
  const sourcePdfRef = useRef<Promise<PDFDocument> | null>(null);
  const [exactInfo, setExactInfo] = useState<{ id: string; text: string; ok: boolean; reason: string } | null>(null);
  const exactTarget = objects.find((item): item is TextObject => item.type === "text" && item.id === selectedId);
  useEffect(() => {
    const item = exactTarget;
    const hit = item?.sourceHitId ? sourceHitById.get(item.sourceHitId) : undefined;
    if (!item || !hit || hit.ocr || !fileBytesRef.current) { setExactInfo(null); return; }
    const sameStyle = item.fontFamily === normalizeDetectedFontFamily(hit.fontFamily) && item.bold === hit.bold && item.italic === hit.italic;
    if (!sameStyle) { setExactInfo({ id: item.id, text: item.text, ok: false, reason: "Font or style changed" }); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!sourcePdfRef.current) sourcePdfRef.current = PDFDocument.load(fileBytesRef.current!.slice(0), { ignoreEncryption: true, updateMetadata: false });
          const source = await sourcePdfRef.current;
          const font = reusableFontByName(source.getPage(hit.sourceIndex), hit.fontFamily);
          const ok = Boolean(font && item.text.replace(/\r/g, "").split("\n").every((line) => font.encode(line)));
          if (!cancelled) setExactInfo({ id: item.id, text: item.text, ok, reason: !font ? "Original font is not embedded" : ok ? "" : "Some letters are not in the original font" });
        } catch {
          if (!cancelled) setExactInfo(null);
        }
      })();
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [exactTarget, sourceHitById]);

  /* ---------- Smart assist, image tools, gestures ---------- */
  const [cropOpen, setCropOpen] = useState(false);
  const [documentIssues, setDocumentIssues] = useState<DocumentIssue[] | null>(null);
  const [floatPos, setFloatPos] = useState<{ left: number; top: number } | null>(null);

  const fitToWidth = useCallback(() => {
    const available = (viewportRef.current?.clientWidth ?? window.innerWidth) - (window.innerWidth < 640 ? 24 : 48);
    const width = viewRotation % 180 ? pageSize.height : pageSize.width;
    setZoom(clamp(available / Math.max(1, width), 0.3, 2.6));
  }, [pageSize.height, pageSize.width, viewRotation]);

  const assistLines = useMemo(() => currentTextHits.filter((hit) => !hit.ocr || hit.text).map((hit) => ({ x: hit.x, y: hit.y, width: hit.width, height: hit.height, fontSize: hit.fontSize, fontFamily: hit.fontFamily, bold: hit.bold })), [currentTextHits]);
  const selectionSuggestions = useMemo(() => {
    const texts = objects.filter((item): item is TextObject => item.type === "text" && selectedIds.includes(item.id));
    if (!texts.length) return [];
    // keep the primary (last clicked) object first
    texts.sort((a, b) => (a.id === selectedId ? -1 : b.id === selectedId ? 1 : 0));
    return suggestionsFor(texts, { lines: assistLines, pageWidth: pageSize.width, pageHeight: pageSize.height, fitScale: (item) => screenFitFor(item as TextObject) });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistLines, objects, pageSize.height, pageSize.width, selectedId, selectedIds]);

  const applySuggestion = useCallback(async (suggestion: Suggestion) => {
    if (suggestion.action === "rematch") { await rematchSelectedTextStyle(); return; }
    commitMutation(() => setObjects((current) => current.map((item) => {
      const change = suggestion.patches.find((entry) => entry.id === item.id);
      return change ? ({ ...item, ...change.patch } as EditorObject) : item;
    })));
    setStatus(`${suggestion.label} applied`);
  }, [commitMutation, rematchSelectedTextStyle]);

  const runDocumentCheck = () => checkDocument(
    pages.map((page) => ({ instanceId: page.instanceId, width: pageSize.width, height: pageSize.height, texts: objects.filter((item): item is TextObject => item.type === "text" && item.pageInstanceId === page.instanceId) })),
    (item) => screenFitFor(item as TextObject),
  );

  const moveLayer = (direction: 1 | -1) => {
    if (!selectedObject) return;
    commitMutation(() => setObjects((current) => {
      const index = current.findIndex((item) => item.id === selectedObject.id);
      let target = index + direction;
      while (target >= 0 && target < current.length && current[target].pageInstanceId !== selectedObject.pageInstanceId) target += direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    }));
  };

  const applyCrop = async (crop: { x: number; y: number; width: number; height: number }) => {
    const image = selectedObject;
    setCropOpen(false);
    if (!image || (image.type !== "image" && image.type !== "signature")) return;
    try {
      const element = new Image();
      await new Promise<void>((resolve, reject) => { element.onload = () => resolve(); element.onerror = () => reject(new Error("Image could not be read.")); element.src = image.dataUrl; });
      const sx = Math.round(crop.x * element.naturalWidth);
      const sy = Math.round(crop.y * element.naturalHeight);
      const sw = Math.max(1, Math.round(crop.width * element.naturalWidth));
      const sh = Math.max(1, Math.round(crop.height * element.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = sw; canvas.height = sh;
      canvas.getContext("2d")?.drawImage(element, sx, sy, sw, sh, 0, 0, sw, sh);
      // Keep the kept area exactly where it was on the page.
      updateObject(image.id, {
        dataUrl: canvas.toDataURL("image/png"),
        x: image.x + image.width * crop.x,
        y: image.y + image.height * (1 - crop.y - crop.height),
        width: image.width * crop.width,
        height: image.height * crop.height,
      } as Partial<EditorObject>);
      setStatus("Image cropped");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Image could not be cropped.");
    }
  };

  // Desktop floating toolbar: sits just above the selected object, or below it near the top.
  useEffect(() => {
    const section = viewportRef.current;
    if (!section || !selectedObject || (selectedObject.type !== "text" && selectedObject.type !== "image" && selectedObject.type !== "signature")) { setFloatPos(null); return; }
    const place = () => {
      const element = section.querySelector<HTMLElement>(`[data-ajn-object-id="${selectedObject.id}"]`);
      if (!element) { setFloatPos(null); return; }
      const box = element.getBoundingClientRect();
      const host = section.getBoundingClientRect();
      const barHeight = 52;
      const above = box.top - host.top + section.scrollTop - barHeight - 8;
      const top = above < section.scrollTop + 4 ? box.bottom - host.top + section.scrollTop + 8 : above;
      const left = clamp(box.left - host.left + section.scrollLeft, section.scrollLeft + 8, section.scrollLeft + Math.max(8, section.clientWidth - 420));
      setFloatPos({ left, top });
    };
    place();
    section.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => { section.removeEventListener("scroll", place); window.removeEventListener("resize", place); };
  }, [selectedObject, zoom, activePageId]);

  // Touch: pinch to zoom, two-finger horizontal swipe to change page.
  const gestureRef = useRef<{ distance: number; zoom: number; x: number; paged: boolean } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const goToPageRef = useRef<(offset: number) => void>(() => undefined);
  useEffect(() => {
    const section = viewportRef.current;
    if (!section) return;
    const measure = (event: TouchEvent) => {
      const [a, b] = [event.touches[0], event.touches[1]];
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 };
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const m = measure(event);
      gestureRef.current = { distance: m.distance, zoom: zoomRef.current, x: m.x, paged: false };
    };
    const move = (event: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || event.touches.length !== 2) return;
      event.preventDefault();
      const m = measure(event);
      const ratio = m.distance / Math.max(1, gesture.distance);
      if (Math.abs(ratio - 1) > 0.08) setZoom(clamp(gesture.zoom * ratio, 0.3, 2.6));
      else if (!gesture.paged && Math.abs(m.x - gesture.x) > 90) {
        gesture.paged = true;
        goToPageRef.current(m.x < gesture.x ? 1 : -1);
      }
    };
    const end = () => { gestureRef.current = null; };
    section.addEventListener("touchstart", start, { passive: true });
    section.addEventListener("touchmove", move, { passive: false });
    section.addEventListener("touchend", end);
    section.addEventListener("touchcancel", end);
    return () => {
      section.removeEventListener("touchstart", start);
      section.removeEventListener("touchmove", move);
      section.removeEventListener("touchend", end);
      section.removeEventListener("touchcancel", end);
    };
  }, []);

  // Fonts chosen in the editor are loaded for on-screen display.
  useEffect(() => {
    for (const item of objects) if (item.type === "text" && findFont(item.fontFamily)?.kind !== "system") void ensureFontLoaded(item.fontFamily, item.bold, item.italic);
  }, [objects]);

  const committedEditorFile = file ?? pendingPdf ?? pendingPdfRef.current;
  const committedEditorFileName = committedEditorFile?.name || selectedPdfName || "Selected PDF";
  const activePageIndex = activePage ? pages.findIndex((page) => page.instanceId === activePage.instanceId) : -1;
  const goToPage = (offset: number) => {
    const target = pages[activePageIndex + offset];
    if (target) { setActivePageId(target.instanceId); clearSelection(); }
  };
  goToPageRef.current = goToPage;
  const selectedText = selectedObject?.type === "text" ? selectedObject : null;
  const selectedImage = selectedObject?.type === "image" || selectedObject?.type === "signature" ? selectedObject : null;
  // Phones: the bottom sheet opens only on request ("More"/"Options"); desktop always shows the panel.
  const panelVisible = panelOpen;
  const frameWidth = Math.max(280, (viewRotation % 180 ? pageSize.height : pageSize.width) * zoom);
  const busy = exporting || loading || ocrBusy;
  const selectedSourceHit = selectedText?.sourceHitId ? sourceHitById.get(selectedText.sourceHitId) : undefined;
  const exactReady = Boolean(selectedText && exactInfo?.id === selectedText.id && exactInfo.text === selectedText.text && exactInfo.ok);
  const matchState = !selectedText ? "fallback" : exactReady ? "exact" : (() => { const state = fontMatchState(selectedSourceHit && !selectedSourceHit.ocr ? selectedSourceHit.fontFamily : undefined, selectedText.fontFamily); return state === "exact" && selectedSourceHit && !selectedSourceHit.ocr ? "visual" : state; })();
  const setText = (patch: Partial<TextObject>, record = true) => { if (selectedText) updateObject(selectedText.id, { ...patch, autoStyle: false } as Partial<EditorObject>, record); };
  const toolsRow = (
    <>
      <ToolbarButton title="Select and edit text" active={mode === "select"} onClick={() => setMode("select")}><MousePointer2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Add text" active={mode === "text"} onClick={() => setMode("text")}><Type className="h-4 w-4" /><span className="hidden md:inline">Text</span></ToolbarButton>
      <ToolbarButton title={ocrBusy ? "Stop OCR" : "Scan page (OCR) to edit scanned text"} disabled={activeSourceIndex === undefined} onClick={() => { if (ocrBusy) cancelOcr(); else void scanCurrentPage(); }}>{ocrBusy ? <X className="h-4 w-4" /> : <ScanText className="h-4 w-4" />}<span className="hidden md:inline">{ocrBusy ? "Stop" : "Scan"}</span></ToolbarButton>
      <ToolbarButton title="Recognize text in an area (drag a box)" active={mode === "ocrRegion"} disabled={ocrBusy || activeSourceIndex === undefined} onClick={() => setMode(mode === "ocrRegion" ? "select" : "ocrRegion")}><ScanLine className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Make all text on this page editable" disabled={loading || ocrBusy} onClick={() => void bulkMakeEditable("page")}><Layers3 className="h-4 w-4" /><span className="hidden xl:inline">Page text</span></ToolbarButton>
      <ToolbarButton title="Find and replace (Ctrl+F)" active={searchOpen} onClick={() => setSearchOpen((current) => !current)}><Search className="h-4 w-4" /></ToolbarButton>
      <span className="mx-1 h-6 w-px shrink-0 bg-slate-200" />
      <ToolbarButton title={selectedObject?.type === "image" ? "Replace selected image" : "Insert image"} onClick={() => imageInputRef.current?.click()}><ImagePlus className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Draw signature" onClick={() => setSignatureOpen(true)}><PenTool className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="White-out (removes the text underneath)" active={mode === "whiteout"} onClick={() => setMode("whiteout")}><Eraser className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Secure redact area" active={mode === "redact"} onClick={() => setMode("redact")}><ShieldCheck className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Highlight" active={mode === "highlight"} onClick={() => setMode("highlight")}><Highlighter className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Rectangle" active={mode === "rect"} onClick={() => setMode("rect")}><Square className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Ellipse" active={mode === "ellipse"} onClick={() => setMode("ellipse")}><Circle className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Add link area" active={mode === "link"} onClick={() => setMode("link")}><Link2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Freehand pen (draw)" active={mode === "draw"} onClick={() => { const next = mode === "draw" ? "select" : "draw"; setMode(next); clearSelection(); if (next === "draw" && window.innerWidth >= 1024) setPanelOpen(true); }}><PenLine className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Add comment (sticky note)" active={mode === "note"} onClick={() => setMode("note")}><StickyNote className="h-4 w-4" /></ToolbarButton>
      <span className="mx-1 h-6 w-px shrink-0 bg-slate-200" />
      <ToolbarButton title="Copy selected" disabled={!selectedObject} onClick={copySelected}><Copy className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Delete selected" disabled={!selectedIds.length} onClick={deleteSelected}><Trash2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Zoom out" onClick={() => setZoom((current) => Math.max(0.3, current - 0.1))}><ZoomOut className="h-4 w-4" /></ToolbarButton>
      <button type="button" title="Fit page width" onClick={fitToWidth} className="min-w-11 shrink-0 rounded-lg px-1 text-center text-[11px] font-black text-slate-600 hover:bg-slate-100">{Math.round(zoom * 100)}%</button>
      <ToolbarButton title="Zoom in" onClick={() => setZoom((current) => Math.min(2.6, current + 0.1))}><ZoomIn className="h-4 w-4" /></ToolbarButton>
      <span className="flex-1" />
      <ToolbarButton title="Keyboard shortcuts (?)" onClick={() => setShortcutsOpen(true)}><span className="text-sm font-black leading-none">?</span></ToolbarButton>
      <ToolbarButton title="Options: OCR, smart assist, page tools" active={panelVisible} onClick={() => setPanelOpen((open) => !open)}><SlidersHorizontal className="h-4 w-4" /><span className="lg:hidden">Options</span></ToolbarButton>
    </>
  );
  const textFormatBar = selectedText ? (
    <div className="flex items-center gap-1" data-ajn-format-bar="true">
      <div className="w-[132px] shrink-0"><FontSelect compact value={selectedText.fontFamily} detected={selectedSourceHit && !selectedSourceHit.ocr ? normalizeDetectedFontFamily(selectedSourceHit.fontFamily) : undefined} onChange={(fontFamily) => setText({ fontFamily, loadedFontName: "" })} /></div>
      <div className="w-[72px] shrink-0"><SizeSelect value={selectedText.fontSize} onChange={(fontSize) => setText({ fontSize, matchedFontSize: fontSize })} /></div>
      <div className="w-[46px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Text color" value={selectedText.color} onChange={(color) => setText({ color })} /></div>
      <ToolbarButton title="Bold" active={selectedText.bold} onClick={() => setText({ bold: !selectedText.bold })}><Bold className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Italic" active={selectedText.italic} onClick={() => setText({ italic: !selectedText.italic })}><Italic className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Underline" active={selectedText.underline} onClick={() => setText({ underline: !selectedText.underline })}><Underline className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="More text options" onClick={() => setPanelOpen(true)}><MoreHorizontal className="h-4 w-4" /></ToolbarButton>
    </div>
  ) : null;
  const imageBar = selectedImage ? (
    <div className="flex items-center gap-1" data-ajn-image-bar="true">
      <ToolbarButton title="Replace image" onClick={() => imageInputRef.current?.click()}><ImagePlus className="h-4 w-4" /><span>Replace</span></ToolbarButton>
      <ToolbarButton title="Crop image" onClick={() => setCropOpen(true)}><Crop className="h-4 w-4" /><span>Crop</span></ToolbarButton>
      <ToolbarButton title="Rotate 90°" onClick={() => updateObject(selectedImage.id, { rotation: (((selectedImage.rotation - 90) % 360) + 360) % 360 } as Partial<EditorObject>)}><RotateCw className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Flip horizontally" active={Boolean(selectedImage.flipX)} onClick={() => updateObject(selectedImage.id, { flipX: !selectedImage.flipX } as Partial<EditorObject>)}><FlipHorizontal2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="Delete image" onClick={deleteSelected}><Trash2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton title="More image options" onClick={() => setPanelOpen(true)}><MoreHorizontal className="h-4 w-4" /></ToolbarButton>
    </div>
  ) : null;
  const label = (text: string) => <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{text}</span>;
  const assistList = (items: Suggestion[]) => items.length ? (
    <div className="space-y-1.5" data-ajn-smart-assist="true">
      {items.map((item) => (
        <div key={item.id} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
          <Sparkles className={`h-4 w-4 shrink-0 ${item.tone === "fix" ? "text-amber-500" : "text-blue-500"}`} />
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-slate-800">{item.label}</p>{item.detail && <p className="truncate text-[11px] text-slate-500">{item.detail}</p>}</div>
          <button type="button" onClick={() => void applySuggestion(item)} className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-700">Apply</button>
        </div>
      ))}
    </div>
  ) : <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">Looks consistent</p>;

  return (
    <div data-ajn-editor-shell="true" data-ajn-preview-ready={canvasPreviewReady} data-ajn-page-rotation={viewRotation} data-ajn-workspace-mode={workspaceMode} data-ajn-editor-stage={uploadStage} className="fixed inset-0 z-[70] flex flex-col bg-[radial-gradient(circle_at_top,#eef2ff_0,#e5e7eb_55%)] text-slate-950" role="dialog" aria-modal="true" aria-label={`Editing ${committedEditorFileName}`}>
      {contextMenu && (() => {
        const target = objects.find((item) => item.id === contextMenu.id);
        if (!target) return null;
        const run = (action: () => void) => () => { setContextMenu(null); action(); };
        const entry = "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100";
        return <div className="fixed inset-0 z-[400]" onPointerDown={() => setContextMenu(null)} onContextMenu={(event) => { event.preventDefault(); setContextMenu(null); }}>
          <div role="menu" aria-label="Object actions" data-ajn-context-menu="true" onPointerDown={(event) => event.stopPropagation()} className="absolute w-48 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-2xl backdrop-blur" style={{ left: Math.min(contextMenu.left, window.innerWidth - 200), top: Math.min(contextMenu.top, window.innerHeight - 230) }}>
            {target.type === "text" && <button type="button" role="menuitem" className={entry} onClick={run(() => { selectOnly(target.id); setInlineEditingId(target.id); })}><Type className="h-4 w-4" />Edit text</button>}
            <button type="button" role="menuitem" className={entry} onClick={run(duplicateSelected)}><Plus className="h-4 w-4" />Duplicate</button>
            <button type="button" role="menuitem" className={entry} onClick={run(copySelected)}><Copy className="h-4 w-4" />Copy</button>
            <button type="button" role="menuitem" className={entry} onClick={run(() => moveLayer(1))}><ArrowUpToLine className="h-4 w-4" />Bring forward</button>
            <button type="button" role="menuitem" className={entry} onClick={run(() => moveLayer(-1))}><ArrowDownToLine className="h-4 w-4" />Send backward</button>
            <button type="button" role="menuitem" className={`${entry} text-red-700 hover:bg-red-50`} onClick={run(deleteSelected)}><Trash2 className="h-4 w-4" />Delete</button>
          </div>
        </div>;
      })()}
      {redactConfirm !== null && <div className="fixed inset-0 z-[400] grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Confirm redaction">
        <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
          <div className="flex items-center gap-2 text-red-700"><ShieldCheck className="h-5 w-5" /><h2 className="text-sm font-black">Redaction is permanent</h2></div>
          <p className="mt-2 text-xs leading-5 text-slate-600">{redactConfirm} area{redactConfirm === 1 ? "" : "s"} will be blacked out. Pages with redactions are saved as images, so the hidden text cannot be copied, searched or recovered. Your original file is not changed.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setRedactConfirm(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">Cancel</button>
            <button type="button" autoFocus onClick={confirmRedactedExport} className="rounded-xl bg-red-600 px-4 py-2 text-xs font-black text-white hover:bg-red-700">Redact &amp; download</button>
          </div>
        </div>
      </div>}
      {shortcutsOpen && <div className="fixed inset-0 z-[400] grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onPointerDown={() => setShortcutsOpen(false)}>
        <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onPointerDown={(event) => event.stopPropagation()}>
          <div className="flex items-center justify-between"><h2 className="text-sm font-black text-slate-900">Keyboard shortcuts</h2><button type="button" aria-label="Close" onClick={() => setShortcutsOpen(false)} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
            {[["Ctrl Z / Ctrl Y", "Undo / redo"], ["Ctrl S", "Download PDF"], ["Ctrl F", "Find and replace"], ["Ctrl C / Ctrl V / Ctrl D", "Copy / paste / duplicate"], ["Ctrl A", "Select all text on the page"], ["Delete", "Delete selection"], ["Arrows (Shift = 10pt)", "Nudge selection"], ["Alt while dragging", "Move without snapping"], ["V T P H R W N", "Select, text, pen, highlight, rectangle, white-out, comment"], ["Esc", "Finish editing / back to select"], ["?", "Show this list"]].map(([keys, what]) => <React.Fragment key={keys}><dt><kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">{keys}</kbd></dt><dd className="text-slate-600">{what}</dd></React.Fragment>)}
          </dl>
        </div>
      </div>}
      {signatureOpen && <SignaturePad onClose={() => setSignatureOpen(false)} onInsert={addSignature} />}
      {cropOpen && selectedImage && <CropDialog src={selectedImage.dataUrl} onCancel={() => setCropOpen(false)} onApply={(crop) => void applyCrop(crop)} />}
      <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(event) => { const picked = event.target.files?.[0]; if (picked) { if (selectedObject?.type === "image") void replaceSelectedImageFile(picked); else void addImage(picked); } event.currentTarget.value = ""; }} />

      <header className="z-[100] shrink-0 border-b border-white/60 bg-white/80 shadow-[0_1px_0_rgba(15,23,42,.04)] backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2 px-2 sm:px-4">
          <button type="button" onClick={() => void resetEditor()} aria-label="Close editor" title="Close editor" className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100"><X className="h-5 w-5" /></button>
          <div className="hidden h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-[11px] font-black text-white shadow sm:grid">AJN</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{committedEditorFileName}</p>
            <p className="truncate text-[11px] font-medium text-slate-400">{busy ? <span className="inline-flex items-center gap-1 text-blue-600"><Loader2 className="h-3 w-3 animate-spin" /> Working…</span> : savedAt ? "Saved on this device" : pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : uploadStage}</p>
          </div>
          {!pdfEngineReady && <button type="button" data-ajn-retry-editor-engine="true" onClick={retryEditorEngine} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 text-[10px] font-black text-amber-800 hover:bg-amber-100 disabled:opacity-50">{loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5" />} Retry</button>}
          <ToolbarButton title="Undo (Ctrl+Z)" disabled={!history.length} onClick={undo}><Undo2 className="h-4 w-4" /></ToolbarButton>
          <ToolbarButton title="Redo (Ctrl+Y)" disabled={!future.length} onClick={redo}><Redo2 className="h-4 w-4" /></ToolbarButton>
          <button type="button" aria-label="Download PDF" data-ajn-download-pdf="true" disabled={exporting || loading || !canvasPreviewReady || !pdfEngineReady} onClick={requestExport} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 px-3 text-xs font-bold text-white shadow-[0_8px_20px_rgba(37,99,235,.28)] transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 sm:px-4">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}<span className="hidden sm:inline">Download PDF</span><span className="sm:hidden">Save</span></button>
        </div>
        <div className="hidden items-center gap-1 overflow-x-auto border-t border-slate-100/80 px-4 py-1.5 [scrollbar-width:none] lg:flex" role="toolbar" aria-label="Editing tools">{toolsRow}</div>
        {searchOpen && <div className="border-t border-slate-100 bg-slate-50/80 px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-2"><input autoFocus value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Find text…" aria-label="Find text" className="h-9 min-w-[140px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-blue-400" /><input value={replaceValue} onChange={(event) => setReplaceValue(event.target.value)} placeholder="Replace with…" aria-label="Replace with" className="h-9 min-w-[140px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-blue-400" /><span className="text-xs font-bold text-slate-500">{searchResults.length} found</span><button type="button" disabled={!searchQuery.trim() || loading} onClick={() => void replaceAllMatches()} className="h-9 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white disabled:opacity-40">Replace all</button></div>
          <div className="mt-2 flex max-w-full gap-1 overflow-x-auto">{searchResults.slice(0, 20).map(({ pageId, hit }, index) => <button key={`${pageId}-${hit.id}`} type="button" onClick={() => { setActivePageId(pageId); window.setTimeout(() => void replaceTextHit(hit, pageId), 0); }} className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:border-blue-300 hover:text-blue-700">{index + 1}. {hit.text.slice(0, 26)}</button>)}</div>
        </div>}
        {lastExport && !exporting && <div className="flex flex-wrap items-center gap-2 border-t border-emerald-100 bg-emerald-50/90 px-3 py-2 text-xs font-semibold text-emerald-900 sm:px-4" data-ajn-export-done="true"><Save className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">Saved {lastExport.filename}</span><button type="button" onClick={() => void downloadBlob(lastExport.blob, lastExport.filename)} className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-bold">Download again</button><button type="button" onClick={() => setLastExport(null)} aria-label="Dismiss" className="rounded-lg p-1 hover:bg-emerald-100"><X className="h-4 w-4" /></button></div>}
      </header>

      <div className="relative grid min-h-0 flex-1 lg:grid-cols-[150px_minmax(0,1fr)_316px]">
        <aside className="hidden min-h-0 overflow-y-auto border-r border-white/60 bg-white/70 p-3 backdrop-blur lg:block" aria-label="Pages">
          <div className="space-y-2">{pages.map((page, index) => <button key={page.instanceId} type="button" onClick={() => { setActivePageId(page.instanceId); clearSelection(); }} className={`w-full rounded-2xl border p-1.5 text-left transition ${activePage?.instanceId === page.instanceId ? "border-blue-500 bg-blue-50 shadow-sm" : "border-transparent hover:border-slate-200 hover:bg-white"}`}><div className="aspect-[.72] overflow-hidden rounded-lg bg-white shadow-sm">{thumbnails[page.sourceIndex] ? <img src={thumbnails[page.sourceIndex]} alt="" loading="lazy" className="h-full w-full object-contain" /> : <div className="h-full w-full animate-pulse bg-slate-100" />}</div><div className="mt-1 flex items-center justify-between px-0.5"><span className="text-[10px] font-bold text-slate-500">{index + 1}</span>{!(textHits[page.sourceIndex] ?? []).length ? <span className="rounded bg-amber-100 px-1 text-[8px] font-black text-amber-700">SCAN</span> : (textHits[page.sourceIndex] ?? []).some((hit) => hit.ocr) ? <span className="rounded bg-violet-100 px-1 text-[8px] font-black text-violet-700">OCR</span> : null}</div></button>)}</div>
        </aside>

        <section ref={viewportRef} className="relative min-h-0 min-w-0 touch-pan-x touch-pan-y overflow-auto p-3 pb-28 sm:p-6 lg:pb-6" aria-label="Page">
          <div className="mx-auto w-max">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-1 rounded-2xl border border-white/70 bg-white/80 px-2 py-1.5 shadow-sm backdrop-blur" style={{ width: frameWidth }}>
              <div className="flex items-center gap-1">
                <ToolbarButton title="Previous page" disabled={activePageIndex <= 0} onClick={() => goToPage(-1)}><ChevronUp className="h-4 w-4 -rotate-90" /></ToolbarButton>
                <span className="min-w-[56px] text-center text-[11px] font-bold text-slate-600">{activePageIndex >= 0 ? `${activePageIndex + 1} / ${pages.length}` : ""}</span>
                <ToolbarButton title="Next page" disabled={activePageIndex < 0 || activePageIndex >= pages.length - 1} onClick={() => goToPage(1)}><ChevronDown className="h-4 w-4 -rotate-90" /></ToolbarButton>
              </div>
              <div className="flex items-center gap-1"><ToolbarButton title="Move page earlier" disabled={activePageIndex <= 0} onClick={() => movePage(-1)}><ChevronUp className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Move page later" disabled={activePageIndex >= pages.length - 1} onClick={() => movePage(1)}><ChevronDown className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Duplicate page" onClick={duplicatePage}><Plus className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Insert blank page" onClick={insertBlankPage}><FilePlus2 className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Insert pages from another PDF" onClick={() => insertPdfInputRef.current?.click()}><FileUp className="h-4 w-4" /></ToolbarButton><input ref={insertPdfInputRef} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Insert pages from PDF" onChange={(event) => { insertPagesFromPdf(event.target.files?.[0]); event.target.value = ""; }} /><ToolbarButton title="Rotate page left" onClick={() => rotatePage(-90)}><RotateCcw className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Rotate page right" onClick={() => rotatePage(90)}><RotateCw className="h-4 w-4" /></ToolbarButton><ToolbarButton title="Delete page" disabled={pages.length <= 1} onClick={deletePage}><Trash2 className="h-4 w-4" /></ToolbarButton></div>
              <label className="hidden items-center gap-1 text-[10px] font-bold text-slate-500 sm:flex"><input type="checkbox" checked={showImageHits} onChange={(event) => setShowImageHits(event.target.checked)} /> Edit images</label>
            </div>

            {activeSourceIndex !== undefined && sidewaysSources[activeSourceIndex] && !(textHits[activeSourceIndex] ?? []).length && !objects.some((item) => item.pageInstanceId === activePage?.instanceId) && <div data-ajn-sideways="true" className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/95 px-3 py-2 text-xs font-semibold text-amber-900 shadow-sm" style={{ width: frameWidth }}>
              <RotateCw className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">{viewRotation % 180 ? "This scan is stored sideways. Straighten it so its text can be recognized and edited." : "This page looks sideways. Turn it upright to read and edit its text."}</span>
              {viewRotation % 180 ? <button type="button" onClick={() => straightenPage(viewRotation)} className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white hover:bg-amber-700">Straighten</button> : <>
                <button type="button" onClick={() => straightenPage(viewRotation + 270)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-black hover:bg-amber-100"><RotateCcw className="h-3.5 w-3.5" />Turn left</button>
                <button type="button" onClick={() => straightenPage(viewRotation + 90)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-black hover:bg-amber-100"><RotateCw className="h-3.5 w-3.5" />Turn right</button>
              </>}
              <button type="button" aria-label="Dismiss" onClick={() => setSidewaysSources((current) => ({ ...current, [activeSourceIndex]: false }))} className="rounded-lg p-1 hover:bg-amber-100"><X className="h-4 w-4" /></button>
            </div>}

            <div data-ajn-page-frame style={{ position: "relative", width: (viewRotation % 180 ? pageSize.height : pageSize.width) * zoom, height: (viewRotation % 180 ? pageSize.width : pageSize.height) * zoom }}>
            <div ref={pageSurfaceRef} onPointerDown={beginSurfaceAction} onPointerMove={moveSurfaceAction} onPointerLeave={() => { if (!dragDraft) setHoveredTextHitId(null); }} onPointerUp={endSurfaceAction} onPointerCancel={() => { setDragDraft(null); if (inkDraft) finishInk(); }} className={`relative overflow-hidden bg-white ${mode === "draw" ? "touch-none" : ""} shadow-[0_25px_70px_rgba(15,23,42,.22)] ${mode === "text" ? "cursor-text" : mode === "select" ? "cursor-default" : "cursor-crosshair"}`} style={{ width: pageSize.width * zoom, height: pageSize.height * zoom, transformOrigin: "0 0", transform: viewRotation === 90 ? `translateX(${pageSize.height * zoom}px) rotate(90deg)` : viewRotation === 180 ? `translate(${pageSize.width * zoom}px, ${pageSize.height * zoom}px) rotate(180deg)` : viewRotation === 270 ? `translateY(${pageSize.width * zoom}px) rotate(270deg)` : undefined }}>
              <canvas ref={canvasRef} data-ajn-pdf-preview-canvas="true" className={`absolute inset-0 z-[2] h-full w-full transition-opacity ${canvasPreviewReady ? "opacity-100" : "pointer-events-none opacity-0"}`} />
              {previewRendering && <div data-ajn-preview-loading="true" className="pointer-events-none absolute left-1/2 top-3 z-[95] -translate-x-1/2"><div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-white/95 px-4 py-2 text-center shadow-lg backdrop-blur"><Loader2 className="h-4 w-4 animate-spin text-blue-600" /><p className="text-[10px] font-black text-slate-700">Rendering page…</p></div></div>}
              {previewError && !previewRendering && <div data-ajn-preview-error="true" className="absolute left-1/2 top-14 z-[96] w-[min(92%,460px)] -translate-x-1/2"><div className="rounded-2xl border border-red-200 bg-red-50/95 p-4 text-center shadow-lg backdrop-blur"><p className="text-xs font-black text-red-800">This page could not be displayed</p><p className="mt-1 text-[10px] font-semibold leading-4 text-red-700">{previewError}</p><button type="button" onClick={(event) => { event.stopPropagation(); setError(""); setPreviewError(""); setPreviewRenderNonce((value) => value + 1); }} className="pointer-events-auto mt-3 rounded-xl bg-red-700 px-4 py-2 text-[10px] font-black text-white hover:bg-red-800">Retry editable preview</button></div></div>}
              {mode === "select" && showTableGuides && currentTableCells.map((cell) => <div key={`table-cell-${cell.row}-${cell.column}`} data-ajn-table-cell="true" data-table-row={cell.row + 1} data-table-column={cell.column + 1} className="pointer-events-none absolute z-[60] rounded-[2px] border border-dashed border-cyan-400/70 bg-cyan-100/5" style={{ left: cell.x * zoom, top: (pageSize.height - cell.y - cell.height) * zoom, width: cell.width * zoom, height: cell.height * zoom }}><span className="absolute left-0 top-0 rounded-br bg-cyan-600/85 px-1 py-0.5 text-[7px] font-black text-white">R{cell.row + 1} C{cell.column + 1}</span></div>)}
              {mode === "select" && interactiveTextHits.map((hit) => {
                const hovered = hoveredTextHitId === hit.id;
                const activating = activatingTextHitId === hit.id;
                return <button key={hit.id} type="button" data-source-text-hit={hit.ocr ? "ocr" : "pdf"} data-table-cell={hit.tableRow !== undefined ? "true" : undefined} data-table-row={hit.tableRow !== undefined ? hit.tableRow + 1 : undefined} data-table-column={hit.tableColumn !== undefined ? hit.tableColumn + 1 : undefined} title={hit.visualFallback ? "Image text region — click to replace" : `${hit.tableRow !== undefined ? `Table R${hit.tableRow + 1} C${(hit.tableColumn ?? 0) + 1}` : hit.ocr ? "Image/OCR" : "PDF"} text — click to edit: ${hit.text}`} aria-label={hit.visualFallback ? "Replace detected image text region" : `Edit ${hit.tableRow !== undefined ? `table row ${hit.tableRow + 1} column ${(hit.tableColumn ?? 0) + 1}` : hit.ocr ? "image OCR" : "PDF"} text ${hit.text}`} onPointerEnter={() => setHoveredTextHitId(hit.id)} onPointerLeave={() => setHoveredTextHitId((current) => current === hit.id ? null : current)} onPointerDown={(event) => { event.stopPropagation(); }} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void activateTextHit(hit); }} className={`absolute z-[75] cursor-text rounded-[2px] border transition-all duration-75 ${hovered || activating ? "border-violet-600 bg-violet-300/20 shadow-[0_0_0_2px_rgba(124,58,237,0.16)]" : hit.ocr ? "border-violet-300/55 bg-violet-200/5 hover:border-violet-500 hover:bg-violet-300/15" : "border-transparent hover:border-blue-500 hover:bg-blue-300/10"}`} style={{ left: hit.x * zoom, top: (pageSize.height - hitVisualY(hit) - hit.height) * zoom, width: Math.max(5, hit.width * zoom), height: Math.max(8, hit.height * zoom) }}>
                  {hovered && <span className="pointer-events-none absolute -top-6 left-0 z-[90] max-w-56 truncate rounded-md bg-violet-700 px-2 py-1 text-[9px] font-black text-white shadow">{hit.visualFallback ? "IMAGE TEXT REGION • CLICK TO REPLACE" : `${hit.tableRow !== undefined ? `TABLE R${hit.tableRow + 1} C${(hit.tableColumn ?? 0) + 1}` : hit.ocr ? "IMAGE TEXT" : "PDF TEXT"} • ${hit.text}`}</span>}
                  {activating && <span className="pointer-events-none absolute inset-0 grid place-items-center bg-white/60"><Loader2 className="h-3 w-3 animate-spin text-violet-700" /></span>}
                </button>;
              })}
              {mode === "select" && showImageHits && currentImageHits.filter((hit) => !convertedSourceIds.has(hit.id)).map((hit) => <button key={hit.id} type="button" title="Edit existing image" aria-label="Edit existing image" onClick={(event) => { event.stopPropagation(); void replaceImageHit(hit); }} className="absolute z-[11] border border-dashed border-emerald-500 bg-emerald-300/5 hover:bg-emerald-300/15" style={{ left: hit.x * zoom, top: (pageSize.height - hit.y - hit.height) * zoom, width: hit.width * zoom, height: hit.height * zoom }} />)}
              {pageObjects.map(renderObject)}
              {guides?.x !== undefined && <div data-ajn-guide="x" className="pointer-events-none absolute inset-y-0 z-[90] w-px bg-fuchsia-500" style={{ left: guides.x * zoom }} />}
              {guides?.y !== undefined && <div data-ajn-guide="y" className="pointer-events-none absolute inset-x-0 z-[90] h-px bg-fuchsia-500" style={{ top: (pageSize.height - guides.y) * zoom }} />}
              {inkDraft && inkDraft.length >= 2 && <svg data-ajn-ink-draft="true" className="pointer-events-none absolute inset-0 z-50 h-full w-full overflow-visible" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}><polyline points={inkDraft.map((value, index) => (index % 2 ? pageSize.height - value : value).toFixed(1)).join(" ")} fill="none" stroke={penColor} strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round" /></svg>}
              {draftRect && <div className={`pointer-events-none absolute z-50 border-2 border-dashed ${mode === "redact" ? "border-red-600 bg-black/20" : mode === "ocrRegion" ? "border-violet-500 bg-violet-100/25" : mode === "link" ? "border-cyan-500 bg-cyan-100/20" : "border-blue-500 bg-blue-100/20"}`} style={draftRect} />}
            </div>
            </div>
          </div>
          {floatPos && (textFormatBar || imageBar) && <div className="absolute z-[120] hidden animate-[ajnPop_.14s_ease-out] rounded-2xl border border-white/70 bg-white/90 p-1.5 shadow-[0_14px_40px_rgba(15,23,42,.18)] backdrop-blur-xl lg:block" style={{ left: floatPos.left, top: floatPos.top }}>{textFormatBar ?? imageBar}</div>}
        </section>

        <aside className={`${panelVisible ? "fixed inset-x-0 bottom-0 z-[125] max-h-[60vh] animate-[ajnSheet_.18s_ease-out] rounded-t-3xl border-t shadow-[0_-18px_50px_rgba(15,23,42,.18)]" : "hidden"} overflow-y-auto border-slate-200 bg-white/95 p-4 backdrop-blur-xl lg:static lg:z-auto lg:block lg:max-h-none lg:animate-none lg:rounded-none lg:border-l lg:border-t-0 lg:border-white/60 lg:bg-white/75 lg:shadow-none`} aria-label="Options">
          <div className="sticky -top-4 z-10 -mx-4 -mt-4 mb-3 flex items-center justify-between border-b border-slate-100 bg-white/90 px-4 py-3 backdrop-blur"><p className="text-xs font-bold uppercase tracking-[.12em] text-slate-500">{selectedText ? "Text" : selectedImage ? "Image" : selectedObject?.type === "ink" ? "Drawing" : selectedObject?.type === "note" ? "Comment" : selectedObject?.type === "link" ? "Link" : selectedObject?.type === "redact" ? "Redaction" : selectedObject ? "Shape" : mode === "draw" ? "Pen" : "Document"}</p><button type="button" aria-label="Close panel" onClick={() => setPanelOpen(false)} className="rounded-lg p-2 hover:bg-slate-100 lg:hidden"><X className="h-4 w-4" /></button>{selectedIds.length > 0 && <button type="button" aria-label="Clear selection" onClick={clearSelection} className="hidden rounded-lg p-2 hover:bg-slate-100 lg:block"><X className="h-4 w-4" /></button>}</div>

          {!selectedObject && <div className="space-y-4">
            <div className="space-y-2" data-ajn-ocr-panel="true">
              <div className="flex items-center justify-between">{label("Scan (OCR)")}<span className="text-[11px] font-semibold text-violet-600">{ocrBusy ? "Recognizing…" : currentOcrHits.length ? `${currentOcrHits.length} words` : ""}</span></div>
              <select value={ocrLanguage} disabled={ocrBusy} onChange={(event) => setOcrLanguage(event.target.value as OcrLanguage)} aria-label="OCR language" className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold">{OCR_LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}</select>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">{(["word", "line", "table"] as const).map((granularity) => <button key={granularity} type="button" disabled={ocrBusy} onClick={() => void scanCurrentPage(granularity)} aria-label={granularity === "table" ? "Scan + Table editing" : `Scan + ${granularity === "word" ? "Word" : "Line"} editing`} className={`rounded-lg py-1.5 text-xs font-bold capitalize transition disabled:opacity-50 ${ocrGranularity === granularity ? "bg-white text-violet-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>{granularity === "word" ? "Words" : granularity === "line" ? "Lines" : "Table"}</button>)}</div>
              <div className="grid grid-cols-2 gap-2">{ocrBusy ? <button type="button" onClick={cancelOcr} className="col-span-2 rounded-xl bg-red-600 py-2 text-xs font-bold text-white">Stop</button> : <><button type="button" disabled={activeSourceIndex === undefined} onClick={() => void scanCurrentPage()} className="rounded-xl bg-violet-600 py-2 text-xs font-bold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50">Scan page</button><button type="button" disabled={!uniqueSourceIndexes.length} onClick={() => void scanAllPages()} className="rounded-xl border border-violet-200 bg-white py-2 text-xs font-bold text-violet-700 disabled:opacity-50">Scan all</button></>}</div>
              {currentOcrHits.some((hit) => hit.text && !hit.visualFallback && !convertedSourceIds.has(hit.id)) && <button type="button" disabled={ocrBusy || loading} onClick={() => void makeDetectedScanTextEditable(false)} className="w-full rounded-xl border border-violet-200 bg-violet-50 py-2 text-xs font-bold text-violet-800 disabled:opacity-40">Make all scanned words editable</button>}
              {currentTableCells.length > 0 && <label className="flex items-center gap-2 text-xs font-semibold text-cyan-800"><input type="checkbox" checked={showTableGuides} onChange={(event) => setShowTableGuides(event.target.checked)} /> Show {currentTableCells.length} table cells</label>}
              <p className="text-[11px] text-slate-400">Confidence shown per word on hover. Check important numbers.</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={makeSearchable} onChange={(event) => setMakeSearchable(event.target.checked)} /> Make scanned pages searchable</label>
            <div className="space-y-2">
              <div className="flex items-center justify-between">{label("Smart assist")}<button type="button" onClick={() => setDocumentIssues(runDocumentCheck())} className="text-[11px] font-bold text-blue-600 hover:underline">Check document</button></div>
              {documentIssues && (documentIssues.length ? <div className="space-y-1">{documentIssues.slice(0, 12).map((issue) => <button key={issue.id} type="button" onClick={() => { setActivePageId(issue.pageId); selectOnly(issue.objectId); }} className="flex w-full items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-left text-[11px] font-semibold text-amber-900"><span className="rounded bg-amber-200 px-1 text-[9px]">P{issue.page}</span><span className="truncate">{issue.label}</span></button>)}</div> : <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">No formatting problems found</p>)}
            </div>
          </div>}

          {selectedText && <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-bold text-white">{selectedText.source === "ocr" ? "Scanned text" : selectedText.source === "replacement" ? "PDF text" : "New text"}</span>
              <span data-ajn-match-state={matchState} title={matchState === "exact" ? (exactReady ? "Saved with the document's own embedded font" : "Same typeface as the original is embedded") : exactInfo?.reason ? `${exactInfo.reason}: saved in the closest font` : matchState === "visual" ? "Closest font with matched size, weight and width" : "Original font unknown; using a standard font"} className={`rounded-lg px-2 py-1 text-[10px] font-bold ${matchState === "exact" ? "bg-emerald-100 text-emerald-800" : matchState === "visual" ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"}`}>{matchState === "exact" ? (exactReady ? "Exact match · original font" : "Exact match") : matchState === "visual" ? "Visual match" : "Fallback"}</span>
              {selectedSourceHit?.ocr && selectedSourceHit.confidence !== undefined && <span className="rounded-lg bg-violet-100 px-2 py-1 text-[10px] font-bold text-violet-800" title="OCR confidence, not verified accuracy">OCR {Math.round(selectedSourceHit.confidence)}%</span>}
              {selectedText.sourceHitId && <button type="button" disabled={loading || ocrBusy} onClick={() => void rematchSelectedTextStyle()} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 disabled:opacity-40"><Wand2 className="h-3 w-3" /> Auto match</button>}
            </div>
            <textarea aria-label="Text" value={selectedText.text} onFocus={() => rememberTextEditStart(selectedText)} onChange={(event) => updateTextValue(selectedText, event.target.value)} onBlur={() => finishTextEdit(selectedText.id)} rows={3} className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" />
            <div className="grid grid-cols-[1fr_88px] gap-2"><FontSelect value={selectedText.fontFamily} detected={selectedSourceHit && !selectedSourceHit.ocr ? normalizeDetectedFontFamily(selectedSourceHit.fontFamily) : undefined} onChange={(fontFamily) => setText({ fontFamily, loadedFontName: "" })} /><SizeSelect value={selectedText.fontSize} onChange={(fontSize) => setText({ fontSize, matchedFontSize: fontSize })} /></div>
            <div className="flex flex-wrap gap-1">
              <ToolbarButton title="Bold" active={selectedText.bold} onClick={() => setText({ bold: !selectedText.bold })}><Bold className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Italic" active={selectedText.italic} onClick={() => setText({ italic: !selectedText.italic })}><Italic className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Underline" active={selectedText.underline} onClick={() => setText({ underline: !selectedText.underline })}><Underline className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Strikethrough" active={Boolean(selectedText.strike)} onClick={() => setText({ strike: !selectedText.strike })}><Strikethrough className="h-4 w-4" /></ToolbarButton>
              <span className="mx-0.5 w-px bg-slate-200" />
              <ToolbarButton title="Align left" active={selectedText.align === "left"} onClick={() => setText({ align: "left" })}><AlignLeft className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Align center" active={selectedText.align === "center"} onClick={() => setText({ align: "center" })}><AlignCenter className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Align right" active={selectedText.align === "right"} onClick={() => setText({ align: "right" })}><AlignRight className="h-4 w-4" /></ToolbarButton>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>{label("Color")}<ColorPicker label="Text color" value={selectedText.color} opacity={selectedText.opacity} onOpacityChange={(opacity) => updateObject(selectedText.id, { opacity } as Partial<EditorObject>)} onChange={(color) => setText({ color })} /></div>
              <div>{label("Highlight")}<ColorPicker label="Highlight color" allowNone value={selectedText.background} onChange={(background) => updateObject(selectedText.id, { background } as Partial<EditorObject>)} /></div>
            </div>
            <details className="group rounded-xl border border-slate-200 bg-white px-3 py-2">
              <summary className="cursor-pointer list-none text-xs font-bold text-slate-600">Spacing &amp; rotation</summary>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className="block">{label("Letter")}<input type="number" step={0.25} min={-5} max={40} value={selectedText.letterSpacing} onChange={(event) => setText({ letterSpacing: clamp(Number(event.target.value) || 0, -5, 40) })} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" /></label>
                <label className="block">{label("Line")}<input type="number" step={0.05} min={0.7} max={4} value={selectedText.lineHeight} onChange={(event) => setText({ lineHeight: clamp(Number(event.target.value) || 1.2, 0.7, 4) })} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" /></label>
                <label className="block">{label("Rotate")}<input type="number" min={-360} max={360} value={selectedText.rotation} onChange={(event) => updateObject(selectedText.id, { rotation: Number(event.target.value) || 0 } as Partial<EditorObject>)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" /></label>
              </div>
            </details>
            <div className="space-y-1.5">{label("Smart assist")}{assistList(selectionSuggestions)}</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={addTextNearSelected} className="rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Add text nearby</button>
              <button type="button" onClick={duplicateSelected} className="rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Duplicate</button>
              {selectedText.sourceHitId && <button type="button" onClick={restoreOriginalSelected} className="rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Restore original</button>}
              <button type="button" onClick={selectedText.sourceHitId ? removeSelectedSourceText : deleteSelected} className="rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-bold text-red-700">{selectedText.sourceHitId ? "Erase text" : "Delete"}</button>
            </div>
          </div>}

          {selectedImage && <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => imageInputRef.current?.click()} className="rounded-xl bg-blue-600 py-2 text-xs font-bold text-white">Replace</button>
              <button type="button" onClick={() => setCropOpen(true)} className="rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700">Crop</button>
            </div>
            <div className="flex flex-wrap gap-1">
              <ToolbarButton title="Rotate left" onClick={() => updateObject(selectedImage.id, { rotation: (((selectedImage.rotation + 90) % 360) + 360) % 360 } as Partial<EditorObject>)}><RotateCcw className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Rotate right" onClick={() => updateObject(selectedImage.id, { rotation: (((selectedImage.rotation - 90) % 360) + 360) % 360 } as Partial<EditorObject>)}><RotateCw className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Flip horizontally" active={Boolean(selectedImage.flipX)} onClick={() => updateObject(selectedImage.id, { flipX: !selectedImage.flipX } as Partial<EditorObject>)}><FlipHorizontal2 className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Flip vertically" active={Boolean(selectedImage.flipY)} onClick={() => updateObject(selectedImage.id, { flipY: !selectedImage.flipY } as Partial<EditorObject>)}><FlipVertical2 className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Bring forward" onClick={() => moveLayer(1)}><ArrowUpToLine className="h-4 w-4" /></ToolbarButton>
              <ToolbarButton title="Send backward" onClick={() => moveLayer(-1)}><ArrowDownToLine className="h-4 w-4" /></ToolbarButton>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={selectedImage.lockAspect !== false} onChange={(event) => updateObject(selectedImage.id, { lockAspect: event.target.checked } as Partial<EditorObject>, false)} /> Keep aspect ratio</label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">{label("Width")}<input type="number" min={MIN_OBJECT_SIZE} value={Math.round(selectedImage.width)} onChange={(event) => { const width = Math.max(MIN_OBJECT_SIZE, Number(event.target.value) || MIN_OBJECT_SIZE); const height = selectedImage.lockAspect !== false ? width * selectedImage.height / Math.max(1, selectedImage.width) : selectedImage.height; updateObject(selectedImage.id, { width, height, y: selectedImage.y + selectedImage.height - height } as Partial<EditorObject>); }} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" /></label>
              <label className="block">{label("Height")}<input type="number" min={MIN_OBJECT_SIZE} value={Math.round(selectedImage.height)} onChange={(event) => { const height = Math.max(MIN_OBJECT_SIZE, Number(event.target.value) || MIN_OBJECT_SIZE); const width = selectedImage.lockAspect !== false ? height * selectedImage.width / Math.max(1, selectedImage.height) : selectedImage.width; updateObject(selectedImage.id, { width, height, y: selectedImage.y + selectedImage.height - height } as Partial<EditorObject>); }} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" /></label>
            </div>
          </div>}

          {selectedObject?.type === "link" && <label className="block">{label("Link URL")}<input value={selectedObject.url} onChange={(event) => updateObject(selectedObject.id, { url: event.target.value } as Partial<EditorObject>)} placeholder="https://" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>}

          {selectedObject && ["whiteout", "highlight", "rect", "ellipse"].includes(selectedObject.type) && <div className="grid grid-cols-2 gap-2">
            <div>{label("Fill")}<ColorPicker label="Fill color" allowNone value={(selectedObject as RectObject).fill} onChange={(fill) => updateObject(selectedObject.id, { fill } as Partial<EditorObject>)} /></div>
            <div>{label("Border")}<ColorPicker label="Border color" allowNone value={(selectedObject as RectObject).stroke} onChange={(stroke) => updateObject(selectedObject.id, { stroke, strokeWidth: stroke === "transparent" ? 0 : Math.max(1, (selectedObject as RectObject).strokeWidth) } as Partial<EditorObject>)} /></div>
          </div>}
          {selectedObject?.type === "ink" && <div className="grid grid-cols-2 gap-2">
            <div>{label("Pen color")}<ColorPicker label="Pen color" value={selectedObject.stroke} onChange={(stroke) => updateObject(selectedObject.id, { stroke } as Partial<EditorObject>)} /></div>
            <label className="block">{label("Thickness")}<input type="range" min={0.5} max={12} step={0.5} value={selectedObject.strokeWidth} onChange={(event) => updateObject(selectedObject.id, { strokeWidth: Number(event.target.value) } as Partial<EditorObject>)} className="mt-3 w-full accent-blue-600" aria-label="Pen thickness" /></label>
          </div>}
          {mode === "draw" && !selectedObject && <div className="grid grid-cols-2 gap-2" data-ajn-pen-settings="true">
            <div>{label("Pen color")}<ColorPicker label="Pen color" value={penColor} onChange={setPenColor} /></div>
            <label className="block">{label(`Thickness ${penWidth}pt`)}<input type="range" min={0.5} max={12} step={0.5} value={penWidth} onChange={(event) => setPenWidth(Number(event.target.value))} className="mt-3 w-full accent-blue-600" aria-label="Pen thickness" /></label>
          </div>}
          {selectedObject?.type === "note" && <div className="space-y-2">
            <label className="block">{label("Comment")}<textarea autoFocus={!selectedObject.text} value={selectedObject.text} onChange={(event) => updateObject(selectedObject.id, { text: event.target.value } as Partial<EditorObject>)} rows={4} placeholder="Type your comment…" aria-label="Comment text" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></label>
            <div>{label("Note color")}<ColorPicker label="Note color" value={selectedObject.color} onChange={(color) => updateObject(selectedObject.id, { color } as Partial<EditorObject>)} /></div>
            <p className="text-[11px] font-semibold text-slate-500">Saved as a PDF comment that opens in Acrobat, Preview and browsers.</p>
          </div>}
          {selectedObject?.type === "redact" && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">Burned into the page on download. Nothing underneath can be recovered.</p>}

          {selectedObject && <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            {selectedObject.type !== "redact" && <label className="flex items-center gap-2">{label("Opacity")}<input type="range" min={10} max={100} value={Math.round(selectedObject.opacity * 100)} onChange={(event) => updateObject(selectedObject.id, { opacity: Number(event.target.value) / 100 } as Partial<EditorObject>)} className="flex-1 accent-blue-600" aria-label="Opacity" /><span className="w-9 text-right text-xs font-semibold text-slate-500">{Math.round(selectedObject.opacity * 100)}%</span></label>}
            {!selectedText && <div className="grid grid-cols-2 gap-2"><button type="button" onClick={duplicateSelected} className="rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-700">Duplicate</button><button type="button" onClick={deleteSelected} className="rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-bold text-red-700">Delete</button></div>}
          </div>}
        </aside>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-[115] border-t border-white/70 bg-white/90 px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-10px_30px_rgba(15,23,42,.08)] backdrop-blur-xl lg:hidden" aria-label="Mobile editing tools">
        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">{textFormatBar ?? imageBar ?? toolsRow}</div>
      </nav>

      {(status || error) && <div role={error ? "alert" : "status"} aria-live="polite" className="pointer-events-none fixed left-1/2 top-[64px] z-[150] w-[min(92vw,560px)] -translate-x-1/2 lg:top-auto lg:bottom-4"><div className={`animate-[ajnPop_.16s_ease-out] rounded-2xl border px-4 py-2.5 text-xs font-semibold shadow-xl backdrop-blur-xl sm:text-sm ${error ? "border-red-200 bg-red-50/95 text-red-700" : "border-white/70 bg-white/90 text-slate-700"}`}><div className="flex items-center gap-2">{busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" /> : error ? <X className="h-4 w-4 shrink-0" /> : <Save className="h-4 w-4 shrink-0 text-emerald-600" />}<span className="min-w-0">{error || status}</span>{error ? <button type="button" aria-label="Dismiss error" onClick={() => setError("")} className="pointer-events-auto ml-auto rounded-lg p-1 hover:bg-red-100"><X className="h-4 w-4" /></button> : !busy && <button type="button" aria-label="Dismiss" onClick={() => setStatus("")} className="pointer-events-auto ml-auto rounded-lg p-1 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>}</div></div></div>}
    </div>
  );
}
