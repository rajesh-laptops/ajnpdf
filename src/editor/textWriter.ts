/**
 * Writes editor text into the PDF as real, selectable vector text.
 *
 * The closest of the standard PDF font families (Helvetica, Times, Courier) is
 * picked from the detected font name, then the line is squeezed with horizontal
 * scaling (Tz) when it would overflow its box, exactly like the on-screen editor.
 * Text that the standard fonts cannot encode (Hindi, Telugu, emoji...) returns
 * false so the caller can fall back to a high-resolution image.
 */
import { embedLibraryFont, findFont } from './fonts';
import {
  PDFName,
  StandardFonts,
  beginText,
  concatTransformationMatrix,
  endText,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSpacing,
  setCharacterSqueeze,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  stroke,
  TextRenderingMode,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

export interface VectorTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike?: boolean;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  horizontalScale: number;
  rotation: number;
  opacity: number;
  fontFamily: string;
  source: 'new' | 'replacement' | 'ocr';
  baselineOffset: number;
  /**
   * Original text and its width on the page. When given, the horizontal scale is
   * derived from how wide the original looked in the chosen standard font, so a
   * replacement keeps the same letter density as the text it replaces.
   */
  calibrateText?: string;
  calibrateWidth?: number;
}

type Family = 'sans' | 'serif' | 'mono';

export function fontFamilyKind(name: string): Family {
  const n = name.toLowerCase();
  if (/courier|mono|consol|menlo|lucida console|typewriter/.test(n)) return 'mono';
  if (/sans|arial|helvetica|calibri|segoe|verdana|tahoma|aptos|roboto|inter|open|noto sans|trebuchet|gill|futura|franklin/.test(n)) return 'sans';
  if (/times|serif|georgia|garamond|cambria|book|roman|minion|palatino|baskerville|century|caslon|bodoni/.test(n)) return 'serif';
  return 'sans';
}

export function standardFontName(family: string, bold: boolean, italic: boolean): StandardFonts {
  const kind = fontFamilyKind(family);
  if (kind === 'serif') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (kind === 'mono') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/** Characters the standard PDF fonts can encode (WinAnsi). */
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function isWinAnsiText(text: string): boolean {
  for (const char of text.replace(/[\r\n\t]/g, '')) {
    const code = char.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) continue;
    if (WIN_ANSI_EXTRA.includes(char)) continue;
    return false;
  }
  return true;
}

export class FontCache {
  private readonly fonts = new Map<StandardFonts, Promise<PDFFont>>();
  private readonly library = new Map<string, Promise<PDFFont | null>>();
  constructor(private readonly doc: PDFDocument) {}
  /** Exact open-licensed typeface, or null when the family is not embeddable. */
  getLibrary(family: string, bold: boolean, italic: boolean): Promise<PDFFont | null> {
    const key = `${family}|${bold}|${italic}`;
    let font = this.library.get(key);
    if (!font) {
      font = embedLibraryFont(this.doc, family, bold, italic).catch(() => null);
      this.library.set(key, font);
    }
    return font;
  }
  get(name: StandardFonts): Promise<PDFFont> {
    let font = this.fonts.get(name);
    if (!font) {
      font = this.doc.embedFont(name);
      this.fonts.set(name, font);
    }
    return font;
  }
}

const rgbOf = (hex: string): [number, number, number] => {
  const value = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  const n = Number.parseInt(value, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function opacityState(doc: PDFDocument, page: PDFPage, opacity: number): PDFName | null {
  if (opacity >= 0.999) return null;
  const dict = doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity });
  return page.node.newExtGState('GS', doc.context.register(dict));
}

/** Rotation around the centre of the box, matching the editor's CSS rotate(). */
export function rotationAroundCenter(x: number, y: number, width: number, height: number, degrees: number) {
  if (!degrees) return null;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = x + width / 2;
  const cy = y + height / 2;
  // translate(cx,cy) · rotate · translate(-cx,-cy)
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy] as const;
}

/**
 * Draw a text object as vector text. Returns false when the text cannot be
 * encoded with the standard fonts (the caller should then rasterize it).
 */
export async function drawVectorText(doc: PDFDocument, page: PDFPage, item: VectorTextItem, fonts: FontCache): Promise<boolean> {
  if (!item.text.trim()) return true;
  if (findFont(item.fontFamily)?.kind === 'script') return false;
  let font: PDFFont | null = await fonts.getLibrary(item.fontFamily, item.bold, item.italic);
  if (font) {
    const available = new Set(font.getCharacterSet());
    const covered = [...item.text.replace(/[\r\n\t]/g, '')].every((char) => available.has(char.codePointAt(0) ?? 0));
    if (!covered) font = null;
  }
  if (!font) {
    if (!isWinAnsiText(item.text)) return false;
    font = await fonts.get(standardFontName(item.fontFamily, item.bold, item.italic));
  }
  const fontKey = page.node.newFontDictionary(font.name, font.ref);
  const size = clamp(item.fontSize, 1, 400);
  const lines = item.text.replace(/\r/g, '').split('\n');
  const lineHeight = size * item.lineHeight;
  const maxLines = Math.max(1, Math.floor(item.height / Math.max(1, lineHeight)) + 1);
  const [r, g, b] = rgbOf(item.color);
  const ops = [pushGraphicsState()];
  const gs = opacityState(doc, page, item.opacity);
  if (gs) ops.push(setGraphicsState(gs));
  const rotation = rotationAroundCenter(item.x, item.y, item.width, item.height, item.rotation);
  if (rotation) ops.push(concatTransformationMatrix(...rotation));
  ops.push(setFillingRgbColor(r, g, b));

  // Same baseline rules as the editor preview.
  const firstBaseline =
    item.source !== 'new'
      ? item.y + item.baselineOffset
      : item.y + item.height - Math.min(item.height - size * 0.14, size * 0.88);

  const underlines: Array<[number, number, number]> = [];
  const strikes: Array<[number, number, number]> = [];
  let baseScale = clamp(item.horizontalScale || 1, 0.3, 2.5);
  if (item.calibrateText && item.calibrateWidth && item.calibrateWidth > 0 && isWinAnsiText(item.calibrateText)) {
    const original = font.widthOfTextAtSize(item.calibrateText, size) + Math.max(0, item.calibrateText.length - 1) * item.letterSpacing;
    if (original > 0) baseScale = clamp(item.calibrateWidth / original, 0.6, 1.4);
  }
  ops.push(beginText(), setFontAndSize(fontKey, size), setCharacterSpacing(item.letterSpacing));
  for (let index = 0; index < Math.min(lines.length, maxLines); index += 1) {
    const line = lines[index];
    if (!line) continue;
    const natural = font.widthOfTextAtSize(line, size) + Math.max(0, line.length - 1) * item.letterSpacing;
    let scale = baseScale;
    if (natural * scale > item.width + 0.5 && natural > 0) scale = clamp(item.width / natural, 0.3, 2.5);
    const drawn = natural * scale;
    let x = item.x;
    if (item.align === 'center') x += Math.max(0, (item.width - drawn) / 2);
    if (item.align === 'right') x += Math.max(0, item.width - drawn);
    const y = firstBaseline - index * lineHeight;
    ops.push(setCharacterSqueeze(scale * 100), setTextMatrix(1, 0, 0, 1, x, y), showText(font.encodeText(line)));
    if (item.underline) underlines.push([x, y - Math.max(1, size * 0.1), drawn]);
    if (item.strike) strikes.push([x, y + size * 0.3, drawn]);
  }
  ops.push(endText());
  if (underlines.length || strikes.length) {
    ops.push(setStrokingRgbColor(r, g, b), setLineWidth(Math.max(0.5, size / 18)));
    for (const [x, y, w] of [...underlines, ...strikes]) ops.push(moveTo(x, y), lineTo(x + w, y), stroke());
  }
  ops.push(popGraphicsState());
  page.pushOperators(...ops);
  return true;
}

/**
 * Invisible (render mode 3) text so scanned pages become searchable and
 * copyable. Each word is stretched to its recognized box.
 */
export async function drawInvisibleWords(
  page: PDFPage,
  words: Array<{ text: string; x: number; y: number; width: number; height: number }>,
  fonts: FontCache
): Promise<number> {
  const usable = words.filter((word) => word.text.trim() && isWinAnsiText(word.text) && word.width > 1 && word.height > 1);
  if (!usable.length) return 0;
  const font = await fonts.get(StandardFonts.Helvetica);
  const fontKey = page.node.newFontDictionary(font.name, font.ref);
  const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  for (const word of usable) {
    const size = clamp(word.height * 0.82, 2, 200);
    const natural = font.widthOfTextAtSize(word.text, size);
    const scale = natural > 0 ? clamp((word.width / natural) * 100, 10, 500) : 100;
    ops.push(
      setFontAndSize(fontKey, size),
      setCharacterSqueeze(scale),
      setTextMatrix(1, 0, 0, 1, word.x, word.y + word.height * 0.2),
      showText(font.encodeText(word.text))
    );
  }
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
  return usable.length;
}
