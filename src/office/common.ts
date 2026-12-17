/**
 * Shared helpers for the in-browser Word, Excel and PowerPoint editors.
 * Files are opened as ZIP packages and edited in place, so everything the
 * editors do not touch is written back unchanged.
 */
import type JSZip from 'jszip';

export type OfficeKind = 'docx' | 'xlsx' | 'pptx';

export const OFFICE_ACCEPT =
  '.docx,.xlsx,.pptx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation';

export const OFFICE_MAX_MB = 50;
const MAX_UNCOMPRESSED = 400 * 1024 * 1024;

export const MIME: Record<OfficeKind, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function officeKindOf(file: File): OfficeKind | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.xlsx')) return 'xlsx';
  if (name.endsWith('.pptx')) return 'pptx';
  return null;
}

/** Returns an error message for files we cannot open, or "". */
export async function validateOfficeFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (/\.(doc|xls|ppt)$/.test(name)) return 'This is an old Office format (.doc, .xls, .ppt). Save it as .docx, .xlsx or .pptx first, then open it here.';
  if (/\.(xlsm|docm|pptm)$/.test(name)) return 'Files with macros are not opened here for safety. Save a copy without macros (.docx, .xlsx or .pptx).';
  if (!officeKindOf(file)) return 'Choose a PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) file.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > OFFICE_MAX_MB * 1024 * 1024) return `This file is larger than ${OFFICE_MAX_MB} MB.`;
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) return 'This file is damaged or not a real Office document.';
  return '';
}

/** Open an Office package with basic protection against damaged or oversized archives. */
export async function openPackage(file: File): Promise<JSZip> {
  const JSZipModule = (await import('jszip')).default;
  let zip: JSZip;
  try {
    zip = await JSZipModule.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error('This file is damaged or not a real Office document.');
  }
  let total = 0;
  zip.forEach((_, entry) => {
    const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    total += size;
  });
  if (total > MAX_UNCOMPRESSED) throw new Error('This document expands to an unsafe size and was not opened.');
  return zip;
}

export async function readXml(zip: JSZip, path: string): Promise<Document | null> {
  const entry = zip.file(path);
  if (!entry) return null;
  const text = await entry.async('string');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`Part ${path} is damaged.`);
  return doc;
}

export function writeXml(zip: JSZip, path: string, doc: Document) {
  let text = new XMLSerializer().serializeToString(doc);
  if (!text.startsWith('<?xml')) text = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`;
  zip.file(path, text);
}

/** Relationship id -> target path (resolved against the part's folder). */
export async function readRels(zip: JSZip, partPath: string): Promise<Map<string, { target: string; type: string; external: boolean }>> {
  const folder = partPath.includes('/') ? partPath.slice(0, partPath.lastIndexOf('/')) : '';
  const name = partPath.slice(partPath.lastIndexOf('/') + 1);
  const relsPath = `${folder ? `${folder}/` : ''}_rels/${name}.rels`;
  const doc = await readXml(zip, relsPath);
  const map = new Map<string, { target: string; type: string; external: boolean }>();
  if (!doc) return map;
  for (const rel of Array.from(doc.getElementsByTagName('Relationship'))) {
    const id = rel.getAttribute('Id') ?? '';
    const target = rel.getAttribute('Target') ?? '';
    const external = rel.getAttribute('TargetMode') === 'External';
    map.set(id, { target: external ? target : resolvePath(folder, target), type: rel.getAttribute('Type') ?? '', external });
  }
  return map;
}

export function resolvePath(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (folder ? folder.split('/') : []).concat(target.split('/'));
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

const blobCache = new Map<string, string>();
/** Object URL for a media file inside the package (images). */
export async function mediaUrl(zip: JSZip, path: string): Promise<string | null> {
  const entry = zip.file(path);
  if (!entry) return null;
  const key = `${path}:${(entry as unknown as { _data?: { crc32?: number } })._data?.crc32 ?? ''}`;
  const cached = blobCache.get(key);
  if (cached) return cached;
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const type = ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : ext === 'emf' || ext === 'wmf' ? 'image/x-emf' : 'image/jpeg';
  const url = URL.createObjectURL(new Blob([(await entry.async('uint8array')) as BlobPart], { type }));
  blobCache.set(key, url);
  return url;
}

export function releaseMediaUrls() {
  for (const url of blobCache.values()) URL.revokeObjectURL(url);
  blobCache.clear();
}

/** Convert a user-picked image to the same format as the file it replaces. */
export async function imageAs(file: File, targetPath: string): Promise<Uint8Array> {
  const ext = targetPath.split('.').pop()?.toLowerCase() ?? 'png';
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('This image could not be read.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92));
    if (!blob) throw new Error('Image conversion failed.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const EMU_PER_PX = 9525;
export const twipsToPx = (twips: number) => (twips / 20) * (96 / 72);
export const ptToPx = (pt: number) => pt * (96 / 72);

export function outputName(name: string, kind: OfficeKind) {
  return `${name.replace(/\.(docx|xlsx|pptx)$/i, '')}_edited.${kind}`;
}

/** Element children with a given qualified name (namespace prefix included). */
export const kids = (el: Element | null | undefined, name: string): Element[] =>
  el ? Array.from(el.children).filter((child) => child.nodeName === name) : [];
export const kid = (el: Element | null | undefined, name: string): Element | null => kids(el, name)[0] ?? null;

/** Ensure a child element exists (created with the parent's namespace for its prefix). */
export function ensureKid(parent: Element, name: string, first = false): Element {
  const existing = kid(parent, name);
  if (existing) return existing;
  const [prefix] = name.split(':');
  const ns = parent.lookupNamespaceURI(prefix) ?? parent.namespaceURI;
  const created = parent.ownerDocument.createElementNS(ns, name);
  if (first && parent.firstChild) parent.insertBefore(created, parent.firstChild);
  else parent.appendChild(created);
  return created;
}

export const isHex = (value: string | null | undefined): value is string => Boolean(value && /^[0-9a-f]{6}$/i.test(value));

/**
 * Insert or return a child while respecting the schema order of its siblings
 * (Word and PowerPoint reject files whose property elements are out of order).
 */
export function ensureOrdered(parent: Element, name: string, order: string[]): Element {
  const existing = kid(parent, name);
  if (existing) return existing;
  const [prefix] = name.split(':');
  const ns = parent.lookupNamespaceURI(prefix) ?? parent.namespaceURI;
  const created = parent.ownerDocument.createElementNS(ns, name);
  const rank = order.indexOf(name);
  const before = Array.from(parent.children).find((child) => {
    const index = order.indexOf(child.nodeName);
    return index > rank;
  });
  parent.insertBefore(created, before ?? null);
  return created;
}

export const W_RPR_ORDER = ['w:rStyle', 'w:rFonts', 'w:b', 'w:bCs', 'w:i', 'w:iCs', 'w:caps', 'w:smallCaps', 'w:strike', 'w:dstrike', 'w:outline', 'w:shadow', 'w:emboss', 'w:imprint', 'w:noProof', 'w:snapToGrid', 'w:vanish', 'w:webHidden', 'w:color', 'w:spacing', 'w:w', 'w:kern', 'w:position', 'w:sz', 'w:szCs', 'w:highlight', 'w:u', 'w:effect', 'w:bdr', 'w:shd', 'w:fitText', 'w:vertAlign', 'w:rtl', 'w:cs', 'w:em', 'w:lang', 'w:eastAsianLayout', 'w:specVanish', 'w:oMath'];
export const W_PPR_ORDER = ['w:pStyle', 'w:keepNext', 'w:keepLines', 'w:pageBreakBefore', 'w:framePr', 'w:widowControl', 'w:numPr', 'w:suppressLineNumbers', 'w:pBdr', 'w:shd', 'w:tabs', 'w:suppressAutoHyphens', 'w:kinsoku', 'w:wordWrap', 'w:overflowPunct', 'w:topLinePunct', 'w:autoSpaceDE', 'w:autoSpaceDN', 'w:bidi', 'w:adjustRightInd', 'w:snapToGrid', 'w:spacing', 'w:ind', 'w:contextualSpacing', 'w:mirrorIndents', 'w:suppressOverlap', 'w:jc', 'w:textDirection', 'w:textAlignment', 'w:textboxTightWrap', 'w:outlineLvl', 'w:divId', 'w:cnfStyle', 'w:rPr', 'w:sectPr', 'w:pPrChange'];
export const A_RPR_ORDER = ['a:ln', 'a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill', 'a:effectLst', 'a:effectDag', 'a:highlight', 'a:uLnTx', 'a:uLn', 'a:uFillTx', 'a:uFill', 'a:latin', 'a:ea', 'a:cs', 'a:sym', 'a:hlinkClick', 'a:hlinkMouseOver', 'a:rtl', 'a:extLst'];
