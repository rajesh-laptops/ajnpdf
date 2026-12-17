/**
 * Reuse a PDF's own embedded font for replacement text.
 *
 * Embedded fonts are usually subsets: they only contain the letters the
 * document already uses. A font's ToUnicode map lists exactly those glyphs, so
 * new text can be written with the original font whenever every character is
 * covered. Otherwise the caller falls back to a matching standard/open font.
 */
import { PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument, type PDFPage } from 'pdf-lib';
import { readFont, streamBytes, type FontInfo } from './contentStream';

export interface ReusableFont {
  /** Font resource name on the page (e.g. "F1"). */
  key: string;
  baseFont: string;
  twoByte: boolean;
  /** Character codes for the text, or null if a character is missing from the font. */
  encode(text: string): Uint8Array | null;
  /** Width of the text in points at the given size. */
  widthOf(text: string, size: number): number;
}

const WIN_ANSI_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

const hexToCodes = (hex: string) => Number.parseInt(hex, 16);
const hexToString = (hex: string) => {
  let out = '';
  for (let i = 0; i + 3 < hex.length + 1; i += 4) out += String.fromCharCode(Number.parseInt(hex.slice(i, i + 4), 16));
  return out;
};

/** Parse a ToUnicode CMap into character -> code (single characters only). */
export function parseToUnicode(text: string): Map<string, number> {
  const map = new Map<string, number>();
  const add = (code: number, unicode: string) => {
    if ([...unicode].length === 1 && !map.has(unicode)) map.set(unicode, code);
  };
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) add(hexToCodes(m[1]), hexToString(m[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]*)>|\[([^\]]*)\])/g)) {
      const lo = hexToCodes(m[1]);
      const hi = hexToCodes(m[2]);
      if (hi - lo > 65535) continue;
      if (m[4] !== undefined) {
        const base = m[4];
        const prefix = base.slice(0, -4);
        const last = Number.parseInt(base.slice(-4) || '0', 16);
        for (let code = lo; code <= hi; code += 1) add(code, hexToString(prefix + (last + code - lo).toString(16).padStart(4, '0')));
      } else if (m[5] !== undefined) {
        const items = [...m[5].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => x[1]);
        items.forEach((item, i) => add(lo + i, hexToString(item)));
      }
    }
  }
  return map;
}

function fontDictFor(page: PDFPage, key: string): PDFDict | null {
  const fonts = page.node.Resources()?.lookup(PDFName.of('Font'));
  const dict = fonts instanceof PDFDict ? fonts.lookup(PDFName.of(key)) : null;
  return dict instanceof PDFDict ? dict : null;
}

function buildReusable(doc: PDFDocument, key: string, dict: PDFDict): ReusableFont | null {
  const subtype = dict.lookup(PDFName.of('Subtype'));
  const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';
  if (subtypeName === 'Type3') return null;
  const base = dict.lookup(PDFName.of('BaseFont'));
  const baseFont = base instanceof PDFName ? base.decodeText() : '';
  let info: FontInfo;
  try {
    info = readFont(doc, dict);
  } catch {
    return null;
  }
  if (!info.supported) return null;

  let toUnicode: Map<string, number> | null = null;
  const tu = dict.lookup(PDFName.of('ToUnicode'));
  if (tu instanceof PDFStream) {
    try {
      toUnicode = parseToUnicode(new TextDecoder('latin1').decode(streamBytes(tu)));
    } catch {
      toUnicode = null;
    }
  }

  let lookup: (char: string) => number | undefined;
  if (toUnicode && toUnicode.size) {
    const map = toUnicode;
    lookup = (char) => map.get(char);
  } else if (!info.twoByte) {
    // No ToUnicode: only safe for complete (non-subset) fonts with standard encoding.
    const subset = /^[A-Z]{6}\+/.test(baseFont);
    const encoding = dict.lookup(PDFName.of('Encoding'));
    const standard = !encoding || (encoding instanceof PDFName && ['WinAnsiEncoding', 'StandardEncoding'].includes(encoding.decodeText()));
    if (subset || !standard) return null;
    lookup = (char) => {
      const cp = char.codePointAt(0) ?? 0;
      if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
      return WIN_ANSI_EXTRA[cp];
    };
  } else return null;

  const twoByte = info.twoByte;
  return {
    key,
    baseFont,
    twoByte,
    encode(text) {
      const bytes: number[] = [];
      for (const char of text) {
        const code = lookup(char);
        // A missing mapping or zero width means the glyph is not in the embedded subset.
        if (code === undefined || (char !== ' ' && info.width(code) <= 0)) return null;
        if (twoByte) bytes.push((code >> 8) & 255, code & 255);
        else if (code > 255) return null;
        else bytes.push(code);
      }
      return Uint8Array.from(bytes);
    },
    widthOf(text, size) {
      let total = 0;
      for (const char of text) {
        const code = lookup(char);
        total += code === undefined ? 500 : info.width(code);
      }
      return (total / 1000) * size;
    },
  };
}

/** The reusable font behind a page font resource name (from the removal report). */
export function reusableFontByKey(page: PDFPage, key: string): ReusableFont | null {
  const dict = fontDictFor(page, key);
  return dict ? buildReusable(page.doc, key, dict) : null;
}

/** Find a page font by its PostScript name (e.g. "ABCDEF+Calibri-Bold"). */
export function reusableFontByName(page: PDFPage, baseFont: string): ReusableFont | null {
  const fonts = page.node.Resources()?.lookup(PDFName.of('Font'));
  if (!(fonts instanceof PDFDict)) return null;
  for (const [name, value] of fonts.entries()) {
    const dict = value instanceof PDFRef ? page.doc.context.lookup(value) : value;
    if (!(dict instanceof PDFDict)) continue;
    const base = dict.lookup(PDFName.of('BaseFont'));
    if (base instanceof PDFName && base.decodeText() === baseFont) return buildReusable(page.doc, name.decodeText(), dict);
  }
  // pdf.js may report the name without the subset tag ("ABCDEF+"): match loosely when unique.
  const plain = baseFont.replace(/^[A-Z]{6}\+/, '');
  const candidates: Array<[string, PDFDict]> = [];
  for (const [name, value] of fonts.entries()) {
    const dict = value instanceof PDFRef ? page.doc.context.lookup(value) : value;
    if (!(dict instanceof PDFDict)) continue;
    const base = dict.lookup(PDFName.of('BaseFont'));
    if (base instanceof PDFName && base.decodeText().replace(/^[A-Z]{6}\+/, '') === plain) candidates.push([name.decodeText(), dict]);
  }
  return candidates.length === 1 ? buildReusable(page.doc, candidates[0][0], candidates[0][1]) : null;
}

