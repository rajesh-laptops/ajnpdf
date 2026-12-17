/**
 * Word (.docx) editor. The document XML is edited in place: text, run
 * formatting, paragraph alignment and styles, images and headers/footers.
 * Everything else in the file (sections, fields, comments, charts…) is written
 * back exactly as it was.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type JSZip from 'jszip';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ImagePlus, Italic, Pilcrow, Plus, Strikethrough, Trash2, Underline } from 'lucide-react';
import { downloadBlob } from '../utils/pdfEngine';
import { ColorPicker, FontSelect, SizeSelect } from '../editor/ui';
import { ensureFontLoaded } from '../editor/fonts';
import { Divider, IconButton, OfficeShell } from './OfficeShell';
import {
  MIME,
  W_PPR_ORDER,
  W_RPR_ORDER,
  ensureOrdered,
  imageAs,
  isHex,
  kid,
  kids,
  mediaUrl,
  openPackage,
  outputName,
  readRels,
  readXml,
  releaseMediaUrls,
  twipsToPx,
  writeXml,
} from './common';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

interface Part {
  path: string;
  doc: Document;
}

interface RunStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color?: string;
  size?: number; // pt
  font?: string;
  highlight?: string;
  vertAlign?: string;
  caps: boolean;
}

interface ParaStyle {
  align?: string;
  before?: number;
  after?: number;
  line?: number;
  indentLeft?: number;
  firstLine?: number;
  numId?: string;
  ilvl?: number;
}

const HIGHLIGHTS: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
};

const on = (el: Element | null) => {
  if (!el) return undefined;
  const value = el.getAttributeNS(W, 'val') ?? el.getAttribute('w:val');
  return value === null || !['0', 'false', 'off'].includes(value);
};
const val = (el: Element | null) => (el ? el.getAttributeNS(W, 'val') ?? el.getAttribute('w:val') : null);
const attr = (el: Element | null, name: string) => (el ? el.getAttributeNS(W, name) ?? el.getAttribute(`w:${name}`) : null);
const setAttr = (el: Element, name: string, value: string) => el.setAttributeNS(W, `w:${name}`, value);

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

class Styles {
  private readonly byId = new Map<string, Element>();
  private readonly defaults: { rPr: Element | null; pPr: Element | null };
  readonly headings: Array<{ id: string; name: string }> = [];
  constructor(stylesDoc: Document | null, private readonly theme: { major?: string; minor?: string }) {
    const root = stylesDoc?.documentElement ?? null;
    const docDefaults = kid(root, 'w:docDefaults');
    this.defaults = { rPr: kid(kid(docDefaults, 'w:rPrDefault'), 'w:rPr'), pPr: kid(kid(docDefaults, 'w:pPrDefault'), 'w:pPr') };
    for (const style of kids(root, 'w:style')) {
      const id = attr(style, 'styleId');
      if (id) this.byId.set(id, style);
      const name = val(kid(style, 'w:name')) ?? id ?? '';
      if (attr(style, 'type') === 'paragraph' && id && /^(normal|title|subtitle|heading [1-4]|quote)$/i.test(name)) this.headings.push({ id, name: name.replace(/^heading/i, 'Heading') });
    }
  }
  chain(id: string | null | undefined): Element[] {
    const out: Element[] = [];
    let current = id ? this.byId.get(id) : undefined;
    let guard = 0;
    while (current && guard++ < 20) {
      out.unshift(current);
      const based = val(kid(current, 'w:basedOn'));
      current = based ? this.byId.get(based) : undefined;
    }
    return out;
  }
  defaultParagraphStyleId(): string | null {
    for (const [id, style] of this.byId) if (attr(style, 'type') === 'paragraph' && attr(style, 'default') === '1') return id;
    return this.byId.has('Normal') ? 'Normal' : null;
  }
  runStyle(rPrs: Array<Element | null>): RunStyle {
    const out: RunStyle = { bold: false, italic: false, underline: false, strike: false, caps: false };
    for (const rPr of [this.defaults.rPr, ...rPrs]) {
      if (!rPr) continue;
      const b = on(kid(rPr, 'w:b'));
      if (b !== undefined) out.bold = b;
      const i = on(kid(rPr, 'w:i'));
      if (i !== undefined) out.italic = i;
      const u = kid(rPr, 'w:u');
      if (u) out.underline = val(u) !== 'none';
      const s = on(kid(rPr, 'w:strike'));
      if (s !== undefined) out.strike = s;
      const caps = on(kid(rPr, 'w:caps'));
      if (caps !== undefined) out.caps = caps;
      const color = val(kid(rPr, 'w:color'));
      if (isHex(color)) out.color = `#${color}`;
      const sz = Number(val(kid(rPr, 'w:sz')));
      if (sz) out.size = sz / 2;
      const fonts = kid(rPr, 'w:rFonts');
      if (fonts) {
        const named = attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi');
        const themed = attr(fonts, 'asciiTheme') ?? attr(fonts, 'hAnsiTheme');
        if (named) out.font = named;
        else if (themed) out.font = themed.startsWith('major') ? this.theme.major : this.theme.minor;
      }
      const highlight = val(kid(rPr, 'w:highlight'));
      if (highlight && HIGHLIGHTS[highlight]) out.highlight = HIGHLIGHTS[highlight];
      const shd = attr(kid(rPr, 'w:shd'), 'fill');
      if (isHex(shd)) out.highlight = `#${shd}`;
      const vert = val(kid(rPr, 'w:vertAlign'));
      if (vert) out.vertAlign = vert;
    }
    if (!out.font) out.font = this.theme.minor;
    return out;
  }
  paraStyle(pPr: Element | null): ParaStyle {
    const out: ParaStyle = {};
    const styleId = val(kid(pPr, 'w:pStyle')) ?? this.defaultParagraphStyleId();
    const sources = [this.defaults.pPr, ...this.chain(styleId).map((s) => kid(s, 'w:pPr')), pPr];
    for (const src of sources) {
      if (!src) continue;
      const jc = val(kid(src, 'w:jc'));
      if (jc) out.align = jc;
      const spacing = kid(src, 'w:spacing');
      if (spacing) {
        const before = attr(spacing, 'before');
        const after = attr(spacing, 'after');
        const line = attr(spacing, 'line');
        if (before !== null) out.before = Number(before);
        if (after !== null) out.after = Number(after);
        if (line !== null && (attr(spacing, 'lineRule') ?? 'auto') === 'auto') out.line = Number(line) / 240;
      }
      const ind = kid(src, 'w:ind');
      if (ind) {
        const left = attr(ind, 'left') ?? attr(ind, 'start');
        if (left !== null) out.indentLeft = Number(left);
        const first = attr(ind, 'firstLine');
        const hanging = attr(ind, 'hanging');
        if (first !== null) out.firstLine = Number(first);
        if (hanging !== null) out.firstLine = -Number(hanging);
      }
      const numPr = kid(src, 'w:numPr');
      if (numPr) {
        out.numId = val(kid(numPr, 'w:numId')) ?? out.numId;
        out.ilvl = Number(val(kid(numPr, 'w:ilvl')) ?? 0);
      }
    }
    return out;
  }
  paragraphRunProps(pPr: Element | null): Element[] {
    const styleId = val(kid(pPr, 'w:pStyle')) ?? this.defaultParagraphStyleId();
    return this.chain(styleId).map((s) => kid(s, 'w:rPr')).filter((x): x is Element => Boolean(x));
  }
  characterRunProps(rPr: Element | null): Element[] {
    const id = val(kid(rPr, 'w:rStyle'));
    return this.chain(id).map((s) => kid(s, 'w:rPr')).filter((x): x is Element => Boolean(x));
  }
}

class Numbering {
  private readonly nums = new Map<string, Map<number, { fmt: string; text: string; start: number }>>();
  private readonly counters = new Map<string, number[]>();
  constructor(doc: Document | null) {
    const root = doc?.documentElement;
    const abstract = new Map<string, Element>();
    for (const a of kids(root, 'w:abstractNum')) abstract.set(attr(a, 'abstractNumId') ?? '', a);
    for (const num of kids(root, 'w:num')) {
      const absId = val(kid(num, 'w:abstractNumId')) ?? '';
      const levels = new Map<number, { fmt: string; text: string; start: number }>();
      for (const lvl of kids(abstract.get(absId), 'w:lvl')) {
        levels.set(Number(attr(lvl, 'ilvl') ?? 0), { fmt: val(kid(lvl, 'w:numFmt')) ?? 'decimal', text: val(kid(lvl, 'w:lvlText')) ?? '%1.', start: Number(val(kid(lvl, 'w:start')) ?? 1) });
      }
      this.nums.set(attr(num, 'numId') ?? '', levels);
    }
  }
  reset() {
    this.counters.clear();
  }
  label(numId: string, ilvl: number): string {
    const levels = this.nums.get(numId);
    if (!levels || numId === '0') return '';
    const level = levels.get(ilvl) ?? { fmt: 'bullet', text: '•', start: 1 };
    const counts = this.counters.get(numId) ?? [];
    counts[ilvl] = (counts[ilvl] ?? (level.start - 1)) + 1;
    counts.length = ilvl + 1;
    this.counters.set(numId, counts);
    if (level.fmt === 'bullet') return /[]/.test(level.text) || !level.text.trim() ? '•' : level.text;
    return level.text.replace(/%(\d)/g, (_, n: string) => {
      const index = Number(n) - 1;
      const value = counts[index] ?? 1;
      const fmt = (levels.get(index)?.fmt ?? 'decimal');
      if (fmt === 'lowerLetter') return String.fromCharCode(96 + ((value - 1) % 26) + 1);
      if (fmt === 'upperLetter') return String.fromCharCode(64 + ((value - 1) % 26) + 1);
      if (fmt === 'lowerRoman' || fmt === 'upperRoman') {
        const roman = toRoman(value);
        return fmt === 'lowerRoman' ? roman.toLowerCase() : roman;
      }
      return String(value);
    });
  }
}

const toRoman = (n: number) => {
  const table: Array<[number, string]> = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [value, letters] of table) while (n >= value) { out += letters; n -= value; }
  return out;
};

/* ------------------------------------------------------------------ */
/* Run text model                                                      */
/* ------------------------------------------------------------------ */

const TEXT_TAGS = new Set(['w:t', 'w:tab', 'w:br', 'w:cr', 'w:noBreakHyphen', 'w:softHyphen']);

function runText(run: Element): string {
  let out = '';
  for (const child of Array.from(run.children)) {
    if (child.nodeName === 'w:t') out += child.textContent ?? '';
    else if (child.nodeName === 'w:tab') out += '\t';
    else if (child.nodeName === 'w:br' || child.nodeName === 'w:cr') out += attr(child, 'type') === 'page' ? '' : '\n';
    else if (child.nodeName === 'w:noBreakHyphen') out += '‑';
  }
  return out;
}

/** A run is text-editable when it holds only text-like content. */
const isTextRun = (run: Element) => Array.from(run.children).every((child) => child.nodeName === 'w:rPr' || TEXT_TAGS.has(child.nodeName) || child.nodeName === 'w:lastRenderedPageBreak');

function setRunText(run: Element, text: string) {
  for (const child of Array.from(run.children)) if (TEXT_TAGS.has(child.nodeName)) run.removeChild(child);
  const doc = run.ownerDocument;
  const parts = text.split(/(\t|\n)/);
  for (const part of parts) {
    if (!part) continue;
    if (part === '\t') run.appendChild(doc.createElementNS(W, 'w:tab'));
    else if (part === '\n') run.appendChild(doc.createElementNS(W, 'w:br'));
    else {
      const t = doc.createElementNS(W, 'w:t');
      t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
      t.textContent = part;
      run.appendChild(t);
    }
  }
}

/** Split a run at a text offset; returns the right-hand run (or null if nothing to split). */
function splitRun(run: Element, offset: number): Element | null {
  const text = runText(run);
  if (offset <= 0 || offset >= text.length) return null;
  const right = run.cloneNode(true) as Element;
  setRunText(run, text.slice(0, offset));
  setRunText(right, text.slice(offset));
  run.parentNode?.insertBefore(right, run.nextSibling);
  return right;
}

function rPrOf(run: Element): Element {
  const existing = kid(run, 'w:rPr');
  if (existing) return existing;
  const rPr = run.ownerDocument.createElementNS(W, 'w:rPr');
  run.insertBefore(rPr, run.firstChild);
  return rPr;
}
function pPrOf(p: Element): Element {
  const existing = kid(p, 'w:pPr');
  if (existing) return existing;
  const pPr = p.ownerDocument.createElementNS(W, 'w:pPr');
  p.insertBefore(pPr, p.firstChild);
  return pPr;
}

function setToggle(rPr: Element, name: string, value: boolean) {
  const el = ensureOrdered(rPr, name, W_RPR_ORDER);
  if (name === 'w:u') setAttr(el, 'val', value ? 'single' : 'none');
  else if (value) el.removeAttributeNS(W, 'val');
  else setAttr(el, 'val', '0');
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

interface Loaded {
  zip: JSZip;
  main: Part;
  headers: Part[];
  footers: Part[];
  styles: Styles;
  numbering: Numbering;
  images: Map<string, { path: string; url: string }>; // key: `${partPath}#${rId}`
  page: { width: number; margins: { top: number; right: number; bottom: number; left: number } };
  warnings: string[];
}

let runIds = new WeakMap<Element, number>();
let nextRunId = 1;
const keyOf = (el: Element) => {
  let id = runIds.get(el);
  if (!id) {
    id = nextRunId++;
    runIds.set(el, id);
  }
  return id;
};

export default function DocxEditor({ file, onClose }: { file: File; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Opening document…');
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [selection, setSelection] = useState<Element[]>([]);
  const [activePara, setActivePara] = useState<Element | null>(null);
  const [selectedImage, setSelectedImage] = useState<{ el: Element; key: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const history = useRef<string[][]>([]);
  const future = useRef<string[][]>([]);
  const [, setHistoryTick] = useState(0);
  const imageInput = useRef<HTMLInputElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const zip = await openPackage(file);
        const ct = await readXml(zip, '[Content_Types].xml');
        const mainOverride = Array.from(ct?.getElementsByTagName('Override') ?? []).find((o) => /wordprocessingml\.document\.main/.test(o.getAttribute('ContentType') ?? ''));
        const mainPath = (mainOverride?.getAttribute('PartName') ?? '/word/document.xml').replace(/^\//, '');
        const mainDoc = await readXml(zip, mainPath);
        if (!mainDoc) throw new Error('This file has no Word document inside.');
        const rels = await readRels(zip, mainPath);
        const theme = { major: undefined as string | undefined, minor: undefined as string | undefined };
        for (const rel of rels.values()) {
          if (rel.type.endsWith('/theme')) {
            const themeDoc = await readXml(zip, rel.target);
            const latin = (tag: string) => themeDoc?.getElementsByTagName(tag)[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') ?? undefined;
            theme.major = latin('a:majorFont');
            theme.minor = latin('a:minorFont');
          }
        }
        let styles: Document | null = null;
        let numbering: Document | null = null;
        for (const rel of rels.values()) {
          if (rel.type.endsWith('/styles')) styles = await readXml(zip, rel.target);
          if (rel.type.endsWith('/numbering')) numbering = await readXml(zip, rel.target);
        }
        const images = new Map<string, { path: string; url: string }>();
        const collectImages = async (partPath: string) => {
          const partRels = partPath === mainPath ? rels : await readRels(zip, partPath);
          for (const [id, rel] of partRels) {
            if (!rel.type.endsWith('/image') || rel.external) continue;
            const url = await mediaUrl(zip, rel.target);
            if (url) images.set(`${partPath}#${id}`, { path: rel.target, url });
          }
          return partRels;
        };
        await collectImages(mainPath);
        const body = kid(mainDoc.documentElement, 'w:body');
        const sectPr = kid(body, 'w:sectPr');
        const headers: Part[] = [];
        const footers: Part[] = [];
        for (const ref of [...kids(sectPr, 'w:headerReference'), ...kids(sectPr, 'w:footerReference')]) {
          if ((attr(ref, 'type') ?? 'default') !== 'default') continue;
          const rid = ref.getAttribute('r:id') ?? '';
          const rel = rels.get(rid);
          if (!rel) continue;
          const doc = await readXml(zip, rel.target);
          if (!doc) continue;
          await collectImages(rel.target);
          (ref.nodeName === 'w:headerReference' ? headers : footers).push({ path: rel.target, doc });
        }
        const pgSz = kid(sectPr, 'w:pgSz');
        const pgMar = kid(sectPr, 'w:pgMar');
        const tw = (name: string, fallback: number) => Number(attr(pgMar, name) ?? fallback);
        const warnings: string[] = [];
        const xml = new XMLSerializer().serializeToString(mainDoc);
        if (/<w:txbxContent/.test(xml)) warnings.push('Text boxes are kept but not editable here');
        if (/<c:chart|chart\+xml/.test(xml)) warnings.push('Charts are kept unchanged');
        if (/<m:oMath/.test(xml)) warnings.push('Equations are kept unchanged');
        if (/<w:ins |<w:del /.test(xml)) warnings.push('Tracked changes are kept; deleted text is hidden');
        if (zip.file('word/comments.xml')) warnings.push('Comments are kept unchanged');
        if (cancelled) return;
        runIds = new WeakMap();
        setLoaded({
          zip,
          main: { path: mainPath, doc: mainDoc },
          headers,
          footers,
          styles: new Styles(styles, theme),
          numbering: new Numbering(numbering),
          images,
          page: { width: Number(attr(pgSz, 'w') ?? 11906), margins: { top: tw('top', 1440), right: tw('right', 1440), bottom: tw('bottom', 1440), left: tw('left', 1440) } },
          warnings,
        });
        for (const font of [theme.minor, theme.major]) if (font) void ensureFontLoaded(font);
        setStatus('');
        setBusy(false);
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : 'This document could not be opened.');
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      releaseMediaUrls();
    };
  }, [file]);

  // Fit the page to narrow screens.
  useEffect(() => {
    if (!loaded) return;
    const width = twipsToPx(loaded.page.width);
    const available = (viewRef.current?.clientWidth ?? window.innerWidth) - 24;
    setZoom(Math.min(1, Math.max(0.35, available / width)));
  }, [loaded]);

  // ---------- history ----------
  const parts = useCallback(() => (loaded ? [loaded.main, ...loaded.headers, ...loaded.footers] : []), [loaded]);
  const snapshot = useCallback(() => parts().map((part) => new XMLSerializer().serializeToString(part.doc)), [parts]);
  const record = useCallback(() => {
    history.current = [...history.current.slice(-49), snapshot()];
    future.current = [];
    setHistoryTick((t) => t + 1);
    setDirty(true);
  }, [snapshot]);
  const restore = useCallback((states: string[]) => {
    parts().forEach((part, index) => {
      part.doc = new DOMParser().parseFromString(states[index], 'application/xml');
    });
    setSelection([]);
    setActivePara(null);
    setSelectedImage(null);
    setVersion((v) => v + 1);
  }, [parts]);
  const undo = useCallback(() => {
    const previous = history.current.pop();
    if (!previous) return;
    future.current.unshift(snapshot());
    restore(previous);
    setHistoryTick((t) => t + 1);
  }, [restore, snapshot]);
  const redo = useCallback(() => {
    const next = future.current.shift();
    if (!next) return;
    history.current.push(snapshot());
    restore(next);
    setHistoryTick((t) => t + 1);
  }, [restore, snapshot]);

  // ---------- selection helpers ----------
  /** Runs covered by the browser text selection, split so formatting hits exactly the selected text. */
  const selectedRuns = useCallback((): Element[] => {
    const sel = window.getSelection();
    const find = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-run-key]');
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const startSpan = find(range.startContainer);
      const endSpan = find(range.endContainer);
      const all = Array.from(viewRef.current?.querySelectorAll<HTMLElement>('[data-run-key]') ?? []);
      const startIndex = startSpan ? all.indexOf(startSpan) : -1;
      const endIndex = endSpan ? all.indexOf(endSpan) : -1;
      if (startIndex >= 0 && endIndex >= startIndex) {
        const runs = all.slice(startIndex, endIndex + 1).map((span) => runElements.current.get(Number(span.dataset.runKey))).filter((x): x is Element => Boolean(x));
        if (runs.length) {
          const textOffset = (span: HTMLElement, node: Node, offset: number) => {
            const r = document.createRange();
            r.selectNodeContents(span);
            r.setEnd(node, offset);
            return r.toString().length;
          };
          const startOffset = textOffset(startSpan!, range.startContainer, range.startOffset);
          const endOffset = textOffset(endSpan!, range.endContainer, range.endOffset);
          const last = runs[runs.length - 1];
          if (endOffset > 0) splitRun(last, endOffset);
          if (endOffset === 0 && runs.length > 1) runs.pop();
          const right = splitRun(runs[0], startOffset);
          if (right) runs[0] = right;
          return runs;
        }
      }
    }
    return selection;
  }, [selection]);

  const runElements = useRef(new Map<number, Element>());
  /** Run to put the caret in after the next render (new paragraphs). */
  const focusRun = useRef<Element | null>(null);
  // Typing: the state before the first keystroke becomes one undo step.
  const editStart = useRef<string[] | null>(null);
  const beginEdit = useCallback(() => { editStart.current = snapshot(); }, [snapshot]);
  const edited = useCallback(() => {
    if (editStart.current) {
      history.current = [...history.current.slice(-49), editStart.current];
      future.current = [];
      editStart.current = null;
      setHistoryTick((t) => t + 1);
    }
    setDirty(true);
  }, []);
  const paragraphsOfSelection = (): Element[] => {
    const set = new Set<Element>();
    for (const run of selection) {
      let node: Element | null = run;
      while (node && node.nodeName !== 'w:p') node = node.parentElement;
      if (node) set.add(node);
    }
    if (!set.size && activePara) set.add(activePara);
    return [...set];
  };

  const formatRuns = (mutate: (rPr: Element, run: Element) => void, label: string) => {
    record();
    const runs = selectedRuns();
    if (!runs.length) {
      history.current.pop();
      setStatus('Select some text first');
      return;
    }
    for (const run of runs) mutate(ensureRunProps(run), run);
    setSelection(runs);
    window.getSelection()?.removeAllRanges();
    setVersion((v) => v + 1);
    setStatus(label);
  };
  const ensureRunProps = (run: Element) => rPrOf(run);

  const firstStyle = useMemo(() => {
    if (!loaded || !selection.length) return null;
    const run = selection[0];
    let p: Element | null = run;
    while (p && p.nodeName !== 'w:p') p = p.parentElement;
    const pPr = p ? kid(p, 'w:pPr') : null;
    const rPr = kid(run, 'w:rPr');
    return loaded.styles.runStyle([...loaded.styles.paragraphRunProps(pPr), ...loaded.styles.characterRunProps(rPr), rPr]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, selection, version]);

  const setAlign = (align: string) => {
    const paras = paragraphsOfSelection();
    if (!paras.length) { setStatus('Click in a paragraph first'); return; }
    record();
    for (const p of paras) setAttr(ensureOrdered(pPrOf(p), 'w:jc', W_PPR_ORDER), 'val', align);
    setVersion((v) => v + 1);
  };
  const setParagraphStyle = (styleId: string) => {
    const paras = paragraphsOfSelection();
    if (!paras.length) { setStatus('Click in a paragraph first'); return; }
    record();
    for (const p of paras) setAttr(ensureOrdered(pPrOf(p), 'w:pStyle', W_PPR_ORDER), 'val', styleId);
    setVersion((v) => v + 1);
  };
  const addParagraphBelow = () => {
    const anchor = paragraphsOfSelection().at(-1);
    if (!anchor) { setStatus('Click in a paragraph first'); return; }
    record();
    const p = anchor.ownerDocument.createElementNS(W, 'w:p');
    const pPr = kid(anchor, 'w:pPr');
    if (pPr) p.appendChild(pPr.cloneNode(true));
    // New text continues the paragraph's own style (paragraph mark or last run), not a bolded word.
    const markRun = kid(kid(anchor, 'w:pPr'), 'w:rPr');
    const lastRun = kids(anchor, 'w:r').at(-1);
    const r = anchor.ownerDocument.createElementNS(W, 'w:r');
    const rPr = markRun ?? (lastRun ? kid(lastRun, 'w:rPr') : null);
    if (rPr) r.appendChild(rPr.cloneNode(true));
    setRunText(r, '');
    p.appendChild(r);
    anchor.parentNode?.insertBefore(p, anchor.nextSibling);
    setActivePara(p);
    setSelection([r]);
    focusRun.current = r;
    setVersion((v) => v + 1);
  };
  const deleteParagraph = () => {
    const paras = paragraphsOfSelection();
    if (!paras.length) return;
    record();
    for (const p of paras) {
      const parent = p.parentNode as Element | null;
      // a table cell must keep at least one paragraph
      if (parent?.nodeName === 'w:tc' && kids(parent, 'w:p').length <= 1) continue;
      parent?.removeChild(p);
    }
    setSelection([]);
    setActivePara(null);
    setVersion((v) => v + 1);
  };

  const replaceImage = async (picked: File) => {
    if (!loaded || !selectedImage) return;
    const info = loaded.images.get(selectedImage.key);
    if (!info) return;
    try {
      setBusy(true);
      const bytes = await imageAs(picked, info.path);
      record();
      loaded.zip.file(info.path, bytes);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
      loaded.images.set(selectedImage.key, { ...info, url });
      for (const [key, value] of loaded.images) if (value.path === info.path) loaded.images.set(key, { ...value, url });
      setVersion((v) => v + 1);
      setStatus('Image replaced');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Image could not be replaced.');
    } finally {
      setBusy(false);
    }
  };
  const resizeImage = (widthPx: number) => {
    if (!selectedImage) return;
    const drawing = selectedImage.el;
    const extent = drawing.getElementsByTagName('wp:extent')[0];
    if (!extent) return;
    const cx = Number(extent.getAttribute('cx'));
    const cy = Number(extent.getAttribute('cy'));
    if (!cx || !cy) return;
    record();
    const newCx = Math.round(widthPx * 9525);
    const newCy = Math.round((newCx * cy) / cx);
    for (const el of [extent, ...Array.from(drawing.getElementsByTagName('a:ext'))]) {
      if (el.getAttribute('cx') !== null) { el.setAttribute('cx', String(newCx)); el.setAttribute('cy', String(newCy)); }
    }
    setVersion((v) => v + 1);
  };

  // ---------- export ----------
  const download = useCallback(async () => {
    if (!loaded) return;
    setBusy(true);
    setStatus('Saving document…');
    try {
      for (const part of parts()) writeXml(loaded.zip, part.path, part.doc);
      const blob = await loaded.zip.generateAsync({ type: 'blob', mimeType: MIME.docx, compression: 'DEFLATE' });
      // Verify the new file opens and its XML parses before handing it over.
      const check = await (await import('jszip')).default.loadAsync(await blob.arrayBuffer());
      const text = await check.file(loaded.main.path)?.async('string');
      if (!text || new DOMParser().parseFromString(text, 'application/xml').getElementsByTagName('parsererror').length) throw new Error('The saved document did not pass the check.');
      await downloadBlob(blob, outputName(file.name, 'docx'));
      setDirty(false);
      setStatus('Downloaded');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The document could not be saved.');
    } finally {
      setBusy(false);
    }
  }, [file.name, loaded, parts]);

  // ---------- rendering ----------
  if (error && !loaded) {
    return (
      <OfficeShell kindLabel="DOCX" accent="bg-blue-700" fileName={file.name} status={error} busy={false} dirty={false} warnings={[]} canUndo={false} canRedo={false} onUndo={() => undefined} onRedo={() => undefined} onDownload={() => undefined} onClose={onClose} toolbar={null}>
        <div className="grid h-full place-items-center p-6 text-center"><p role="alert" className="max-w-md rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p></div>
      </OfficeShell>
    );
  }

  const style = firstStyle;
  const toolbar = loaded ? (
    <>
      <select aria-label="Paragraph style" onChange={(event) => { if (event.target.value) setParagraphStyle(event.target.value); event.target.value = ''; }} defaultValue="" className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold">
        <option value="" disabled>Style</option>
        {loaded.styles.headings.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
      <div className="w-36 shrink-0"><FontSelect compact value={style?.font ?? 'Calibri'} onChange={(font) => formatRuns((rPr) => { const f = ensureOrdered(rPr, 'w:rFonts', W_RPR_ORDER); for (const a of ['ascii', 'hAnsi', 'cs', 'eastAsia']) setAttr(f, a, font); for (const a of ['asciiTheme', 'hAnsiTheme', 'cstheme', 'eastAsiaTheme']) f.removeAttributeNS(W, a); }, `Font: ${font}`)} /></div>
      <div className="w-20 shrink-0"><SizeSelect value={style?.size ?? 11} onChange={(size) => formatRuns((rPr) => { setAttr(ensureOrdered(rPr, 'w:sz', W_RPR_ORDER), 'val', String(Math.round(size * 2))); setAttr(ensureOrdered(rPr, 'w:szCs', W_RPR_ORDER), 'val', String(Math.round(size * 2))); }, `Size ${size}`)} /></div>
      <IconButton title="Bold" active={style?.bold} onClick={() => formatRuns((rPr) => setToggle(rPr, 'w:b', !style?.bold), 'Bold')}><Bold className="h-4 w-4" /></IconButton>
      <IconButton title="Italic" active={style?.italic} onClick={() => formatRuns((rPr) => setToggle(rPr, 'w:i', !style?.italic), 'Italic')}><Italic className="h-4 w-4" /></IconButton>
      <IconButton title="Underline" active={style?.underline} onClick={() => formatRuns((rPr) => setToggle(rPr, 'w:u', !style?.underline), 'Underline')}><Underline className="h-4 w-4" /></IconButton>
      <IconButton title="Strikethrough" active={style?.strike} onClick={() => formatRuns((rPr) => setToggle(rPr, 'w:strike', !style?.strike), 'Strikethrough')}><Strikethrough className="h-4 w-4" /></IconButton>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Text color" value={style?.color ?? '#000000'} onChange={(color) => formatRuns((rPr) => setAttr(ensureOrdered(rPr, 'w:color', W_RPR_ORDER), 'val', color.slice(1).toUpperCase()), 'Color')} /></div>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Highlight" allowNone value={style?.highlight ?? 'transparent'} onChange={(color) => formatRuns((rPr) => { kid(rPr, 'w:highlight')?.remove(); if (color === 'transparent') { kid(rPr, 'w:shd')?.remove(); return; } const shd = ensureOrdered(rPr, 'w:shd', W_RPR_ORDER); setAttr(shd, 'val', 'clear'); setAttr(shd, 'color', 'auto'); setAttr(shd, 'fill', color.slice(1).toUpperCase()); }, 'Highlight')} /></div>
      <Divider />
      <IconButton title="Align left" onClick={() => setAlign('left')}><AlignLeft className="h-4 w-4" /></IconButton>
      <IconButton title="Align center" onClick={() => setAlign('center')}><AlignCenter className="h-4 w-4" /></IconButton>
      <IconButton title="Align right" onClick={() => setAlign('right')}><AlignRight className="h-4 w-4" /></IconButton>
      <IconButton title="Justify" onClick={() => setAlign('both')}><AlignJustify className="h-4 w-4" /></IconButton>
      <Divider />
      <IconButton title="New paragraph below" onClick={addParagraphBelow}><Plus className="h-4 w-4" /><Pilcrow className="h-3.5 w-3.5" /></IconButton>
      <IconButton title="Delete paragraph" onClick={deleteParagraph}><Trash2 className="h-4 w-4" /></IconButton>
      <IconButton title="Replace selected image" disabled={!selectedImage} onClick={() => imageInput.current?.click()}><ImagePlus className="h-4 w-4" /></IconButton>
      {selectedImage && <label className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-500">W<input type="number" min={16} max={2000} aria-label="Image width" defaultValue={Math.round(Number(selectedImage.el.getElementsByTagName('wp:extent')[0]?.getAttribute('cx') ?? 0) / 9525)} onBlur={(event) => resizeImage(Number(event.target.value))} onKeyDown={(event) => { if (event.key === 'Enter') resizeImage(Number((event.target as HTMLInputElement).value)); }} className="h-8 w-16 rounded-lg border border-slate-200 px-1" /></label>}
      <Divider />
      <IconButton title="Zoom out" onClick={() => setZoom((z) => Math.max(0.35, z - 0.1))}><span className="text-base">−</span></IconButton>
      <span className="w-10 shrink-0 text-center text-[11px] font-bold text-slate-500">{Math.round(zoom * 100)}%</span>
      <IconButton title="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.1))}><span className="text-base">+</span></IconButton>
    </>
  ) : null;

  return (
    <OfficeShell kindLabel="DOCX" accent="bg-blue-700" fileName={file.name} status={error || status} busy={busy} dirty={dirty} warnings={loaded?.warnings ?? []} canUndo={history.current.length > 0} canRedo={future.current.length > 0} onUndo={undo} onRedo={redo} onDownload={() => void download()} onClose={onClose} toolbar={toolbar}>
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const picked = event.target.files?.[0]; if (picked) void replaceImage(picked); event.currentTarget.value = ''; }} />
      <div ref={viewRef} className="min-h-full p-3 sm:p-8" onMouseDown={(event) => { if (event.target === event.currentTarget) { setSelection([]); setSelectedImage(null); } }}>
        {!loaded ? (
          <div className="mx-auto mt-8 h-[70vh] max-w-3xl animate-pulse rounded-lg bg-white/70 shadow" />
        ) : (
          <div style={{ zoom }} className="mx-auto w-max">
            <DocPage loaded={loaded} version={version} selection={selection} selectedImage={selectedImage} runElements={runElements.current} focusRun={focusRun}
              onFocusRun={(run, para, additive) => { setActivePara(para); setSelectedImage(null); setSelection((current) => additive ? [...current.filter((r) => r !== run), run] : [run]); }}
              onBeforeEdit={beginEdit}
              onEdited={edited}
              onSelectImage={(el, key) => { setSelectedImage({ el, key }); setSelection([]); }}
            />
          </div>
        )}
      </div>
    </OfficeShell>
  );
}

/* ------------------------------------------------------------------ */
/* Page rendering                                                      */
/* ------------------------------------------------------------------ */

interface RenderCtx {
  loaded: Loaded;
  partPath: string;
  selection: Element[];
  selectedImage: { el: Element; key: string } | null;
  runElements: Map<number, Element>;
  focusRun: React.MutableRefObject<Element | null>;
  version: number;
  onFocusRun: (run: Element, para: Element, additive: boolean) => void;
  onBeforeEdit: () => void;
  onEdited: () => void;
  onSelectImage: (el: Element, key: string) => void;
}

function DocPage(props: Omit<RenderCtx, 'partPath'> & { loaded: Loaded }) {
  const { loaded } = props;
  loaded.numbering.reset();
  const width = twipsToPx(loaded.page.width);
  const m = loaded.page.margins;
  const body = kid(loaded.main.doc.documentElement, 'w:body');
  return (
    <article data-ajn-docx-page="true" className="rounded-sm bg-white shadow-[0_20px_60px_rgba(15,23,42,.18)]" style={{ width, padding: `${twipsToPx(m.top) * 0.6}px ${twipsToPx(m.right)}px ${twipsToPx(m.bottom) * 0.6}px ${twipsToPx(m.left)}px` }}>
      {loaded.headers.map((part) => <div key={part.path} className="mb-6 border-b border-dashed border-slate-200 pb-2 opacity-90" data-ajn-docx-header="true">{renderBlocks(part.doc.documentElement, { ...props, partPath: part.path })}</div>)}
      {renderBlocks(body, { ...props, partPath: loaded.main.path })}
      {loaded.footers.map((part) => <div key={part.path} className="mt-6 border-t border-dashed border-slate-200 pt-2 opacity-90" data-ajn-docx-footer="true">{renderBlocks(part.doc.documentElement, { ...props, partPath: part.path })}</div>)}
    </article>
  );
}

function renderBlocks(container: Element | null, ctx: RenderCtx): ReactNode[] {
  const out: ReactNode[] = [];
  for (const child of Array.from(container?.children ?? [])) {
    if (child.nodeName === 'w:p') out.push(<Paragraph key={keyOf(child)} p={child} ctx={ctx} />);
    else if (child.nodeName === 'w:tbl') out.push(<Table key={keyOf(child)} tbl={child} ctx={ctx} />);
    else if (child.nodeName === 'w:sdt') out.push(...renderBlocks(kid(child, 'w:sdtContent'), ctx));
  }
  return out;
}

function Table({ tbl, ctx }: { tbl: Element; ctx: RenderCtx }) {
  return (
    <table className="my-2 w-full border-collapse text-left" data-ajn-docx-table="true">
      <tbody>
        {kids(tbl, 'w:tr').map((tr) => (
          <tr key={keyOf(tr)}>
            {kids(tr, 'w:tc').map((tc) => {
              const tcPr = kid(tc, 'w:tcPr');
              const span = Number(val(kid(tcPr, 'w:gridSpan')) ?? 1);
              const fill = attr(kid(tcPr, 'w:shd'), 'fill');
              if (val(kid(tcPr, 'w:vMerge')) === null && kid(tcPr, 'w:vMerge')) return null;
              return (
                <td key={keyOf(tc)} colSpan={span} className="border border-slate-300 px-1.5 py-1 align-top" style={{ background: isHex(fill) ? `#${fill}` : undefined }}>
                  {renderBlocks(tc, ctx)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Paragraph({ p, ctx }: { p: Element; ctx: RenderCtx }) {
  const { loaded } = ctx;
  const pPr = kid(p, 'w:pPr');
  const ps = loaded.styles.paraStyle(pPr);
  const paraRunProps = loaded.styles.paragraphRunProps(pPr);
  const label = ps.numId ? loaded.numbering.label(ps.numId, ps.ilvl ?? 0) : '';
  const align = ps.align === 'both' ? 'justify' : ps.align === 'center' ? 'center' : ps.align === 'right' || ps.align === 'end' ? 'right' : 'left';
  const style: CSSProperties = {
    textAlign: align,
    marginTop: ps.before !== undefined ? twipsToPx(ps.before) : 0,
    marginBottom: ps.after !== undefined ? twipsToPx(ps.after) : 8,
    lineHeight: ps.line ? Math.max(0.9, ps.line * 1.15) : 1.3,
    paddingLeft: ps.indentLeft ? twipsToPx(ps.indentLeft) : undefined,
    textIndent: ps.firstLine ? twipsToPx(ps.firstLine) : undefined,
    minHeight: '1em',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  };
  const runs: ReactNode[] = [];
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (child.nodeName === 'w:r') runs.push(<Run key={keyOf(child)} run={child} p={p} paraRunProps={paraRunProps} ctx={ctx} />);
      else if (['w:hyperlink', 'w:ins', 'w:smartTag', 'w:fldSimple', 'w:customXml'].includes(child.nodeName)) walk(child);
      else if (child.nodeName === 'w:sdt') walk(kid(child, 'w:sdtContent') ?? child);
    }
  };
  walk(p);
  const defaults = loaded.styles.runStyle(paraRunProps);
  return (
    <p style={{ ...style, fontSize: `${defaults.size ?? 11}pt`, fontFamily: fontStack(defaults.font) }} data-ajn-docx-paragraph="true">
      {label && <span className="mr-2 select-none" style={{ display: 'inline-block', minWidth: '1.2em' }}>{label}</span>}
      {runs.length ? runs : <EmptyParagraph p={p} ctx={ctx} />}
    </p>
  );
}

const fontStack = (font?: string) => `${font ? `"${font}", ` : ''}Calibri, Carlito, "Segoe UI", Arial, sans-serif`;

function EmptyParagraph({ p, ctx }: { p: Element; ctx: RenderCtx }) {
  return (
    <span
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label="Empty paragraph"
      className="inline-block min-w-[1ch] outline-none"
      onFocus={() => ctx.onBeforeEdit()}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
      onInput={(event) => {
        const text = event.currentTarget.textContent ?? '';
        if (!text) return;
        const r = p.ownerDocument.createElementNS(W, 'w:r');
        const markProps = kid(kid(p, 'w:pPr'), 'w:rPr');
        if (markProps) r.appendChild(markProps.cloneNode(true));
        setRunText(r, text);
        p.appendChild(r);
        ctx.onEdited();
      }}
    />
  );
}

function Run({ run, p, paraRunProps, ctx }: { run: Element; p: Element; paraRunProps: Element[]; ctx: RenderCtx }) {
  const { loaded } = ctx;
  const rPr = kid(run, 'w:rPr');
  const rs = loaded.styles.runStyle([...paraRunProps, ...loaded.styles.characterRunProps(rPr), rPr]);
  const drawing = run.getElementsByTagName('w:drawing')[0];
  if (drawing) {
    const blip = drawing.getElementsByTagName('a:blip')[0];
    const rid = blip?.getAttribute('r:embed') ?? '';
    const key = `${ctx.partPath}#${rid}`;
    const info = loaded.images.get(key);
    const extent = drawing.getElementsByTagName('wp:extent')[0];
    const w = Number(extent?.getAttribute('cx') ?? 0) / 9525;
    const h = Number(extent?.getAttribute('cy') ?? 0) / 9525;
    const selected = ctx.selectedImage?.el === drawing;
    return info ? (
      <img src={info.url} alt="" data-ajn-docx-image="true" onClick={() => ctx.onSelectImage(drawing, key)} className={`inline-block cursor-pointer align-bottom ${selected ? 'outline outline-2 outline-offset-2 outline-blue-500' : ''}`} style={{ width: w || undefined, height: h || undefined }} />
    ) : <span className="inline-block rounded bg-slate-100 px-2 text-xs text-slate-400">[object]</span>;
  }
  if (kids(run, 'w:delText').length) return null;
  if (!isTextRun(run)) {
    const text = runText(run);
    return text ? <span style={runCss(rs)}>{text}</span> : null;
  }
  return <EditableRun run={run} p={p} rs={rs} ctx={ctx} />;
}

const runCss = (rs: RunStyle): CSSProperties => ({
  fontWeight: rs.bold ? 700 : 400,
  fontStyle: rs.italic ? 'italic' : 'normal',
  textDecoration: [rs.underline ? 'underline' : '', rs.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
  color: rs.color,
  fontSize: rs.size ? `${rs.size}pt` : undefined,
  fontFamily: fontStack(rs.font),
  background: rs.highlight,
  verticalAlign: rs.vertAlign === 'superscript' ? 'super' : rs.vertAlign === 'subscript' ? 'sub' : undefined,
  textTransform: rs.caps ? 'uppercase' : undefined,
});

function EditableRun({ run, p, rs, ctx }: { run: Element; p: Element; rs: RunStyle; ctx: RenderCtx }) {
  const ref = useRef<HTMLSpanElement>(null);
  const key = keyOf(run);
  ctx.runElements.set(key, run);
  const text = runText(run);
  // Text is written straight into the DOM so typing never moves the caret.
  useLayoutEffect(() => {
    if (ref.current && document.activeElement !== ref.current && ref.current.textContent !== text) ref.current.textContent = text;
    if (ref.current && ctx.focusRun.current === run) {
      ctx.focusRun.current = null;
      ref.current.focus();
    }
  });
  useEffect(() => {
    if (rs.font) void ensureFontLoaded(rs.font, rs.bold, rs.italic);
  }, [rs.font, rs.bold, rs.italic]);
  const selected = ctx.selection.includes(run);
  return (
    <span
      ref={ref}
      data-run-key={key}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      className={`rounded-[2px] outline-none transition-colors focus:bg-blue-50/60 ${selected ? 'bg-blue-100/70' : ''}`}
      style={runCss(rs)}
      onFocus={(event) => {
        ctx.onFocusRun(run, p, (event.nativeEvent as FocusEvent & { shiftKey?: boolean }).shiftKey ?? false);
        ctx.onBeforeEdit();
      }}
      onMouseDown={(event) => { if (event.shiftKey || event.ctrlKey || event.metaKey) ctx.onFocusRun(run, p, true); }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault();
      }}
      onPaste={(event) => {
        event.preventDefault();
        const plain = event.clipboardData.getData('text/plain').replace(/\r?\n/g, ' ');
        document.execCommand('insertText', false, plain);
      }}
      onInput={(event) => {
        setRunText(run, event.currentTarget.textContent ?? '');
        ctx.onEdited();
      }}
    />
  );
}
