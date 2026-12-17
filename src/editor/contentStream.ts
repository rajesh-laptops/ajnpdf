/**
 * True text removal for the PDF editor.
 *
 * Covering old text with a white box only hides it: the words stay in the file
 * and come back when someone copies, searches or extracts the text. This module
 * reads a page's content stream, follows the text state (fonts, sizes, spacing,
 * matrices) and deletes the glyphs that sit inside the edited areas. Each removed
 * glyph is replaced by an equal TJ offset, so the text that remains keeps its
 * exact position.
 *
 * Everything runs in the browser on pdf-lib objects. Anything we cannot measure
 * safely (Type3 fonts, non-Identity CMaps, text inside form XObjects) is left
 * untouched and reported, so the caller can keep its visual cover there.
 */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  StandardFontEmbedder,
  StandardFonts,
  decodePDFRawStream,
  type PDFDocument,
  type PDFPage,
} from 'pdf-lib';

export interface RemovalBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RemovalReport {
  /** Glyphs removed per box (same order as the input boxes). */
  removed: number[];
  /** Glyphs found inside a box that could not be removed safely. */
  blocked: number[];
  /** Page font resource (and effective size) found under each box, if any. */
  fonts: Array<{ key: string; size: number } | null>;
  /** True when the page draws form XObjects with text we could not safely edit. */
  formsHaveText: boolean;
  /** True when the content stream was rewritten. */
  changed: boolean;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const mul = (m1: Matrix, m2: Matrix): Matrix => [
  m1[0] * m2[0] + m1[1] * m2[2],
  m1[0] * m2[1] + m1[1] * m2[3],
  m1[2] * m2[0] + m1[3] * m2[2],
  m1[2] * m2[1] + m1[3] * m2[3],
  m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
  m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
];
const apply = (x: number, y: number, m: Matrix): [number, number] => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

type Value =
  | { t: 'num'; v: number }
  | { t: 'str'; bytes: Uint8Array }
  | { t: 'name'; v: string }
  | { t: 'arr'; items: Value[] }
  | { t: 'other' };

interface Op {
  op: string;
  operands: Value[];
  start: number;
  end: number;
}

const isWhite = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c: number) =>
  c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;
const hexVal = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);

class Lexer {
  pos = 0;
  constructor(private readonly src: Uint8Array) {}

  private skip() {
    const s = this.src;
    while (this.pos < s.length) {
      const c = s[this.pos];
      if (isWhite(c)) this.pos += 1;
      else if (c === 0x25) {
        while (this.pos < s.length && s[this.pos] !== 10 && s[this.pos] !== 13) this.pos += 1;
      } else break;
    }
  }

  /** Returns the next token: a value, an array/dict marker, a keyword, or null at the end. */
  next(): { kind: 'value'; value: Value; start: number } | { kind: 'kw'; v: string; start: number } | { kind: 'mark'; v: string; start: number } | null {
    this.skip();
    const s = this.src;
    if (this.pos >= s.length) return null;
    const start = this.pos;
    const c = s[this.pos];
    if (c === 0x28) return { kind: 'value', value: { t: 'str', bytes: this.literal() }, start };
    if (c === 0x3c) {
      if (s[this.pos + 1] === 0x3c) {
        this.pos += 2;
        return { kind: 'mark', v: '<<', start };
      }
      return { kind: 'value', value: { t: 'str', bytes: this.hex() }, start };
    }
    if (c === 0x3e && s[this.pos + 1] === 0x3e) {
      this.pos += 2;
      return { kind: 'mark', v: '>>', start };
    }
    if (c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) {
      this.pos += 1;
      return { kind: 'mark', v: String.fromCharCode(c), start };
    }
    if (c === 0x2f) {
      this.pos += 1;
      const begin = this.pos;
      while (this.pos < s.length && !isWhite(s[this.pos]) && !isDelim(s[this.pos])) this.pos += 1;
      let name = '';
      for (let i = begin; i < this.pos; i += 1) name += String.fromCharCode(s[i]);
      name = name.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
      return { kind: 'value', value: { t: 'name', v: name }, start };
    }
    // number or keyword
    const begin = this.pos;
    while (this.pos < s.length && !isWhite(s[this.pos]) && !isDelim(s[this.pos])) this.pos += 1;
    if (this.pos === begin) {
      // stray delimiter such as ')' or '>': consume it so we always make progress
      this.pos += 1;
      return { kind: 'kw', v: String.fromCharCode(c), start };
    }
    let word = '';
    for (let i = begin; i < this.pos; i += 1) word += String.fromCharCode(s[i]);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { kind: 'value', value: { t: 'num', v: Number(word) }, start };
    if (word === 'true' || word === 'false' || word === 'null') return { kind: 'value', value: { t: 'other' }, start };
    return { kind: 'kw', v: word, start };
  }

  private literal(): Uint8Array {
    const s = this.src;
    const out: number[] = [];
    this.pos += 1;
    let depth = 1;
    while (this.pos < s.length) {
      const c = s[this.pos];
      if (c === 0x5c) {
        const n = s[this.pos + 1];
        this.pos += 2;
        if (n === 0x6e) out.push(10);
        else if (n === 0x72) out.push(13);
        else if (n === 0x74) out.push(9);
        else if (n === 0x62) out.push(8);
        else if (n === 0x66) out.push(12);
        else if (n === 0x0d) {
          if (s[this.pos] === 0x0a) this.pos += 1;
        } else if (n === 0x0a) {
          /* line continuation */
        } else if (n >= 0x30 && n <= 0x37) {
          let v = n - 0x30;
          for (let k = 0; k < 2 && s[this.pos] >= 0x30 && s[this.pos] <= 0x37; k += 1) {
            v = v * 8 + (s[this.pos] - 0x30);
            this.pos += 1;
          }
          out.push(v & 0xff);
        } else if (n !== undefined) out.push(n);
        continue;
      }
      if (c === 0x28) depth += 1;
      if (c === 0x29) {
        depth -= 1;
        if (depth === 0) {
          this.pos += 1;
          break;
        }
      }
      out.push(c);
      this.pos += 1;
    }
    return Uint8Array.from(out);
  }

  private hex(): Uint8Array {
    const s = this.src;
    this.pos += 1;
    const digits: number[] = [];
    while (this.pos < s.length && s[this.pos] !== 0x3e) {
      const v = hexVal(s[this.pos]);
      if (v >= 0) digits.push(v);
      this.pos += 1;
    }
    this.pos += 1;
    if (digits.length % 2) digits.push(0);
    const out = new Uint8Array(digits.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = digits[i * 2] * 16 + digits[i * 2 + 1];
    return out;
  }

  /** After the ID keyword of an inline image, skip the binary data up to EI. */
  skipInlineImage() {
    const s = this.src;
    this.pos += 1; // single whitespace after ID
    while (this.pos < s.length) {
      if (
        s[this.pos] === 0x45 &&
        s[this.pos + 1] === 0x49 &&
        (this.pos === 0 || isWhite(s[this.pos - 1])) &&
        (this.pos + 2 >= s.length || isWhite(s[this.pos + 2]) || isDelim(s[this.pos + 2]))
      ) {
        this.pos += 2;
        return;
      }
      this.pos += 1;
    }
  }
}

function parseOps(src: Uint8Array): Op[] {
  const lexer = new Lexer(src);
  const ops: Op[] = [];
  let operands: Value[] = [];
  let firstStart = -1;
  const stack: Value[][] = [];
  let dictDepth = 0;
  for (;;) {
    const tok = lexer.next();
    if (!tok) break;
    if (firstStart < 0) firstStart = tok.start;
    if (tok.kind === 'mark') {
      if (tok.v === '[') stack.push([]);
      else if (tok.v === ']') {
        const items = stack.pop() ?? [];
        const target = stack.length ? stack[stack.length - 1] : operands;
        target.push({ t: 'arr', items });
      } else if (tok.v === '<<') dictDepth += 1;
      else if (tok.v === '>>') {
        dictDepth = Math.max(0, dictDepth - 1);
        if (dictDepth === 0 && !stack.length) operands.push({ t: 'other' });
      }
      continue;
    }
    if (tok.kind === 'value') {
      if (dictDepth > 0) continue;
      (stack.length ? stack[stack.length - 1] : operands).push(tok.value);
      continue;
    }
    if (dictDepth > 0 || stack.length) continue; // keywords inside dicts/arrays are not operators
    if (tok.v === 'BI') {
      // inline image: skip key/value pairs up to ID, then the binary data up to EI
      for (;;) {
        const inner = lexer.next();
        if (!inner) break;
        if (inner.kind === 'kw' && inner.v === 'ID') {
          lexer.skipInlineImage();
          break;
        }
      }
      ops.push({ op: 'BI', operands: [], start: firstStart, end: lexer.pos });
    } else {
      ops.push({ op: tok.v, operands, start: firstStart, end: lexer.pos });
    }
    operands = [];
    firstStart = -1;
  }
  return ops;
}

/* ------------------------------------------------------------------ */
/* Fonts                                                               */
/* ------------------------------------------------------------------ */

export interface FontInfo {
  supported: boolean;
  twoByte: boolean;
  width: (code: number) => number; // glyph units (1/1000 em)
}

const WIN_ANSI_HIGH: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
  0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
  0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

function standardFontFor(baseFont: string): StandardFonts | null {
  const name = baseFont.replace(/^[A-Z]{6}\+/, '').replace(/[\s_-]/g, '').toLowerCase();
  const bold = /bold|black|heavy|semibold|demi/.test(name);
  const italic = /italic|oblique/.test(name);
  if (/^(helvetica|arial)/.test(name)) {
    if (bold && italic) return StandardFonts.HelveticaBoldOblique;
    if (bold) return StandardFonts.HelveticaBold;
    if (italic) return StandardFonts.HelveticaOblique;
    return StandardFonts.Helvetica;
  }
  if (/^times/.test(name)) {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (/^courier/.test(name)) {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (/^symbol/.test(name)) return StandardFonts.Symbol;
  if (/^zapfdingbats/.test(name)) return StandardFonts.ZapfDingbats;
  return null;
}

const numberOf = (doc: PDFDocument, obj: unknown): number | undefined => {
  const value = obj instanceof PDFRef ? doc.context.lookup(obj) : obj;
  return value instanceof PDFNumber ? value.asNumber() : undefined;
};

export function readFont(doc: PDFDocument, fontDict: PDFDict): FontInfo {
  const unsupported: FontInfo = { supported: false, twoByte: false, width: () => 500 };
  const subtype = fontDict.lookup(PDFName.of('Subtype'));
  const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';
  if (subtypeName === 'Type3') return unsupported;

  if (subtypeName === 'Type0') {
    const encoding = fontDict.lookup(PDFName.of('Encoding'));
    if (!(encoding instanceof PDFName) || encoding.decodeText() !== 'Identity-H') return { ...unsupported, twoByte: true };
    const descendants = fontDict.lookup(PDFName.of('DescendantFonts'));
    const cid = descendants instanceof PDFArray ? descendants.lookup(0) : undefined;
    if (!(cid instanceof PDFDict)) return { ...unsupported, twoByte: true };
    const dw = numberOf(doc, cid.get(PDFName.of('DW'))) ?? 1000;
    const widths = new Map<number, number>();
    const w = cid.lookup(PDFName.of('W'));
    if (w instanceof PDFArray) {
      let i = 0;
      while (i < w.size()) {
        const first = numberOf(doc, w.get(i));
        const second = w.lookup(i + 1);
        if (first === undefined) break;
        if (second instanceof PDFArray) {
          for (let k = 0; k < second.size(); k += 1) {
            const value = numberOf(doc, second.get(k));
            if (value !== undefined) widths.set(first + k, value);
          }
          i += 2;
        } else {
          const last = numberOf(doc, w.get(i + 1));
          const value = numberOf(doc, w.get(i + 2));
          if (last === undefined || value === undefined) break;
          for (let code = first; code <= last && code - first < 65536; code += 1) widths.set(code, value);
          i += 3;
        }
      }
    }
    return { supported: true, twoByte: true, width: (code) => widths.get(code) ?? dw };
  }

  // Simple fonts: Type1, TrueType, MMType1
  const firstChar = numberOf(doc, fontDict.get(PDFName.of('FirstChar'))) ?? 0;
  const widthsArray = fontDict.lookup(PDFName.of('Widths'));
  const descriptor = fontDict.lookup(PDFName.of('FontDescriptor'));
  const missing = descriptor instanceof PDFDict ? numberOf(doc, descriptor.get(PDFName.of('MissingWidth'))) ?? 0 : 0;
  if (widthsArray instanceof PDFArray && widthsArray.size() > 0) {
    const table: number[] = [];
    for (let i = 0; i < widthsArray.size(); i += 1) table.push(numberOf(doc, widthsArray.get(i)) ?? missing);
    return {
      supported: true,
      twoByte: false,
      width: (code) => {
        const index = code - firstChar;
        return index >= 0 && index < table.length ? table[index] : missing;
      },
    };
  }
  const base = fontDict.lookup(PDFName.of('BaseFont'));
  const standard = base instanceof PDFName ? standardFontFor(base.decodeText()) : null;
  if (!standard) return unsupported;
  const embedder = StandardFontEmbedder.for(standard as unknown as Parameters<typeof StandardFontEmbedder.for>[0]);
  const cache = new Map<number, number>();
  return {
    supported: true,
    twoByte: false,
    width: (code) => {
      const cached = cache.get(code);
      if (cached !== undefined) return cached;
      const unicode = WIN_ANSI_HIGH[code] ?? code;
      let value = standard === StandardFonts.Courier || standard.startsWith('Courier') ? 600 : 500;
      try {
        value = embedder.widthOfTextAtSize(String.fromCharCode(unicode), 1000);
      } catch {
        /* glyph not in the standard font: keep the estimate */
      }
      cache.set(code, value);
      return value;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Stream helpers                                                      */
/* ------------------------------------------------------------------ */

export function streamBytes(stream: PDFStream): Uint8Array {
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  const maybe = stream as unknown as { getUnencodedContents?: () => Uint8Array; getContents: () => Uint8Array };
  return maybe.getUnencodedContents ? maybe.getUnencodedContents() : maybe.getContents();
}

function pageContentBytes(page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents();
  if (!contents) return null;
  const parts: Uint8Array[] = [];
  if (contents instanceof PDFStream) parts.push(streamBytes(contents));
  else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i += 1) {
      const item = contents.lookup(i);
      if (item instanceof PDFStream) parts.push(streamBytes(item));
    }
  } else return null;
  const total = parts.reduce((sum, p) => sum + p.length + 1, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
    out[offset] = 10;
    offset += 1;
  }
  return out;
}

const fmt = (n: number) => {
  if (!Number.isFinite(n)) return '0';
  const fixed = n.toFixed(3);
  return fixed.replace(/\.?0+$/, '') || '0';
};
const hexOf = (bytes: Uint8Array) => {
  let out = '<';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return `${out}>`;
};
const encodeAscii = (text: string) => {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff;
  return out;
};

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */

interface TextState {
  ctm: Matrix;
  tc: number;
  tw: number;
  th: number;
  tl: number;
  rise: number;
  fontName: string;
  fontSize: number;
}

/**
 * Remove every glyph whose centre falls inside one of `boxes` (PDF user space)
 * from the page's content stream and from form XObjects it draws (once each).
 * Returns per-box counts plus the original font that sat under each box, so the
 * caller can drop visual covers and reuse the font for the replacement text.
 */
export function removeTextInBoxes(page: PDFPage, boxes: RemovalBox[], tolerance = 0.6): RemovalReport {
  const report: RemovalReport = {
    removed: boxes.map(() => 0),
    blocked: boxes.map(() => 0),
    fonts: boxes.map(() => null),
    formsHaveText: false,
    changed: false,
  };
  if (!boxes.length) return report;
  const src = pageContentBytes(page);
  if (!src) return report;
  const doc = page.doc;
  const fontVotes = boxes.map(() => new Map<string, { count: number; size: number }>());
  const resources = page.node.Resources();
  const out = processStream(doc, src, resources ?? null, [...IDENTITY], boxes, tolerance, report, fontVotes, 0, true);
  if (out) {
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out)));
    report.changed = true;
  }
  fontVotes.forEach((votes, index) => {
    let best: { key: string; count: number; size: number } | null = null;
    for (const [key, vote] of votes) if (!best || vote.count > best.count) best = { key, ...vote };
    if (best) report.fonts[index] = { key: best.key, size: best.size };
  });
  return report;
}

function formXObjectsWithText(doc: PDFDocument, resources: PDFDict | null): Map<string, PDFStream> {
  const found = new Map<string, PDFStream>();
  const xobjects = resources?.lookup(PDFName.of('XObject'));
  if (!(xobjects instanceof PDFDict)) return found;
  for (const [name, value] of xobjects.entries()) {
    const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (!(stream instanceof PDFStream)) continue;
    const subtype = stream.dict.lookup(PDFName.of('Subtype'));
    if (subtype instanceof PDFName && subtype.decodeText() === 'Form') found.set(name.decodeText(), stream);
  }
  return found;
}

const containsTextOps = (bytes: Uint8Array) => {
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    if (bytes[i] === 0x42 && bytes[i + 1] === 0x54 && (i === 0 || isWhite(bytes[i - 1]) || isDelim(bytes[i - 1])) && (i + 2 >= bytes.length || isWhite(bytes[i + 2]))) return true;
  }
  return false;
};

/** Rewrite one content stream; returns new bytes when something was removed, else null. */
function processStream(
  doc: PDFDocument,
  src: Uint8Array,
  resources: PDFDict | null,
  baseCtm: Matrix,
  boxes: RemovalBox[],
  tolerance: number,
  report: RemovalReport,
  fontVotes: Array<Map<string, { count: number; size: number }>>,
  depth: number,
  isPage: boolean
): Uint8Array | null {
  const fontsDict = resources?.lookup(PDFName.of('Font'));
  const fontCache = new Map<string, FontInfo>();
  const fontFor = (name: string): FontInfo => {
    const cached = fontCache.get(name);
    if (cached) return cached;
    let info: FontInfo = { supported: false, twoByte: false, width: () => 500 };
    if (fontsDict instanceof PDFDict) {
      const dict = fontsDict.lookup(PDFName.of(name));
      if (dict instanceof PDFDict) {
        try {
          info = readFont(doc, dict);
        } catch {
          /* keep unsupported */
        }
      }
    }
    fontCache.set(name, info);
    return info;
  };

  const boxIndexAt = (x: number, y: number) => {
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i];
      if (x >= b.x - tolerance && x <= b.x + b.width + tolerance && y >= b.y - tolerance && y <= b.y + b.height + tolerance) return i;
    }
    return -1;
  };

  const ops = parseOps(src);
  // Forms drawn exactly once can be edited safely; forms reused several times are left alone.
  const forms = formXObjectsWithText(doc, resources);
  const formUses = new Map<string, number>();
  for (const op of ops) if (op.op === 'Do' && op.operands[0]?.t === 'name') formUses.set(op.operands[0].v, (formUses.get(op.operands[0].v) ?? 0) + 1);

  let state: TextState = { ctm: [...baseCtm] as Matrix, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, fontName: '', fontSize: 0 };
  const stack: TextState[] = [];
  let tm: Matrix = [...IDENTITY];
  let tlm: Matrix = [...IDENTITY];
  const replacements = new Map<number, string>();

  const num = (v: Value | undefined) => (v && v.t === 'num' ? v.v : 0);
  const translateTm = (tx: number) => {
    tm = mul([1, 0, 0, 1, tx, 0], tm);
  };

  const show = (elements: Value[]): string | null => {
    const font = fontFor(state.fontName);
    const fs = state.fontSize;
    const items: string[] = [];
    let pendingNumber = 0;
    let keptRun: number[] = [];
    let removedAny = false;
    let blockedAny = false;
    const flushRun = () => {
      if (keptRun.length) {
        if (pendingNumber) items.push(fmt(pendingNumber));
        pendingNumber = 0;
        items.push(hexOf(Uint8Array.from(keptRun)));
        keptRun = [];
      }
    };
    for (const element of elements) {
      if (element.t === 'num') {
        flushRun();
        pendingNumber += element.v;
        translateTm((-element.v / 1000) * fs * state.th);
        continue;
      }
      if (element.t !== 'str') continue;
      const bytes = element.bytes;
      const step = font.twoByte ? 2 : 1;
      for (let i = 0; i + step - 1 < bytes.length; i += step) {
        const code = font.twoByte ? bytes[i] * 256 + bytes[i + 1] : bytes[i];
        const w0 = font.width(code);
        const isSpace = !font.twoByte && code === 32;
        const advance = ((w0 / 1000) * fs + state.tc + (isSpace ? state.tw : 0)) * state.th;
        const glyphMatrix = mul(tm, state.ctm);
        const [cx, cy] = apply(((w0 / 1000) * fs * state.th) / 2, state.rise + fs * 0.3, glyphMatrix);
        const hit = boxIndexAt(cx, cy);
        if (hit >= 0 && font.supported && fs !== 0) {
          report.removed[hit] += 1;
          removedAny = true;
          flushRun();
          pendingNumber += -(w0 + ((state.tc + (isSpace ? state.tw : 0)) * 1000) / fs);
          if (isPage && code !== 32) {
            // Remember which page font (and effective size) the edited text used.
            const size = Math.abs(fs) * Math.hypot(glyphMatrix[2], glyphMatrix[3]);
            const vote = fontVotes[hit].get(state.fontName) ?? { count: 0, size };
            vote.count += 1;
            fontVotes[hit].set(state.fontName, vote);
          }
        } else {
          if (hit >= 0 && !font.supported && code !== 32) {
            report.blocked[hit] += 1;
            blockedAny = true;
          }
          if (font.twoByte) keptRun.push(bytes[i], bytes[i + 1]);
          else keptRun.push(bytes[i]);
        }
        translateTm(advance);
      }
    }
    flushRun();
    if (!removedAny || blockedAny) return null;
    if (pendingNumber) items.push(fmt(pendingNumber));
    return `[${items.join(' ')}] TJ`;
  };

  for (let index = 0; index < ops.length; index += 1) {
    const { op, operands } = ops[index];
    switch (op) {
      case 'q':
        stack.push({ ...state, ctm: [...state.ctm] as Matrix });
        break;
      case 'Q':
        state = stack.pop() ?? state;
        break;
      case 'cm':
        if (operands.length === 6) state.ctm = mul(operands.map(num) as Matrix, state.ctm);
        break;
      case 'BT':
        tm = [...IDENTITY];
        tlm = [...IDENTITY];
        break;
      case 'Tc':
        state.tc = num(operands[0]);
        break;
      case 'Tw':
        state.tw = num(operands[0]);
        break;
      case 'Tz':
        state.th = num(operands[0]) / 100;
        break;
      case 'TL':
        state.tl = num(operands[0]);
        break;
      case 'Ts':
        state.rise = num(operands[0]);
        break;
      case 'Tf':
        state.fontName = operands[0]?.t === 'name' ? operands[0].v : '';
        state.fontSize = num(operands[1]);
        break;
      case 'Td':
        tlm = mul([1, 0, 0, 1, num(operands[0]), num(operands[1])], tlm);
        tm = [...tlm];
        break;
      case 'TD':
        state.tl = -num(operands[1]);
        tlm = mul([1, 0, 0, 1, num(operands[0]), num(operands[1])], tlm);
        tm = [...tlm];
        break;
      case 'Tm':
        if (operands.length === 6) {
          tlm = operands.map(num) as Matrix;
          tm = [...tlm];
        }
        break;
      case 'T*':
        tlm = mul([1, 0, 0, 1, 0, -state.tl], tlm);
        tm = [...tlm];
        break;
      case 'Tj': {
        const out = show(operands.slice(-1));
        if (out) replacements.set(index, out);
        break;
      }
      case 'TJ': {
        const arr = operands[operands.length - 1];
        const out = show(arr && arr.t === 'arr' ? arr.items : []);
        if (out) replacements.set(index, out);
        break;
      }
      case "'": {
        tlm = mul([1, 0, 0, 1, 0, -state.tl], tlm);
        tm = [...tlm];
        const out = show(operands.slice(-1));
        if (out) replacements.set(index, `T* ${out}`);
        break;
      }
      case '"': {
        state.tw = num(operands[0]);
        state.tc = num(operands[1]);
        tlm = mul([1, 0, 0, 1, 0, -state.tl], tlm);
        tm = [...tlm];
        const out = show(operands.slice(-1));
        if (out) replacements.set(index, `${fmt(state.tw)} Tw ${fmt(state.tc)} Tc T* ${out}`);
        break;
      }
      case 'Do': {
        const name = operands[0]?.t === 'name' ? operands[0].v : '';
        const form = forms.get(name);
        if (!form) break;
        let bytes: Uint8Array;
        try {
          bytes = streamBytes(form);
        } catch {
          report.formsHaveText = true;
          break;
        }
        const hasText = containsTextOps(bytes);
        const hasForms = /\bDo\b/.test(new TextDecoder('latin1').decode(bytes));
        if (!hasText && !hasForms) break;
        if ((formUses.get(name) ?? 0) > 1 || depth >= 4) {
          if (hasText || hasForms) report.formsHaveText = true;
          break;
        }
        const matrixArr = form.dict.lookup(PDFName.of('Matrix'));
        const formMatrix: Matrix = matrixArr instanceof PDFArray && matrixArr.size() === 6
          ? (Array.from({ length: 6 }, (_, i) => numberOf(doc, matrixArr.get(i)) ?? 0) as Matrix)
          : [...IDENTITY];
        const formResources = form.dict.lookup(PDFName.of('Resources'));
        const rewritten = processStream(doc, bytes, formResources instanceof PDFDict ? formResources : resources, mul(formMatrix, state.ctm), boxes, tolerance, report, fontVotes, depth + 1, false);
        if (rewritten) {
          // Replace the form's content, keeping its dictionary (BBox, Matrix, Resources…).
          const dict = form.dict.clone(doc.context);
          for (const key of ['Filter', 'DecodeParms', 'Length']) dict.delete(PDFName.of(key));
          const replacement = doc.context.flateStream(rewritten, Object.fromEntries(Array.from(dict.entries()).map(([k, v]) => [k.decodeText(), v])) as never);
          const xobjects = resources?.lookup(PDFName.of('XObject'));
          if (xobjects instanceof PDFDict) xobjects.set(PDFName.of(name), doc.context.register(replacement));
          report.changed = true;
        }
        break;
      }
      default:
        break;
    }
  }

  if (!replacements.size) return null;

  // Rebuild the stream: untouched byte ranges are copied as they are.
  const pieces: Uint8Array[] = [];
  let cursor = 0;
  for (const [index, text] of replacements) {
    const op = ops[index];
    pieces.push(src.subarray(cursor, op.start));
    pieces.push(encodeAscii(`${text}\n`));
    cursor = op.end;
  }
  pieces.push(src.subarray(cursor));
  const total = pieces.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}
