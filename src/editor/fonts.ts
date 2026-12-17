/**
 * Font library for the editors.
 *
 * - "system" fonts (Arial, Calibri, Times New Roman…) display with the fonts on
 *   the user's device and are written into PDFs as the closest standard PDF
 *   family (a visual match: these fonts cannot be redistributed).
 * - "web" fonts are open-licensed (SIL OFL, from @fontsource). They display
 *   identically everywhere and the exact typeface is embedded (subset) in the PDF.
 * - "script" fonts cover Telugu; PDF text in those scripts is drawn as a sharp
 *   image because pdf-lib cannot shape complex scripts.
 */
import type { PDFDocument, PDFFont } from 'pdf-lib';

export type FontKind = 'system' | 'web' | 'script';
export type FontCategory = 'sans' | 'serif' | 'mono';

export interface FontEntry {
  family: string;
  kind: FontKind;
  category: FontCategory;
  /** @fontsource package folder for web/script fonts. */
  pkg?: string;
  /** Subset used for the files (latin or telugu). */
  subset?: string;
}

export const FONT_LIBRARY: FontEntry[] = [
  { family: 'Arial', kind: 'system', category: 'sans' },
  { family: 'Arial Narrow', kind: 'system', category: 'sans' },
  { family: 'Calibri', kind: 'system', category: 'sans' },
  { family: 'Aptos', kind: 'system', category: 'sans' },
  { family: 'Helvetica', kind: 'system', category: 'sans' },
  { family: 'Verdana', kind: 'system', category: 'sans' },
  { family: 'Tahoma', kind: 'system', category: 'sans' },
  { family: 'Trebuchet MS', kind: 'system', category: 'sans' },
  { family: 'Segoe UI', kind: 'system', category: 'sans' },
  { family: 'Times New Roman', kind: 'system', category: 'serif' },
  { family: 'Georgia', kind: 'system', category: 'serif' },
  { family: 'Cambria', kind: 'system', category: 'serif' },
  { family: 'Garamond', kind: 'system', category: 'serif' },
  { family: 'Courier New', kind: 'system', category: 'mono' },
  { family: 'Roboto', kind: 'web', category: 'sans', pkg: 'roboto', subset: 'latin' },
  { family: 'Open Sans', kind: 'web', category: 'sans', pkg: 'open-sans', subset: 'latin' },
  { family: 'Lato', kind: 'web', category: 'sans', pkg: 'lato', subset: 'latin' },
  { family: 'Montserrat', kind: 'web', category: 'sans', pkg: 'montserrat', subset: 'latin' },
  { family: 'Poppins', kind: 'web', category: 'sans', pkg: 'poppins', subset: 'latin' },
  { family: 'Inter', kind: 'web', category: 'sans', pkg: 'inter', subset: 'latin' },
  { family: 'Noto Sans', kind: 'web', category: 'sans', pkg: 'noto-sans', subset: 'latin' },
  { family: 'Noto Serif', kind: 'web', category: 'serif', pkg: 'noto-serif', subset: 'latin' },
  { family: 'Noto Sans Telugu', kind: 'script', category: 'sans', pkg: 'noto-sans-telugu', subset: 'telugu' },
  { family: 'Noto Serif Telugu', kind: 'script', category: 'serif', pkg: 'noto-serif-telugu', subset: 'telugu' },
];

export const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 56, 64, 72];

// Font files are bundled lazily: nothing is downloaded until a font is used.
const fontFiles = import.meta.glob('../../node_modules/@fontsource/*/files/*-{latin,telugu,devanagari,tamil,kannada,malayalam,bengali}-{400,700}-{normal,italic}.woff', {
  query: '?url',
  import: 'default',
}) as Record<string, () => Promise<string>>;

export function findFont(family: string): FontEntry | undefined {
  const wanted = family.trim().toLowerCase();
  return FONT_LIBRARY.find((entry) => entry.family.toLowerCase() === wanted);
}

function fileLoader(entry: FontEntry, bold: boolean, italic: boolean, subset = entry.subset): (() => Promise<string>) | undefined {
  if (!entry.pkg) return undefined;
  const weights = bold ? ['700', '400'] : ['400', '700'];
  const styles = italic ? ['italic', 'normal'] : ['normal'];
  for (const style of styles) {
    for (const weight of weights) {
      const key = `../../node_modules/@fontsource/${entry.pkg}/files/${entry.pkg}-${subset}-${weight}-${style}.woff`;
      if (fontFiles[key]) return fontFiles[key];
    }
  }
  return undefined;
}

const loadedFaces = new Map<string, Promise<void>>();

/** Make a web/script font available for on-screen text (CSS font-family). */
export function ensureFontLoaded(family: string, bold = false, italic = false): Promise<void> {
  const entry = findFont(family);
  if (!entry || entry.kind === 'system' || typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve();
  const key = `${entry.family}|${bold}|${italic}`;
  let pending = loadedFaces.get(key);
  if (!pending) {
    pending = (async () => {
      const subsets = entry.kind === 'script' ? [entry.subset, 'latin'] : [entry.subset];
      for (const subset of subsets) {
        const loader = fileLoader(entry, bold, italic, subset);
        if (!loader) continue;
        const url = await loader();
        const face = new FontFace(entry.family, `url(${url}) format("woff")`, {
          weight: bold ? '700' : '400',
          style: italic ? 'italic' : 'normal',
          unicodeRange: subset === 'telugu' ? 'U+0951-0952, U+0964-0965, U+0C00-0C7F, U+1CDA, U+1CF2, U+200C-200D, U+25CC' : undefined,
        });
        await face.load();
        document.fonts.add(face);
      }
    })().catch(() => undefined);
    loadedFaces.set(key, pending);
  }
  return pending;
}

let fontkitRegistered = new WeakSet<PDFDocument>();

/**
 * Embed the exact open-licensed typeface into a PDF (subset). Returns null for
 * system and script fonts, which the caller writes as a standard family or image.
 */
export async function embedLibraryFont(doc: PDFDocument, family: string, bold: boolean, italic: boolean): Promise<PDFFont | null> {
  const entry = findFont(family);
  if (!entry || entry.kind !== 'web') return null;
  const loader = fileLoader(entry, bold, italic);
  if (!loader) return null;
  if (!fontkitRegistered.has(doc)) {
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    doc.registerFontkit(fontkit);
    fontkitRegistered.add(doc);
  }
  const bytes = await (await fetch(await loader())).arrayBuffer();
  return doc.embedFont(bytes, { subset: true });
}

/** Reset helper for tests. */
export function resetFontState() {
  fontkitRegistered = new WeakSet<PDFDocument>();
}

export type MatchState = 'exact' | 'visual' | 'fallback';

/**
 * How faithfully a chosen font will be reproduced in the downloaded PDF.
 * - exact: the same typeface as the original text is embedded;
 * - visual: a close standard or open font with matched size, weight and width;
 * - fallback: the original font is unknown or unavailable.
 */
export function fontMatchState(originalName: string | undefined, chosenFamily: string): MatchState {
  const chosen = findFont(chosenFamily);
  const original = (originalName ?? '').replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[\s_-]+/g, '');
  const chosenKey = chosenFamily.toLowerCase().replace(/[\s_-]+/g, '');
  if (chosen?.kind === 'web' && original.startsWith(chosenKey)) return 'exact';
  return chosen ? 'visual' : 'fallback';
}

/* ------------------------------------------------------------------ */
/* Indian scripts: invisible text layer so image-rendered text is searchable */
/* ------------------------------------------------------------------ */

export type IndicScript = 'devanagari' | 'bengali' | 'tamil' | 'telugu' | 'kannada' | 'malayalam';

const SCRIPT_RANGES: Array<[IndicScript, RegExp]> = [
  ['devanagari', /[\u0900-\u097F]/],
  ['bengali', /[\u0980-\u09FF]/],
  ['tamil', /[\u0B80-\u0BFF]/],
  ['telugu', /[\u0C00-\u0C7F]/],
  ['kannada', /[\u0C80-\u0CFF]/],
  ['malayalam', /[\u0D00-\u0D7F]/],
];

export function indicScriptOf(text: string): IndicScript | null {
  for (const [script, range] of SCRIPT_RANGES) if (range.test(text)) return script;
  return null;
}

/**
 * Embed a Noto font for an Indian script (subset). Used only for invisible
 * text: pdf-lib cannot position combining marks, so visible text stays an image.
 */
export async function embedScriptFont(doc: PDFDocument, script: IndicScript): Promise<PDFFont | null> {
  const key = `../../node_modules/@fontsource/noto-sans-${script}/files/noto-sans-${script}-${script}-400-normal.woff`;
  const loader = fontFiles[key];
  if (!loader) return null;
  // fontkit's Indic shaper expects a regenerator runtime.
  await import('regenerator-runtime/runtime.js');
  if (!fontkitRegistered.has(doc)) {
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    doc.registerFontkit(fontkit);
    fontkitRegistered.add(doc);
  }
  const bytes = await (await fetch(await loader())).arrayBuffer();
  // Mark positioning is disabled: it is not needed for invisible text and avoids a fontkit bug.
  return doc.embedFont(bytes, { subset: true, features: { mark: false, mkmk: false, abvm: false, blwm: false, dist: false, kern: false } as never });
}
