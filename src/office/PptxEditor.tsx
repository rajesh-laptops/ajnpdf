/**
 * PowerPoint (.pptx) editor: slide thumbnails, editable text boxes and tables,
 * text formatting, moving/resizing objects, image replacement, slide
 * backgrounds, add/duplicate/delete/reorder slides and a presentation preview.
 * Slides are edited in their original XML and saved back as .pptx.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type JSZip from 'jszip';
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp, Copy, ImagePlus, Italic, Play, Trash2, Type, Underline, X } from 'lucide-react';
import { downloadBlob } from '../utils/pdfEngine';
import { ColorPicker, FontSelect, SizeSelect } from '../editor/ui';
import { ensureFontLoaded } from '../editor/fonts';
import { Divider, IconButton, OfficeShell } from './OfficeShell';
import { A_RPR_ORDER, EMU_PER_PX, MIME, ensureOrdered, imageAs, isHex, kid, kids, mediaUrl, openPackage, outputName, readRels, readXml, releaseMediaUrls, resolvePath, writeXml } from './common';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SLIDE_CT = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';

interface SlidePart {
  path: string;
  doc: Document;
  rels: Map<string, { target: string; type: string; external: boolean }>;
  layout: Document | null;
  layoutRels: Map<string, { target: string; type: string; external: boolean }>;
  master: Document | null;
  masterRels: Map<string, { target: string; type: string; external: boolean }>;
}

interface Model {
  presPath: string;
  pres: Document;
  slides: SlidePart[];
  width: number; // px
  height: number;
  theme: { colors: Record<string, string>; major?: string; minor?: string };
  media: Map<string, string>; // path -> object URL
}

type Box = { x: number; y: number; w: number; h: number };

async function loadModel(zip: JSZip): Promise<Model> {
  const ct = await readXml(zip, '[Content_Types].xml');
  const mainOverride = Array.from(ct?.getElementsByTagName('Override') ?? []).find((o) => /presentationml\.presentation\.main/.test(o.getAttribute('ContentType') ?? ''));
  const presPath = (mainOverride?.getAttribute('PartName') ?? '/ppt/presentation.xml').replace(/^\//, '');
  const pres = await readXml(zip, presPath);
  if (!pres) throw new Error('This file has no slides inside.');
  const presRels = await readRels(zip, presPath);
  const size = pres.getElementsByTagName('p:sldSz')[0];
  const width = Number(size?.getAttribute('cx') ?? 12192000) / EMU_PER_PX;
  const height = Number(size?.getAttribute('cy') ?? 6858000) / EMU_PER_PX;
  const docCache = new Map<string, Promise<Document | null>>();
  const relCache = new Map<string, Promise<Map<string, { target: string; type: string; external: boolean }>>>();
  const cachedXml = (path: string) => { let d = docCache.get(path); if (!d) { d = readXml(zip, path); docCache.set(path, d); } return d; };
  const cachedRels = (path: string) => { let r = relCache.get(path); if (!r) { r = readRels(zip, path); relCache.set(path, r); } return r; };
  const slides: SlidePart[] = [];
  const media = new Map<string, string>();
  let themePath = '';
  for (const id of Array.from(pres.getElementsByTagName('p:sldId'))) {
    const rid = id.getAttributeNS(R, 'id') ?? id.getAttribute('r:id') ?? '';
    const rel = presRels.get(rid);
    if (!rel) continue;
    const doc = await readXml(zip, rel.target);
    if (!doc) continue;
    const rels = await readRels(zip, rel.target);
    const layoutPath = [...rels.values()].find((r) => r.type.endsWith('/slideLayout'))?.target;
    const layout = layoutPath ? await cachedXml(layoutPath) : null;
    const layoutRels = layoutPath ? await cachedRels(layoutPath) : new Map();
    const masterPath = [...layoutRels.values()].find((r) => r.type.endsWith('/slideMaster'))?.target;
    const master = masterPath ? await cachedXml(masterPath) : null;
    const masterRels = masterPath ? await cachedRels(masterPath) : new Map();
    themePath ||= [...masterRels.values()].find((r) => r.type.endsWith('/theme'))?.target ?? '';
    for (const map of [rels, layoutRels, masterRels]) for (const r of map.values()) if (r.type.endsWith('/image') && !r.external && !media.has(r.target)) { const url = await mediaUrl(zip, r.target); if (url) media.set(r.target, url); }
    slides.push({ path: rel.target, doc, rels, layout, layoutRels, master, masterRels });
  }
  const colors: Record<string, string> = { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1' };
  let major: string | undefined;
  let minor: string | undefined;
  const theme = themePath ? await readXml(zip, themePath) : null;
  const scheme = theme?.getElementsByTagName('a:clrScheme')[0];
  for (const el of Array.from(scheme?.children ?? [])) {
    const name = el.nodeName.replace('a:', '');
    const srgb = el.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val');
    const sys = el.getElementsByTagName('a:sysClr')[0]?.getAttribute('lastClr');
    const value = srgb ?? sys;
    if (isHex(value)) colors[name] = `#${value}`;
  }
  major = theme?.getElementsByTagName('a:majorFont')[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') ?? undefined;
  minor = theme?.getElementsByTagName('a:minorFont')[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') ?? undefined;
  return { presPath, pres, slides, width, height, theme: { colors, major, minor }, media };
}

/* ------------------------------------------------------------------ */
/* DrawingML helpers                                                   */
/* ------------------------------------------------------------------ */

const SCHEME_ALIAS: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };

/** Colour from a DrawingML colour element (srgbClr, schemeClr, sysClr). */
function colorFromChoice(el: Element | null | undefined, model: Model): string | undefined {
  if (!el) return undefined;
  if (el.nodeName === 'a:srgbClr' && isHex(el.getAttribute('val'))) return `#${el.getAttribute('val')}`;
  if (el.nodeName === 'a:sysClr' && isHex(el.getAttribute('lastClr'))) return `#${el.getAttribute('lastClr')}`;
  if (el.nodeName === 'a:schemeClr') {
    const name = el.getAttribute('val') ?? '';
    let base = model.theme.colors[SCHEME_ALIAS[name] ?? name];
    const lum = kid(el, 'a:lumMod');
    const off = kid(el, 'a:lumOff');
    if (base && (lum || off)) base = adjustLum(base, Number(lum?.getAttribute('val') ?? 100000) / 100000, Number(off?.getAttribute('val') ?? 0) / 100000);
    return base;
  }
  return undefined;
}

function colorOf(fillParent: Element | null, model: Model): string | undefined {
  const solid = fillParent?.nodeName === 'a:solidFill' ? fillParent : kid(fillParent, 'a:solidFill');
  return solid ? colorFromChoice(solid.firstElementChild, model) : undefined;
}

function adjustLum(hex: string, mod: number, off: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(Math.min(255, c * mod + 255 * off)));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const placeholderOf = (sp: Element) => sp.getElementsByTagName('p:ph')[0] ?? null;
function xfrmBox(xfrm: Element | null): Box | null {
  const off = kid(xfrm, 'a:off');
  const ext = kid(xfrm, 'a:ext');
  if (!off || !ext) return null;
  return { x: Number(off.getAttribute('x')) / EMU_PER_PX, y: Number(off.getAttribute('y')) / EMU_PER_PX, w: Number(ext.getAttribute('cx')) / EMU_PER_PX, h: Number(ext.getAttribute('cy')) / EMU_PER_PX };
}

/** Find the matching placeholder shape on the layout/master. */
function inheritedShape(ph: Element, docs: Array<Document | null>): Element | null {
  const type = ph.getAttribute('type') ?? 'body';
  const idx = ph.getAttribute('idx');
  for (const doc of docs) {
    if (!doc) continue;
    const shapes = Array.from(doc.getElementsByTagName('p:sp'));
    const byIdx = idx !== null ? shapes.find((s) => placeholderOf(s)?.getAttribute('idx') === idx) : undefined;
    const byType = shapes.find((s) => { const t = placeholderOf(s)?.getAttribute('type') ?? (placeholderOf(s) ? 'body' : null); return t === type || (type === 'ctrTitle' && t === 'title') || (type === 'subTitle' && t === 'body'); });
    const match = byIdx ?? byType;
    if (match) return match;
  }
  return null;
}

function shapeBox(sp: Element, slide: SlidePart): Box | null {
  const own = xfrmBox(kid(kid(sp, 'p:spPr'), 'a:xfrm') ?? kid(sp, 'p:xfrm'));
  if (own) return own;
  const ph = placeholderOf(sp);
  if (!ph) return null;
  const layoutShape = inheritedShape(ph, [slide.layout]);
  const fromLayout = layoutShape ? xfrmBox(kid(kid(layoutShape, 'p:spPr'), 'a:xfrm')) : null;
  if (fromLayout) return fromLayout;
  const masterShape = inheritedShape(ph, [slide.master]);
  return masterShape ? xfrmBox(kid(kid(masterShape, 'p:spPr'), 'a:xfrm')) : null;
}

interface TextDefaults { size: number; color?: string; font?: string; bold: boolean; bullet: boolean; algn?: string; anchor?: string }

function textDefaults(sp: Element, slide: SlidePart, level: number, model: Model): TextDefaults {
  const ph = placeholderOf(sp);
  const type = ph?.getAttribute('type') ?? (ph ? 'body' : 'other');
  const master = slide.master?.documentElement;
  const txStyles = master ? master.getElementsByTagName('p:txStyles')[0] : null;
  const styleName = type === 'title' || type === 'ctrTitle' ? 'p:titleStyle' : type === 'body' || type === 'subTitle' || type === 'obj' ? 'p:bodyStyle' : 'p:otherStyle';
  const lvl = `a:lvl${Math.min(9, level + 1)}pPr`;
  const sources: Array<Element | null> = [];
  const styleRoot = txStyles ? kid(txStyles, styleName) : null;
  sources.push(kid(styleRoot, lvl));
  if (ph) {
    const masterShape = inheritedShape(ph, [slide.master]);
    sources.push(kid(kid(kid(masterShape, 'p:txBody'), 'a:lstStyle'), lvl));
    const layoutShape = inheritedShape(ph, [slide.layout]);
    sources.push(kid(kid(kid(layoutShape, 'p:txBody'), 'a:lstStyle'), lvl));
  }
  sources.push(kid(kid(kid(sp, 'p:txBody'), 'a:lstStyle'), lvl));
  const out: TextDefaults = { size: type === 'title' || type === 'ctrTitle' ? 40 : type === 'other' ? 18 : 24, bold: false, bullet: false };
  for (const src of sources) {
    if (!src) continue;
    const def = kid(src, 'a:defRPr');
    const sz = Number(def?.getAttribute('sz'));
    if (sz) out.size = sz / 100;
    const color = colorOf(def, model);
    if (color) out.color = color;
    const latin = kid(def, 'a:latin')?.getAttribute('typeface');
    if (latin) out.font = latin;
    if (def?.getAttribute('b') === '1') out.bold = true;
    if (kid(src, 'a:buChar')) out.bullet = true;
    if (kid(src, 'a:buNone')) out.bullet = false;
    const algn = src.getAttribute('algn');
    if (algn) out.algn = algn;
  }
  // Vertical anchoring is inherited from the placeholder on the layout/master.
  if (ph) {
    for (const shape of [inheritedShape(ph, [slide.master]), inheritedShape(ph, [slide.layout]), sp]) {
      const anchor = kid(kid(shape, 'p:txBody'), 'a:bodyPr')?.getAttribute('anchor');
      if (anchor) out.anchor = anchor;
    }
  }
  out.color ??= model.theme.colors.dk1;
  return out;
}

const themeFont = (name: string | undefined | null, model: Model) => (name === '+mj-lt' ? model.theme.major : name === '+mn-lt' ? model.theme.minor : name ?? undefined);

function runText(r: Element) {
  return kid(r, 'a:t')?.textContent ?? '';
}
function setRunText(r: Element, text: string) {
  let t = kid(r, 'a:t');
  if (!t) { t = r.ownerDocument.createElementNS(A, 'a:t'); r.appendChild(t); }
  t.textContent = text;
}
function rPrOf(r: Element) {
  const existing = kid(r, 'a:rPr');
  if (existing) return existing;
  const rPr = r.ownerDocument.createElementNS(A, 'a:rPr');
  rPr.setAttribute('lang', 'en-US');
  r.insertBefore(rPr, r.firstChild);
  return rPr;
}
function splitRun(r: Element, offset: number) {
  const text = runText(r);
  if (offset <= 0 || offset >= text.length) return null;
  const right = r.cloneNode(true) as Element;
  setRunText(r, text.slice(0, offset));
  setRunText(right, text.slice(offset));
  r.parentNode?.insertBefore(right, r.nextSibling);
  return right;
}

function ensureXfrm(sp: Element, box: Box): Element {
  const spPr = kid(sp, 'p:spPr') ?? (() => { const el = sp.ownerDocument.createElementNS(P, 'p:spPr'); const nv = sp.firstElementChild; sp.insertBefore(el, nv?.nextSibling ?? null); return el; })();
  let xfrm = kid(spPr, 'a:xfrm');
  if (!xfrm) {
    xfrm = sp.ownerDocument.createElementNS(A, 'a:xfrm');
    spPr.insertBefore(xfrm, spPr.firstChild);
  }
  let off = kid(xfrm, 'a:off');
  if (!off) { off = sp.ownerDocument.createElementNS(A, 'a:off'); xfrm.insertBefore(off, xfrm.firstChild); }
  let ext = kid(xfrm, 'a:ext');
  if (!ext) { ext = sp.ownerDocument.createElementNS(A, 'a:ext'); xfrm.appendChild(ext); }
  off.setAttribute('x', String(Math.round(box.x * EMU_PER_PX)));
  off.setAttribute('y', String(Math.round(box.y * EMU_PER_PX)));
  ext.setAttribute('cx', String(Math.round(box.w * EMU_PER_PX)));
  ext.setAttribute('cy', String(Math.round(box.h * EMU_PER_PX)));
  return xfrm;
}

function setSolid(parent: Element, hex: string, order?: string[]) {
  for (const name of ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill']) kid(parent, name)?.remove();
  const fill = order ? ensureOrdered(parent, 'a:solidFill', order) : parent.appendChild(parent.ownerDocument.createElementNS(A, 'a:solidFill'));
  const clr = parent.ownerDocument.createElementNS(A, 'a:srgbClr');
  clr.setAttribute('val', hex.replace('#', '').toUpperCase());
  fill.appendChild(clr);
}

let ids = new WeakMap<Element, number>();
let nextId = 1;
const keyOf = (el: Element) => { let id = ids.get(el); if (!id) { id = nextId++; ids.set(el, id); } return id; };

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

interface Snapshot { parts: Record<string, string | null>; media: Record<string, Uint8Array> }

export default function PptxEditor({ file, onClose }: { file: File; onClose: () => void }) {
  const zipRef = useRef<JSZip | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<Element | null>(null);
  const [editingShape, setEditingShape] = useState<Element | null>(null);
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState('Opening presentation…');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [presenting, setPresenting] = useState(false);
  const [scale, setScale] = useState(0.6);
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const touchedMedia = useRef(new Set<string>());
  const [, tick] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const editStart = useRef<Snapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const zip = await openPackage(file);
        const m = await loadModel(zip);
        if (!m.slides.length) throw new Error('This presentation has no slides.');
        const notes: string[] = [];
        const names = Object.keys(zip.files);
        if (names.some((n) => n.startsWith('ppt/charts/'))) notes.push('Charts are kept but shown as boxes');
        if (names.some((n) => /ppt\/media\/.*\.(mp4|mov|wmv|m4a|mp3|wav)$/i.test(n))) notes.push('Video and audio are kept but not played here');
        if (names.some((n) => n.startsWith('ppt/diagrams/'))) notes.push('SmartArt is kept unchanged');
        if (cancelled) return;
        ids = new WeakMap();
        zipRef.current = zip;
        setWarnings(notes);
        setModel(m);
        for (const font of [m.theme.major, m.theme.minor]) if (font) void ensureFontLoaded(font);
        setStatus('');
        setBusy(false);
      } catch (caught) {
        if (!cancelled) { setError(caught instanceof Error ? caught.message : 'This presentation could not be opened.'); setBusy(false); }
      }
    })();
    return () => { cancelled = true; releaseMediaUrls(); };
  }, [file]);

  // Fit slide to the stage.
  useEffect(() => {
    if (!model) return;
    const fit = () => {
      const el = stageRef.current;
      if (!el) return;
      setScale(Math.max(0.15, Math.min((el.clientWidth - 32) / model.width, (el.clientHeight - 32) / model.height, 1.4)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [model]);

  // ---------- persistence & history ----------
  const flush = useCallback(() => {
    const zip = zipRef.current;
    if (!zip || !model) return;
    writeXml(zip, model.presPath, model.pres);
    for (const slide of model.slides) writeXml(zip, slide.path, slide.doc);
  }, [model]);

  const trackedPaths = useCallback(() => {
    const zip = zipRef.current!;
    return Object.keys(zip.files).filter((p) => p === '[Content_Types].xml' || p === model?.presPath || /^ppt\/_rels\/presentation\.xml\.rels$/.test(p) || /^ppt\/slides\/(_rels\/)?slide\d+\.xml(\.rels)?$/.test(p) || /^ppt\/notesSlides\/(_rels\/)?notesSlide\d+\.xml(\.rels)?$/.test(p));
  }, [model]);

  const snapshot = useCallback(async (): Promise<Snapshot> => {
    const zip = zipRef.current!;
    flush();
    const parts: Record<string, string | null> = {};
    for (const path of trackedPaths()) parts[path] = await zip.file(path)!.async('string');
    const media: Record<string, Uint8Array> = {};
    for (const path of touchedMedia.current) { const f = zip.file(path); if (f) media[path] = await f.async('uint8array'); }
    return { parts, media };
  }, [flush, trackedPaths]);

  const restore = useCallback(async (snap: Snapshot) => {
    const zip = zipRef.current!;
    for (const path of trackedPaths()) if (!(path in snap.parts)) zip.remove(path);
    for (const [path, text] of Object.entries(snap.parts)) if (text === null) zip.remove(path); else zip.file(path, text);
    for (const [path, bytes] of Object.entries(snap.media)) zip.file(path, bytes);
    const m = await loadModel(zip);
    setModel(m);
    setSelected(null);
    setEditingShape(null);
    setActive((a) => Math.min(a, m.slides.length - 1));
    setVersion((v) => v + 1);
  }, [trackedPaths]);

  const record = useCallback(async () => {
    undoStack.current = [...undoStack.current.slice(-39), await snapshot()];
    redoStack.current = [];
    setDirty(true);
    tick((t) => t + 1);
  }, [snapshot]);

  const undo = async () => {
    const snap = undoStack.current.pop();
    if (!snap) return;
    redoStack.current.unshift(await snapshot());
    await restore(snap);
    tick((t) => t + 1);
  };
  const redo = async () => {
    const snap = redoStack.current.shift();
    if (!snap) return;
    undoStack.current.push(await snapshot());
    await restore(snap);
    tick((t) => t + 1);
  };

  const beginEdit = async () => { editStart.current = await snapshot(); };
  const edited = () => {
    if (editStart.current) {
      undoStack.current = [...undoStack.current.slice(-39), editStart.current];
      redoStack.current = [];
      editStart.current = null;
      tick((t) => t + 1);
    }
    setDirty(true);
  };

  const slide = model?.slides[active];

  // ---------- formatting ----------
  const targetRuns = (): Element[] => {
    if (!selected) return [];
    const sel = window.getSelection();
    const spans = Array.from(stageRef.current?.querySelectorAll<HTMLElement>('[data-prun]') ?? []);
    const find = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-prun]');
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const s = find(range.startContainer);
      const e = find(range.endContainer);
      const si = s ? spans.indexOf(s) : -1;
      const ei = e ? spans.indexOf(e) : -1;
      if (si >= 0 && ei >= si) {
        const runs = spans.slice(si, ei + 1).map((span) => runMap.current.get(Number(span.dataset.prun))).filter((x): x is Element => Boolean(x));
        const off = (span: HTMLElement, node: Node, o: number) => { const rr = document.createRange(); rr.selectNodeContents(span); rr.setEnd(node, o); return rr.toString().length; };
        const so = off(s!, range.startContainer, range.startOffset);
        const eo = off(e!, range.endContainer, range.endOffset);
        if (eo > 0) splitRun(runs[runs.length - 1], eo);
        if (eo === 0 && runs.length > 1) runs.pop();
        const right = splitRun(runs[0], so);
        if (right) runs[0] = right;
        return runs;
      }
    }
    return Array.from(selected.getElementsByTagName('a:r'));
  };
  const runMap = useRef(new Map<number, Element>());

  const format = async (mutate: (rPr: Element) => void, label: string) => {
    if (!selected) { setStatus('Select a text box first'); return; }
    const sel = window.getSelection();
    const savedRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    await record();
    if (savedRange) { sel?.removeAllRanges(); sel?.addRange(savedRange); }
    const runs = targetRuns();
    for (const r of runs) mutate(rPrOf(r));
    window.getSelection()?.removeAllRanges();
    setVersion((v) => v + 1);
    setStatus(label);
  };
  const setAlign = async (algn: string) => {
    if (!selected) return;
    await record();
    for (const p of Array.from(selected.getElementsByTagName('a:p'))) {
      let pPr = kid(p, 'a:pPr');
      if (!pPr) { pPr = p.ownerDocument.createElementNS(A, 'a:pPr'); p.insertBefore(pPr, p.firstChild); }
      pPr.setAttribute('algn', algn);
    }
    setVersion((v) => v + 1);
  };

  const firstRun = selected ? selected.getElementsByTagName('a:r')[0] : null;
  const firstStyle = useMemo(() => {
    if (!firstRun || !slide || !model || !selected) return null;
    const rPr = kid(firstRun, 'a:rPr');
    const defaults = textDefaults(selected, slide, 0, model);
    return {
      size: Number(rPr?.getAttribute('sz')) / 100 || defaults.size,
      bold: rPr?.getAttribute('b') === '1' || (rPr?.getAttribute('b') !== '0' && defaults.bold),
      italic: rPr?.getAttribute('i') === '1',
      underline: Boolean(rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none'),
      color: colorOf(rPr, model) ?? defaults.color ?? '#000000',
      font: themeFont(kid(rPr, 'a:latin')?.getAttribute('typeface'), model) ?? themeFont(defaults.font, model) ?? model.theme.minor ?? 'Calibri',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstRun, slide, model, selected, version]);

  // ---------- objects ----------
  const addTextBox = async () => {
    if (!slide || !model) return;
    await record();
    const doc = slide.doc;
    const tree = doc.getElementsByTagName('p:spTree')[0];
    const maxId = Math.max(1, ...Array.from(doc.getElementsByTagName('p:cNvPr')).map((el) => Number(el.getAttribute('id')) || 0));
    const w = model.width * 0.5;
    const h = model.height * 0.12;
    const xml = `<p:sp xmlns:p="${P}" xmlns:a="${A}"><p:nvSpPr><p:cNvPr id="${maxId + 1}" name="TextBox ${maxId + 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round((model.width - w) / 2 * EMU_PER_PX)}" y="${Math.round((model.height - h) / 2 * EMU_PER_PX)}"/><a:ext cx="${Math.round(w * EMU_PER_PX)}" cy="${Math.round(h * EMU_PER_PX)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2400" dirty="0"/><a:t>New text</a:t></a:r></a:p></p:txBody></p:sp>`;
    const parsed = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    const node = doc.importNode(parsed, true);
    tree.appendChild(node);
    setSelected(node);
    setEditingShape(node);
    setVersion((v) => v + 1);
  };
  const deleteSelected = async () => {
    if (!selected) return;
    await record();
    selected.parentNode?.removeChild(selected);
    setSelected(null);
    setVersion((v) => v + 1);
  };
  const replaceImage = async (picked: File) => {
    if (!selected || !slide || !model || !zipRef.current) return;
    const rid = selected.getElementsByTagName('a:blip')[0]?.getAttributeNS(R, 'embed') ?? selected.getElementsByTagName('a:blip')[0]?.getAttribute('r:embed');
    const path = rid ? slide.rels.get(rid)?.target : undefined;
    if (!path) return;
    try {
      setBusy(true);
      touchedMedia.current.add(path);
      await record();
      const bytes = await imageAs(picked, path);
      zipRef.current.file(path, bytes);
      model.media.set(path, URL.createObjectURL(new Blob([bytes as BlobPart])));
      setVersion((v) => v + 1);
      setStatus('Image replaced');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Image could not be replaced.');
    } finally {
      setBusy(false);
    }
  };
  const setBackground = async (hex: string) => {
    if (!slide) return;
    await record();
    const cSld = slide.doc.getElementsByTagName('p:cSld')[0];
    kid(cSld, 'p:bg')?.remove();
    const bg = slide.doc.createElementNS(P, 'p:bg');
    const bgPr = slide.doc.createElementNS(P, 'p:bgPr');
    setSolid(bgPr, hex);
    bgPr.appendChild(slide.doc.createElementNS(A, 'a:effectLst'));
    bg.appendChild(bgPr);
    cSld.insertBefore(bg, cSld.firstChild);
    setVersion((v) => v + 1);
  };
  const setShapeFill = async (hex: string) => {
    if (!selected || selected.nodeName !== 'p:sp') return;
    await record();
    const spPr = kid(selected, 'p:spPr');
    if (!spPr) return;
    for (const name of ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill']) kid(spPr, name)?.remove();
    const fill = hex === 'transparent' ? selected.ownerDocument.createElementNS(A, 'a:noFill') : (() => { const f = selected.ownerDocument.createElementNS(A, 'a:solidFill'); const c = selected.ownerDocument.createElementNS(A, 'a:srgbClr'); c.setAttribute('val', hex.slice(1).toUpperCase()); f.appendChild(c); return f; })();
    const geom = kid(spPr, 'a:prstGeom') ?? kid(spPr, 'a:custGeom');
    spPr.insertBefore(fill, geom?.nextSibling ?? kid(spPr, 'a:ln') ?? null);
    setVersion((v) => v + 1);
  };

  // ---------- slides ----------
  const presRelsPath = () => { const p = model!.presPath; return `${p.slice(0, p.lastIndexOf('/'))}/_rels/${p.slice(p.lastIndexOf('/') + 1)}.rels`; };
  const duplicateSlide = async () => {
    const zip = zipRef.current;
    if (!zip || !model || !slide) return;
    await record();
    const nums = Object.keys(zip.files).map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n)?.[1]).filter(Boolean).map(Number);
    const n = Math.max(0, ...nums) + 1;
    const newPath = `ppt/slides/slide${n}.xml`;
    zip.file(newPath, new XMLSerializer().serializeToString(slide.doc));
    const relsPath = `ppt/slides/_rels/${slide.path.split('/').pop()}.rels`;
    const relsText = await zip.file(relsPath)?.async('string');
    if (relsText) {
      const relsDoc = new DOMParser().parseFromString(relsText, 'application/xml');
      for (const rel of Array.from(relsDoc.getElementsByTagName('Relationship'))) if ((rel.getAttribute('Type') ?? '').endsWith('/notesSlide')) rel.remove();
      zip.file(`ppt/slides/_rels/slide${n}.xml.rels`, new XMLSerializer().serializeToString(relsDoc));
    }
    const ct = await readXml(zip, '[Content_Types].xml');
    if (ct) {
      const o = ct.createElementNS(ct.documentElement.namespaceURI, 'Override');
      o.setAttribute('PartName', `/${newPath}`);
      o.setAttribute('ContentType', SLIDE_CT);
      ct.documentElement.appendChild(o);
      writeXml(zip, '[Content_Types].xml', ct);
    }
    const presRels = await readXml(zip, presRelsPath());
    if (presRels) {
      const existing = Array.from(presRels.getElementsByTagName('Relationship')).map((r) => r.getAttribute('Id') ?? '');
      let k = existing.length + 1;
      while (existing.includes(`rId${k}`)) k += 1;
      const rel = presRels.createElementNS(presRels.documentElement.namespaceURI, 'Relationship');
      rel.setAttribute('Id', `rId${k}`);
      rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide');
      rel.setAttribute('Target', `slides/slide${n}.xml`);
      presRels.documentElement.appendChild(rel);
      writeXml(zip, presRelsPath(), presRels);
      const list = model.pres.getElementsByTagName('p:sldIdLst')[0];
      const all = Array.from(model.pres.getElementsByTagName('p:sldId'));
      const maxSid = Math.max(255, ...all.map((s) => Number(s.getAttribute('id'))));
      const sid = model.pres.createElementNS(P, 'p:sldId');
      sid.setAttribute('id', String(maxSid + 1));
      sid.setAttributeNS(R, 'r:id', `rId${k}`);
      list.insertBefore(sid, all[active]?.nextSibling ?? null);
    }
    writeXml(zip, model.presPath, model.pres);
    const m = await loadModel(zip);
    setModel(m);
    setActive(active + 1);
    setSelected(null);
    setVersion((v) => v + 1);
    setStatus('Slide duplicated');
  };
  const deleteSlide = async () => {
    const zip = zipRef.current;
    if (!zip || !model || !slide || model.slides.length <= 1) return;
    await record();
    const all = Array.from(model.pres.getElementsByTagName('p:sldId'));
    const sid = all[active];
    const rid = sid.getAttributeNS(R, 'id') ?? sid.getAttribute('r:id');
    sid.remove();
    writeXml(zip, model.presPath, model.pres);
    const presRels = await readXml(zip, presRelsPath());
    if (presRels) {
      for (const rel of Array.from(presRels.getElementsByTagName('Relationship'))) if (rel.getAttribute('Id') === rid) rel.remove();
      writeXml(zip, presRelsPath(), presRels);
    }
    const notes = [...slide.rels.values()].find((r) => r.type.endsWith('/notesSlide'))?.target;
    const ct = await readXml(zip, '[Content_Types].xml');
    for (const path of [slide.path, notes].filter(Boolean) as string[]) {
      zip.remove(path);
      zip.remove(resolvePath(path.slice(0, path.lastIndexOf('/')), `_rels/${path.split('/').pop()}.rels`));
      for (const o of Array.from(ct?.getElementsByTagName('Override') ?? [])) if (o.getAttribute('PartName') === `/${path}`) o.remove();
    }
    if (ct) writeXml(zip, '[Content_Types].xml', ct);
    const m = await loadModel(zip);
    setModel(m);
    setActive(Math.min(active, m.slides.length - 1));
    setSelected(null);
    setVersion((v) => v + 1);
    setStatus('Slide deleted');
  };
  const moveSlide = async (dir: -1 | 1) => {
    if (!model) return;
    const all = Array.from(model.pres.getElementsByTagName('p:sldId'));
    const target = active + dir;
    if (target < 0 || target >= all.length) return;
    await record();
    const list = all[active].parentNode!;
    if (dir === -1) list.insertBefore(all[active], all[target]);
    else list.insertBefore(all[target], all[active]);
    model.slides.splice(target, 0, model.slides.splice(active, 1)[0]);
    setActive(target);
    setVersion((v) => v + 1);
  };

  // ---------- export ----------
  const download = useCallback(async () => {
    const zip = zipRef.current;
    if (!zip || !model) return;
    setBusy(true);
    setStatus('Saving presentation…');
    try {
      flush();
      const blob = await zip.generateAsync({ type: 'blob', mimeType: MIME.pptx, compression: 'DEFLATE' });
      const check = await (await import('jszip')).default.loadAsync(await blob.arrayBuffer());
      for (const s of model.slides) {
        const text = await check.file(s.path)?.async('string');
        if (!text || new DOMParser().parseFromString(text, 'application/xml').getElementsByTagName('parsererror').length) throw new Error('The saved presentation did not pass the check.');
      }
      await downloadBlob(blob, outputName(file.name, 'pptx'));
      setDirty(false);
      setStatus('Downloaded');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The presentation could not be saved.');
    } finally {
      setBusy(false);
    }
  }, [file.name, flush, model]);

  // keyboard: delete shape, arrows nudge, slide navigation in present mode
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (presenting) {
        if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(event.key)) setActive((a) => Math.min((model?.slides.length ?? 1) - 1, a + 1));
        if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) setActive((a) => Math.max(0, a - 1));
        if (event.key === 'Escape') setPresenting(false);
        return;
      }
      const typing = (event.target as HTMLElement | null)?.closest?.('[contenteditable="true"], input, textarea');
      if (typing || !selected) return;
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); void deleteSelected(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error && !model) {
    return (
      <OfficeShell kindLabel="PPTX" accent="bg-orange-600" fileName={file.name} status={error} busy={false} dirty={false} warnings={[]} canUndo={false} canRedo={false} onUndo={() => undefined} onRedo={() => undefined} onDownload={() => undefined} onClose={onClose} toolbar={null}>
        <div className="grid h-full place-items-center p-6 text-center"><p role="alert" className="max-w-md rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p></div>
      </OfficeShell>
    );
  }

  const isPicture = selected?.nodeName === 'p:pic';
  const toolbar = model ? (
    <>
      <IconButton title="Add text box" onClick={() => void addTextBox()}><Type className="h-4 w-4" /><span className="hidden sm:inline">Text box</span></IconButton>
      <Divider />
      <div className="w-36 shrink-0"><FontSelect compact value={firstStyle?.font ?? model.theme.minor ?? 'Calibri'} onChange={(font) => void format((rPr) => { const latin = ensureOrdered(rPr, 'a:latin', A_RPR_ORDER); latin.setAttribute('typeface', font); }, `Font: ${font}`)} /></div>
      <div className="w-20 shrink-0"><SizeSelect value={firstStyle?.size ?? 18} onChange={(size) => void format((rPr) => rPr.setAttribute('sz', String(Math.round(size * 100))), `Size ${size}`)} /></div>
      <IconButton title="Bold" active={firstStyle?.bold} onClick={() => void format((rPr) => rPr.setAttribute('b', firstStyle?.bold ? '0' : '1'), 'Bold')}><Bold className="h-4 w-4" /></IconButton>
      <IconButton title="Italic" active={firstStyle?.italic} onClick={() => void format((rPr) => rPr.setAttribute('i', firstStyle?.italic ? '0' : '1'), 'Italic')}><Italic className="h-4 w-4" /></IconButton>
      <IconButton title="Underline" active={firstStyle?.underline} onClick={() => void format((rPr) => rPr.setAttribute('u', firstStyle?.underline ? 'none' : 'sng'), 'Underline')}><Underline className="h-4 w-4" /></IconButton>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Text color" value={firstStyle?.color ?? '#000000'} onChange={(hex) => void format((rPr) => setSolid(rPr, hex, A_RPR_ORDER), 'Color')} /></div>
      <IconButton title="Align left" onClick={() => void setAlign('l')}><AlignLeft className="h-4 w-4" /></IconButton>
      <IconButton title="Center" onClick={() => void setAlign('ctr')}><AlignCenter className="h-4 w-4" /></IconButton>
      <IconButton title="Align right" onClick={() => void setAlign('r')}><AlignRight className="h-4 w-4" /></IconButton>
      <Divider />
      {selected?.nodeName === 'p:sp' && <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden" title="Shape fill"><ColorPicker label="Shape fill" allowNone value="transparent" onChange={(hex) => void setShapeFill(hex)} /></div>}
      <IconButton title="Replace image" disabled={!isPicture} onClick={() => imageInput.current?.click()}><ImagePlus className="h-4 w-4" /></IconButton>
      <IconButton title="Delete object" disabled={!selected} onClick={() => void deleteSelected()}><Trash2 className="h-4 w-4" /></IconButton>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden" title="Slide background"><ColorPicker label="Slide background" value="#ffffff" onChange={(hex) => void setBackground(hex)} /></div>
      <IconButton title="Present" onClick={() => { setSelected(null); setPresenting(true); }}><Play className="h-4 w-4" /><span className="hidden sm:inline">Present</span></IconButton>
    </>
  ) : null;

  const sidebar = model ? (
    <aside className="hidden w-48 shrink-0 overflow-y-auto border-r border-white/60 bg-white/70 p-3 backdrop-blur md:block" aria-label="Slides">
      <div className="mb-2 flex gap-1">
        <IconButton title="Duplicate slide" onClick={() => void duplicateSlide()}><Copy className="h-4 w-4" /></IconButton>
        <IconButton title="Delete slide" disabled={model.slides.length <= 1} onClick={() => void deleteSlide()}><Trash2 className="h-4 w-4" /></IconButton>
        <IconButton title="Move slide up" disabled={active === 0} onClick={() => void moveSlide(-1)}><ChevronUp className="h-4 w-4" /></IconButton>
        <IconButton title="Move slide down" disabled={active === model.slides.length - 1} onClick={() => void moveSlide(1)}><ChevronDown className="h-4 w-4" /></IconButton>
      </div>
      <div className="space-y-2">
        {model.slides.map((s, i) => (
          <button key={`${s.path}-${version}`} type="button" onClick={() => { setActive(i); setSelected(null); setEditingShape(null); }} className={`block w-full rounded-xl border p-1 text-left transition ${i === active ? 'border-orange-500 bg-orange-50' : 'border-transparent hover:border-slate-200'}`} aria-label={`Slide ${i + 1}`} data-ajn-slide-thumb={i + 1}>
            <div className="overflow-hidden rounded-md shadow-sm" style={{ width: 160, height: (160 * model.height) / model.width }}>
              <div style={{ transform: `scale(${160 / model.width})`, transformOrigin: 'top left', width: model.width, height: model.height }}>
                <SlideView model={model} slide={s} interactive={false} />
              </div>
            </div>
            <span className="mt-1 block text-[10px] font-bold text-slate-500">{i + 1}</span>
          </button>
        ))}
      </div>
    </aside>
  ) : null;

  return (
    <OfficeShell kindLabel="PPTX" accent="bg-orange-600" fileName={file.name} status={error || status} busy={busy} dirty={dirty} warnings={warnings} canUndo={undoStack.current.length > 0} canRedo={redoStack.current.length > 0} onUndo={() => void undo()} onRedo={() => void redo()} onDownload={() => void download()} onClose={onClose} toolbar={toolbar} sidebar={sidebar}>
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const picked = event.target.files?.[0]; if (picked) void replaceImage(picked); event.currentTarget.value = ''; }} />
      <div ref={stageRef} className="flex h-full flex-col">
        <div className="grid min-h-0 flex-1 place-items-center p-4" onPointerDown={(event) => { if (event.target === event.currentTarget) { setSelected(null); setEditingShape(null); } }}>
          {model && slide ? (
            <div style={{ width: model.width * scale, height: model.height * scale }} className="relative">
              <div className="overflow-hidden rounded-sm shadow-[0_20px_60px_rgba(15,23,42,.22)]" style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: model.width, height: model.height }}>
                <SlideView key={`${slide.path}-${version}`} model={model} slide={slide} interactive scale={scale} selected={selected} editingShape={editingShape} runMap={runMap.current}
                  onSelect={(el) => { setSelected(el); if (el !== editingShape) setEditingShape(null); }}
                  onEditText={(el) => { setSelected(el); setEditingShape(el); }}
                  onBeforeChange={() => record()} onChanged={() => setVersion((v) => v + 1)}
                  onBeginEdit={() => void beginEdit()} onEdited={edited}
                />
              </div>
            </div>
          ) : <div className="h-[50vh] w-[80%] animate-pulse rounded-2xl bg-white/70" />}
        </div>
        {model && (
          <div className="flex shrink-0 items-center justify-center gap-2 border-t border-white/60 bg-white/70 p-2 md:hidden">
            <IconButton title="Previous slide" disabled={active === 0} onClick={() => { setActive(active - 1); setSelected(null); }}><ChevronUp className="h-4 w-4 -rotate-90" /></IconButton>
            <span className="text-xs font-bold text-slate-600">{active + 1} / {model.slides.length}</span>
            <IconButton title="Next slide" disabled={active === model.slides.length - 1} onClick={() => { setActive(active + 1); setSelected(null); }}><ChevronDown className="h-4 w-4 -rotate-90" /></IconButton>
            <IconButton title="Duplicate slide" onClick={() => void duplicateSlide()}><Copy className="h-4 w-4" /></IconButton>
            <IconButton title="Delete slide" disabled={model.slides.length <= 1} onClick={() => void deleteSlide()}><Trash2 className="h-4 w-4" /></IconButton>
          </div>
        )}
      </div>
      {presenting && model && (
        <div className="fixed inset-0 z-[300] grid place-items-center bg-black" onClick={() => setActive((a) => Math.min(model.slides.length - 1, a + 1))} role="dialog" aria-label="Presentation">
          <PresentSlide model={model} slide={model.slides[active]} />
          <button type="button" aria-label="Exit presentation" onClick={(event) => { event.stopPropagation(); setPresenting(false); }} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"><X className="h-5 w-5" /></button>
          <span className="absolute bottom-4 right-4 text-xs font-semibold text-white/60">{active + 1} / {model.slides.length}</span>
        </div>
      )}
    </OfficeShell>
  );
}

function PresentSlide({ model, slide }: { model: Model; slide: SlidePart }) {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const s = Math.min(size.w / model.width, size.h / model.height);
  return (
    <div style={{ width: model.width * s, height: model.height * s }}>
      <div style={{ transform: `scale(${s})`, transformOrigin: 'top left', width: model.width, height: model.height }}><SlideView model={model} slide={slide} interactive={false} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Slide rendering                                                     */
/* ------------------------------------------------------------------ */

interface ViewProps {
  model: Model;
  slide: SlidePart;
  interactive: boolean;
  scale?: number;
  selected?: Element | null;
  editingShape?: Element | null;
  runMap?: Map<number, Element>;
  onSelect?: (el: Element) => void;
  onEditText?: (el: Element) => void;
  onBeforeChange?: () => Promise<void>;
  onChanged?: () => void;
  onBeginEdit?: () => void;
  onEdited?: () => void;
}

function backgroundOf(slide: SlidePart, model: Model): CSSProperties {
  for (const [doc, rels] of [[slide.doc, slide.rels], [slide.layout, slide.layoutRels], [slide.master, slide.masterRels]] as const) {
    const bg = doc?.getElementsByTagName('p:bg')[0];
    if (!bg) continue;
    const bgPr = kid(bg, 'p:bgPr');
    const color = colorOf(bgPr, model);
    if (color) return { background: color };
    const blip = bgPr?.getElementsByTagName('a:blip')[0];
    const rid = blip?.getAttributeNS(R, 'embed') ?? blip?.getAttribute('r:embed');
    const path = rid ? rels.get(rid)?.target : undefined;
    const url = path ? model.media.get(path) : undefined;
    if (url) return { backgroundImage: `url(${url})`, backgroundSize: 'cover' };
    const refColor = colorFromChoice(kid(bg, 'p:bgRef')?.firstElementChild, model);
    if (refColor) return { background: refColor };
  }
  return { background: model.theme.colors.lt1 ?? '#ffffff' };
}

function SlideView(props: ViewProps) {
  const { model, slide } = props;
  const tree = slide.doc.getElementsByTagName('p:spTree')[0];
  // Non-placeholder graphics on the layout and master (logos, bars) show behind slide content.
  const decor = (doc: Document | null, rels: SlidePart['rels']) => Array.from(doc?.getElementsByTagName('p:spTree')[0]?.children ?? []).filter((el) => (el.nodeName === 'p:pic' || el.nodeName === 'p:sp') && !placeholderOf(el)).map((el) => <Shape key={`d-${keyOf(el)}`} el={el} {...props} interactive={false} relsOverride={rels} />);
  const showMaster = slide.layout?.documentElement.getAttribute('showMasterSp') !== '0' && slide.doc.documentElement.getAttribute('showMasterSp') !== '0';
  return (
    <div className="relative h-full w-full overflow-hidden" style={backgroundOf(slide, model)} data-ajn-slide="true">
      {showMaster && decor(slide.master, slide.masterRels)}
      {decor(slide.layout, slide.layoutRels)}
      {Array.from(tree?.children ?? []).map((el) => <Shape key={keyOf(el)} el={el} {...props} />)}
    </div>
  );
}

function Shape(props: ViewProps & { el: Element; relsOverride?: SlidePart['rels']; offset?: { x: number; y: number; sx: number; sy: number } }) {
  const { el, slide, model, interactive, selected, onSelect, onEditText, onBeforeChange, onChanged, scale = 1, offset } = props;
  const rels = props.relsOverride ?? slide.rels;
  if (el.nodeName === 'p:grpSp') {
    const xfrm = kid(kid(el, 'p:grpSpPr'), 'a:xfrm');
    const box = xfrmBox(xfrm);
    const chOff = kid(xfrm, 'a:chOff');
    const chExt = kid(xfrm, 'a:chExt');
    const cx = Number(chOff?.getAttribute('x') ?? 0) / EMU_PER_PX;
    const cy = Number(chOff?.getAttribute('y') ?? 0) / EMU_PER_PX;
    const cw = Number(chExt?.getAttribute('cx') ?? 0) / EMU_PER_PX || box?.w || 1;
    const ch = Number(chExt?.getAttribute('cy') ?? 0) / EMU_PER_PX || box?.h || 1;
    const sx = box ? box.w / cw : 1;
    const sy = box ? box.h / ch : 1;
    return <>{Array.from(el.children).filter((c) => ['p:sp', 'p:pic', 'p:grpSp', 'p:graphicFrame', 'p:cxnSp'].includes(c.nodeName)).map((child) => <Shape key={keyOf(child)} {...props} el={child} interactive={false} offset={{ x: (box?.x ?? 0) - cx * sx, y: (box?.y ?? 0) - cy * sy, sx, sy }} />)}</>;
  }
  if (!['p:sp', 'p:pic', 'p:graphicFrame', 'p:cxnSp'].includes(el.nodeName)) return null;
  const raw = el.nodeName === 'p:graphicFrame' ? xfrmBox(kid(el, 'p:xfrm')) : shapeBox(el, slide);
  if (!raw) return null;
  const box = offset ? { x: offset.x + raw.x * offset.sx, y: offset.y + raw.y * offset.sy, w: raw.w * offset.sx, h: raw.h * offset.sy } : raw;
  const spPr = kid(el, 'p:spPr');
  const fill = colorOf(spPr, model);
  const ln = kid(spPr, 'a:ln');
  const lineColor = ln && !kid(ln, 'a:noFill') ? colorOf(ln, model) : undefined;
  const lineW = ln ? Number(ln.getAttribute('w') ?? 12700) / EMU_PER_PX : 0;
  const geom = kid(spPr, 'a:prstGeom')?.getAttribute('prst');
  const rotation = Number(kid(spPr, 'a:xfrm')?.getAttribute('rot') ?? 0) / 60000;
  const isSelected = interactive && selected === el;
  const style: CSSProperties = {
    position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h,
    background: el.nodeName === 'p:sp' ? fill : undefined,
    border: lineColor ? `${Math.max(1, lineW)}px solid ${lineColor}` : undefined,
    borderRadius: geom === 'ellipse' ? '50%' : geom === 'roundRect' ? Math.min(box.w, box.h) * 0.12 : undefined,
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
  };

  const startDrag = (event: React.PointerEvent, mode: 'move' | 'resize') => {
    if (!interactive || !onSelect) return;
    // While editing, text runs keep their own pointer events; the rest of the box still drags.
    event.stopPropagation();
    onSelect(el);
    const start = { x: event.clientX, y: event.clientY };
    const target = event.currentTarget as HTMLElement;
    const node = mode === 'move' ? target : target.parentElement!;
    let moved = false;
    let recorded = false;
    const move = (e: PointerEvent) => {
      const dx = (e.clientX - start.x) / scale;
      const dy = (e.clientY - start.y) / scale;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      if (!recorded) { recorded = true; void onBeforeChange?.(); }
      if (mode === 'move') { node.style.left = `${box.x + dx}px`; node.style.top = `${box.y + dy}px`; }
      else { node.style.width = `${Math.max(12, box.w + dx)}px`; node.style.height = `${Math.max(12, box.h + dy)}px`; }
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) return;
      const dx = (e.clientX - start.x) / scale;
      const dy = (e.clientY - start.y) / scale;
      const next = mode === 'move' ? { ...box, x: box.x + dx, y: box.y + dy } : { ...box, w: Math.max(12, box.w + dx), h: Math.max(12, box.h + dy) };
      if (el.nodeName === 'p:graphicFrame') {
        const x = kid(el, 'p:xfrm');
        kid(x, 'a:off')?.setAttribute('x', String(Math.round(next.x * EMU_PER_PX)));
        kid(x, 'a:off')?.setAttribute('y', String(Math.round(next.y * EMU_PER_PX)));
        kid(x, 'a:ext')?.setAttribute('cx', String(Math.round(next.w * EMU_PER_PX)));
        kid(x, 'a:ext')?.setAttribute('cy', String(Math.round(next.h * EMU_PER_PX)));
      } else ensureXfrm(el, next);
      onChanged?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  let content: React.ReactNode = null;
  if (el.nodeName === 'p:pic') {
    const blip = el.getElementsByTagName('a:blip')[0];
    const rid = blip?.getAttributeNS(R, 'embed') ?? blip?.getAttribute('r:embed');
    const path = rid ? rels.get(rid)?.target : undefined;
    const url = path ? model.media.get(path) : undefined;
    content = url ? <img src={url} alt="" draggable={false} className="pointer-events-none h-full w-full object-fill" /> : null;
  } else if (el.nodeName === 'p:graphicFrame') {
    const tbl = el.getElementsByTagName('a:tbl')[0];
    if (tbl) {
      content = (
        <table className="h-full w-full border-collapse" data-ajn-pptx-table="true">
          <tbody>
            {kids(tbl, 'a:tr').map((tr) => (
              <tr key={keyOf(tr)}>
                {kids(tr, 'a:tc').map((tc) => (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') ? null : (
                  <td key={keyOf(tc)} colSpan={Number(tc.getAttribute('gridSpan') ?? 1)} rowSpan={Number(tc.getAttribute('rowSpan') ?? 1)} className="border border-slate-400 p-1 align-top" style={{ background: colorOf(kid(tc, 'a:tcPr'), model) }}>
                    <TextBody body={kid(tc, 'a:txBody')} {...props} shape={el} editable={interactive} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    } else content = <div className="grid h-full w-full place-items-center rounded border border-dashed border-slate-400 bg-slate-50/70 text-xs font-semibold text-slate-500">Chart</div>;
  } else if (el.nodeName === 'p:sp') {
    content = <TextBody body={kid(el, 'p:txBody')} {...props} shape={el} editable={interactive && props.editingShape === el} />;
  }

  return (
    <div
      style={style}
      data-ajn-pptx-shape={el.nodeName}
      className={interactive ? `${isSelected ? 'outline outline-2 outline-orange-500' : 'hover:outline hover:outline-1 hover:outline-orange-300'} ${props.editingShape === el ? 'cursor-text' : 'cursor-move'}` : ''}
      onPointerDown={(event) => startDrag(event, 'move')}
      onDoubleClick={(event) => { if (interactive && (el.nodeName === 'p:sp' || el.nodeName === 'p:graphicFrame')) { event.stopPropagation(); onEditText?.(el); } }}
    >
      {content}
      {isSelected && <span role="presentation" className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-orange-500 shadow" style={{ transform: `scale(${1 / scale})` }} onPointerDown={(event) => startDrag(event, 'resize')} />}
    </div>
  );
}

function TextBody({ body, slide, model, shape, editable, runMap, onBeginEdit, onEdited }: ViewProps & { body: Element | null; shape: Element; editable: boolean }) {
  if (!body) return null;
  const bodyPr = kid(body, 'a:bodyPr');
  const anchor = bodyPr?.getAttribute('anchor') ?? textDefaults(shape, slide, 0, model).anchor;
  const fontScale = Number(kid(bodyPr, 'a:normAutofit')?.getAttribute('fontScale') ?? 100000) / 100000;
  const inset = (name: string, fallback: number) => Number(bodyPr?.getAttribute(name) ?? fallback) / EMU_PER_PX;
  const vertical = bodyPr?.getAttribute('vert');
  return (
    <div className="flex h-full w-full flex-col overflow-hidden" style={{ justifyContent: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start', padding: `${inset('tIns', 45720)}px ${inset('rIns', 91440)}px ${inset('bIns', 45720)}px ${inset('lIns', 91440)}px`, writingMode: vertical === 'vert' ? 'vertical-rl' : undefined }}>
      {kids(body, 'a:p').map((p) => {
        const pPr = kid(p, 'a:pPr');
        const level = Number(pPr?.getAttribute('lvl') ?? 0);
        const defaults = textDefaults(shape, slide, level, model);
        const algn = pPr?.getAttribute('algn') ?? defaults.algn;
        const runs = Array.from(p.children).filter((c) => c.nodeName === 'a:r' || c.nodeName === 'a:fld' || c.nodeName === 'a:br');
        const bullet = !kid(pPr, 'a:buNone') && (kid(pPr, 'a:buChar') || defaults.bullet) && runs.some((r) => runText(r).trim());
        const endSize = Number(kid(p, 'a:endParaRPr')?.getAttribute('sz')) / 100 || defaults.size;
        return (
          <p key={keyOf(p)} style={{ textAlign: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left', margin: 0, paddingLeft: level * 28 + (bullet ? 18 : 0), textIndent: bullet ? -18 : undefined, fontSize: `${endSize * fontScale}pt`, lineHeight: 1.15, minHeight: '1em', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {bullet && <span style={{ display: 'inline-block', width: 18 }}>{kid(pPr, 'a:buChar')?.getAttribute('char') ?? '•'}</span>}
            {runs.map((r) => {
              if (r.nodeName === 'a:br') return <br key={keyOf(r)} />;
              const rPr = kid(r, 'a:rPr');
              const size = (Number(rPr?.getAttribute('sz')) / 100 || defaults.size) * fontScale;
              const font = themeFont(kid(rPr, 'a:latin')?.getAttribute('typeface'), model) ?? themeFont(defaults.font, model) ?? model.theme.minor;
              const css: CSSProperties = {
                fontSize: `${size}pt`,
                fontWeight: rPr?.getAttribute('b') === '1' || (rPr?.getAttribute('b') !== '0' && defaults.bold) ? 700 : 400,
                fontStyle: rPr?.getAttribute('i') === '1' ? 'italic' : undefined,
                textDecoration: [rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none' ? 'underline' : '', rPr?.getAttribute('strike') && rPr.getAttribute('strike') !== 'noStrike' ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
                color: colorOf(rPr, model) ?? defaults.color,
                fontFamily: `${font ? `"${font}", ` : ''}Calibri, Carlito, Arial, sans-serif`,
              };
              return <PptRun key={keyOf(r)} run={r} css={css} editable={editable && r.nodeName === 'a:r'} runMap={runMap} onBeginEdit={onBeginEdit} onEdited={onEdited} />;
            })}
          </p>
        );
      })}
    </div>
  );
}

function PptRun({ run, css, editable, runMap, onBeginEdit, onEdited }: { run: Element; css: CSSProperties; editable: boolean; runMap?: Map<number, Element>; onBeginEdit?: () => void; onEdited?: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const key = keyOf(run);
  runMap?.set(key, run);
  const text = runText(run);
  useLayoutEffect(() => {
    if (ref.current && document.activeElement !== ref.current && ref.current.textContent !== text) ref.current.textContent = text;
  });
  const family = typeof css.fontFamily === 'string' ? /^"([^"]+)"/.exec(css.fontFamily)?.[1] : undefined;
  useEffect(() => { if (family) void ensureFontLoaded(family); }, [family]);
  return (
    <span
      ref={ref}
      data-prun={key}
      contentEditable={editable}
      suppressContentEditableWarning
      style={css}
      className={editable ? 'outline-none focus:bg-orange-50/60' : undefined}
      onPointerDown={(event) => { if (editable) event.stopPropagation(); }}
      onFocus={() => onBeginEdit?.()}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
      onPaste={(event) => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain').replace(/\r?\n/g, ' ')); }}
      onInput={(event) => { setRunText(run, event.currentTarget.textContent ?? ''); onEdited?.(); }}
    />
  );
}
