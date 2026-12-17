/**
 * Excel (.xlsx) editor built on ExcelJS: a virtualised grid with a formula bar,
 * live formula results, cell formatting, column/row resizing, sheets, and
 * copy/paste. The workbook is written back as .xlsx.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Workbook, Worksheet, Cell, Fill, Borders, Font, Alignment } from 'exceljs';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Plus, Strikethrough, Underline, WrapText } from 'lucide-react';
import { downloadBlob } from '../utils/pdfEngine';
import { ColorPicker, FontSelect, SizeSelect } from '../editor/ui';
import { Divider, IconButton, OfficeShell } from './OfficeShell';
import { MIME, openPackage, outputName, readXml, writeXml } from './common';
import { FormulaError, Unsupported, address, evaluate, indexToCol, type Scalar } from './formula';

type Pos = { r: number; c: number };
type Range = { r1: number; c1: number; r2: number; c2: number };

const DEFAULT_COL_CH = 8.43;
const DEFAULT_ROW_PT = 15;
const HEADER_W = 46;
const HEADER_H = 24;
const colPx = (chars: number | undefined) => Math.round((chars ?? DEFAULT_COL_CH) * 7 + 5);
const rowPx = (pt: number | undefined) => Math.round((pt ?? DEFAULT_ROW_PT) * (96 / 72));

const norm = (a: Pos, b: Pos): Range => ({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
const argbToHex = (argb?: string) => (argb && /^[0-9a-f]{8}$/i.test(argb) ? `#${argb.slice(2)}` : argb && /^[0-9a-f]{6}$/i.test(argb) ? `#${argb}` : undefined);
const hexToArgb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;

/** Plain value of a cell for display and formulas. */
function scalarOf(cell: Cell | undefined): Scalar {
  if (!cell) return null;
  const v = cell.value as unknown;
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (v instanceof Date) return (v.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
  if (typeof v === 'object') {
    const o = v as { result?: unknown; richText?: Array<{ text: string }>; text?: string; error?: string; formula?: string; sharedFormula?: string };
    if ('richText' in o && o.richText) return o.richText.map((t) => t.text).join('');
    if ('formula' in o || 'sharedFormula' in o) {
      const r = o.result as unknown;
      if (r instanceof Date) return (r.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
      if (r && typeof r === 'object' && 'error' in (r as object)) return String((r as { error: string }).error);
      return (r as Scalar) ?? null;
    }
    if ('text' in o && o.text !== undefined) return String(o.text);
    if ('error' in o) return String(o.error);
  }
  return String(v);
}

function formatValue(value: Scalar, numFmt: string | undefined, isDate: boolean): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  const fmt = numFmt ?? 'General';
  if (isDate || /[dmy]{2}/i.test(fmt.replace(/"[^"]*"/g, ''))) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    if (/h/i.test(fmt) && !/[dy]/i.test(fmt)) return date.toISOString().slice(11, 16);
    const dd = String(date.getUTCDate()).padStart(2, '0');
    const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = date.getUTCFullYear();
    return /^m/i.test(fmt) ? `${mm}/${dd}/${yyyy}` : /^y/i.test(fmt) ? `${yyyy}-${mm}-${dd}` : `${dd}-${mm}-${yyyy}`;
  }
  if (fmt === 'General' || fmt === '@') return String(Math.round(value * 1e10) / 1e10);
  const section = fmt.split(';')[value < 0 && fmt.includes(';') ? 1 : 0] ?? fmt;
  const decimals = (/\.(0+)/.exec(section)?.[1].length) ?? 0;
  const percent = section.includes('%');
  const grouped = section.includes(',');
  const prefix = (section.match(/^[^#0.,]*/)?.[0] ?? '').replace(/["\\[\]$-]|\*|_\)/g, (m) => (m === '$' ? '$' : '')).replace(/^\$-\d+/, '');
  let n = percent ? value * 100 : value;
  if (value < 0 && fmt.includes(';')) n = Math.abs(n);
  const text = n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
  return `${prefix.replace(/[()]/g, '')}${text}${percent ? '%' : ''}`;
}

interface UndoStep {
  sheet: number;
  cells: Array<{ r: number; c: number; value: unknown; style: unknown }>;
  cols?: Array<{ c: number; width?: number }>;
  rows?: Array<{ r: number; height?: number }>;
}

const NUMBER_FORMATS: Array<{ label: string; fmt: string }> = [
  { label: 'General', fmt: 'General' },
  { label: '1234', fmt: '0' },
  { label: '1,234.56', fmt: '#,##0.00' },
  { label: '₹1,234.56', fmt: '"₹"#,##0.00' },
  { label: '$1,234.56', fmt: '"$"#,##0.00' },
  { label: '12.3%', fmt: '0.0%' },
  { label: 'dd-mm-yyyy', fmt: 'dd-mm-yyyy' },
  { label: 'Text', fmt: '@' },
];

export default function XlsxEditor({ file, onClose }: { file: File; onClose: () => void }) {
  const [wb, setWb] = useState<Workbook | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Opening workbook…');
  const [busy, setBusy] = useState(true);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(0);
  const [anchor, setAnchor] = useState<Pos>({ r: 1, c: 1 });
  const [focus, setFocus] = useState<Pos>({ r: 1, c: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const [scroll, setScroll] = useState({ top: 0, left: 0, width: 800, height: 600 });
  const [renaming, setRenaming] = useState<number | null>(null);
  const undoStack = useRef<UndoStep[]>([]);
  const redoStack = useRef<UndoStep[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const zip = await openPackage(file);
        const notes: string[] = [];
        const names = Object.keys(zip.files);
        if (names.some((n) => n.startsWith('xl/charts/'))) notes.push('Charts will not be kept in the downloaded file');
        if (names.some((n) => n.startsWith('xl/pivotTables/'))) notes.push('Pivot tables will not be kept');
        if (names.some((n) => n.includes('vbaProject'))) notes.push('Macros will not be kept');
        if (names.some((n) => n.startsWith('xl/slicers/'))) notes.push('Slicers will not be kept');
        const ExcelJS = (await import('exceljs')).default;
        const workbook = new ExcelJS.Workbook();
        try {
          await workbook.xlsx.load(await withoutCharts(zip));
        } catch {
          // Some drawings cannot be read by the spreadsheet engine: open without them.
          await workbook.xlsx.load(await withoutCharts(zip, true));
          notes.push('Pictures and drawings will not be kept');
        }
        if (!workbook.worksheets.length) throw new Error('This workbook has no sheets.');
        if (workbook.worksheets.some((ws) => ws.getImages().length)) notes.push('Pictures are kept but not shown here');
        if (cancelled) return;
        // Files saved by other tools often carry formulas without stored results.
        const unsupported = recalcRef.current(workbook);
        if (unsupported) notes.push('Some formulas use functions calculated only in Excel');
        setWarnings(notes);
        setWb(workbook);
        setSheetIndex(Math.max(0, workbook.worksheets.findIndex((ws) => ws.state !== 'hidden')));
        setStatus('');
        setBusy(false);
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : 'This workbook could not be opened.');
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const ws: Worksheet | undefined = wb?.worksheets[sheetIndex];

  // ---------- geometry ----------
  const dims = useMemo(() => {
    if (!ws) return { rows: 0, cols: 0, colX: [0], rowY: [0], merges: new Map<string, Range>(), covered: new Set<string>() };
    const rows = Math.min(1048576, Math.max(ws.rowCount, ws.actualRowCount) + 40);
    const cols = Math.min(16384, Math.max(ws.columnCount + 8, ws.actualColumnCount + 8, 26));
    const colX = [0];
    for (let c = 1; c <= cols; c += 1) colX.push(colX[c - 1] + (ws.getColumn(c).hidden ? 0 : colPx(ws.getColumn(c).width)));
    const rowY = [0];
    for (let r = 1; r <= rows; r += 1) {
      const row = ws.findRow(r);
      rowY.push(rowY[r - 1] + (row?.hidden ? 0 : rowPx(row?.height)));
    }
    const merges = new Map<string, Range>();
    const covered = new Set<string>();
    const mergeList = ((ws as unknown as { model: { merges?: string[] } }).model.merges ?? []) as string[];
    for (const ref of mergeList) {
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
      if (!m) continue;
      const range = { r1: Number(m[2]), c1: colIndex(m[1]), r2: Number(m[4]), c2: colIndex(m[3]) };
      merges.set(`${range.r1}:${range.c1}`, range);
      for (let r = range.r1; r <= range.r2; r += 1) for (let c = range.c1; c <= range.c2; c += 1) if (r !== range.r1 || c !== range.c1) covered.add(`${r}:${c}`);
    }
    return { rows, cols, colX, rowY, merges, covered };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, version]);

  const visible = useMemo(() => {
    const find = (arr: number[], value: number) => {
      let lo = 0;
      let hi = arr.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (arr[mid] <= value) lo = mid;
        else hi = mid - 1;
      }
      return Math.max(1, lo);
    };
    return {
      r1: find(dims.rowY, scroll.top),
      r2: Math.min(dims.rows, find(dims.rowY, scroll.top + scroll.height) + 2),
      c1: find(dims.colX, scroll.left),
      c2: Math.min(dims.cols, find(dims.colX, scroll.left + scroll.width) + 2),
    };
  }, [dims, scroll]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const update = () => setScroll({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wb]);

  // ---------- formulas ----------
  const recalc = useCallback((workbook: Workbook) => {
    const source = {
      get: (sheetName: string | null, r: number, c: number) => {
        const sheet = sheetName ? workbook.getWorksheet(sheetName) : undefined;
        return scalarOf(sheet?.findCell(r, c));
      },
    };
    let unsupported = 0;
    for (let pass = 0; pass < 3; pass += 1) {
      for (const sheet of workbook.worksheets) {
        sheet.eachRow({ includeEmpty: false }, (row) => {
          row.eachCell({ includeEmpty: false }, (cell) => {
            const formula = cell.formula;
            if (!formula) return;
            try {
              const result = evaluate(formula, source, sheet.name);
              cell.value = { formula, result: result ?? undefined } as Cell['value'];
            } catch (error) {
              if (error instanceof FormulaError) cell.value = { formula, result: { error: error.code } } as unknown as Cell['value'];
              else if (error instanceof Unsupported && pass === 0) unsupported += 1;
            }
          });
        });
      }
    }
    return unsupported;
  }, []);

  const recalcRef = useRef(recalc);
  recalcRef.current = recalc;

  // ---------- undo ----------
  const capture = (range: Range): UndoStep => {
    const cells: UndoStep['cells'] = [];
    if (ws) for (let r = range.r1; r <= range.r2; r += 1) for (let c = range.c1; c <= range.c2; c += 1) {
      const cell = ws.getCell(r, c);
      cells.push({ r, c, value: structuredClone(cell.value), style: structuredClone(cell.style) });
    }
    return { sheet: sheetIndex, cells };
  };
  const push = (step: UndoStep) => {
    undoStack.current = [...undoStack.current.slice(-99), step];
    redoStack.current = [];
    setDirty(true);
  };
  const applyStep = (step: UndoStep): UndoStep => {
    const sheet = wb?.worksheets[step.sheet];
    const inverse: UndoStep = { sheet: step.sheet, cells: [], cols: [], rows: [] };
    if (!sheet) return inverse;
    for (const item of step.cells) {
      const cell = sheet.getCell(item.r, item.c);
      inverse.cells.push({ r: item.r, c: item.c, value: structuredClone(cell.value), style: structuredClone(cell.style) });
      cell.value = item.value as Cell['value'];
      cell.style = item.style as Cell['style'];
    }
    for (const col of step.cols ?? []) {
      inverse.cols!.push({ c: col.c, width: sheet.getColumn(col.c).width });
      sheet.getColumn(col.c).width = col.width;
    }
    for (const row of step.rows ?? []) {
      inverse.rows!.push({ r: row.r, height: sheet.getRow(row.r).height });
      sheet.getRow(row.r).height = row.height as number;
    }
    if (wb) recalc(wb);
    setSheetIndex(step.sheet);
    setVersion((v) => v + 1);
    return inverse;
  };
  const undo = () => {
    const step = undoStack.current.pop();
    if (step) redoStack.current.unshift(applyStep(step));
    setVersion((v) => v + 1);
  };
  const redo = () => {
    const step = redoStack.current.shift();
    if (step) undoStack.current.push(applyStep(step));
    setVersion((v) => v + 1);
  };

  // ---------- editing ----------
  const selection = norm(anchor, focus);
  const activeCell = ws?.getCell(focus.r, focus.c);
  const rawInput = (cell: Cell | undefined) => {
    if (!cell) return '';
    if (cell.formula) return `=${cell.formula}`;
    const v = scalarOf(cell);
    return v === null ? '' : typeof v === 'number' && cell.numFmt && /%/.test(cell.numFmt) ? `${Math.round(v * 1e8) / 1e6}%` : String(v);
  };

  const writeInput = (r: number, c: number, text: string) => {
    if (!ws) return;
    const cell = ws.getCell(r, c);
    const trimmed = text.trim();
    if (trimmed.startsWith('=') && trimmed.length > 1) cell.value = { formula: trimmed.slice(1), result: undefined } as unknown as Cell['value'];
    else if (trimmed === '') cell.value = null;
    else if (/^-?[\d,]*\.?\d+%$/.test(trimmed)) {
      cell.value = Number(trimmed.replace(/[,%]/g, '')) / 100;
      if (!cell.numFmt || cell.numFmt === 'General') cell.numFmt = '0%';
    } else if (/^-?[\d,]*\.?\d+(e[+-]?\d+)?$/i.test(trimmed) && !/^0\d/.test(trimmed)) cell.value = Number(trimmed.replace(/,/g, ''));
    else if (/^(true|false)$/i.test(trimmed)) cell.value = trimmed.toUpperCase() === 'TRUE';
    else cell.value = text;
  };

  const commit = (text: string, move: Pos | null = { r: 1, c: 0 }) => {
    if (!wb || !ws) return;
    const step = capture({ r1: focus.r, c1: focus.c, r2: focus.r, c2: focus.c });
    writeInput(focus.r, focus.c, text);
    const unsupported = recalc(wb);
    push(step);
    setEditing(null);
    if (unsupported) setStatus('Some formulas use functions this editor cannot calculate; Excel will recalculate them when opened');
    if (move) moveTo({ r: focus.r + move.r, c: focus.c + move.c });
    setVersion((v) => v + 1);
    gridRef.current?.focus();
  };

  const moveTo = (p: Pos, extend = false) => {
    const next = { r: Math.max(1, Math.min(dims.rows, p.r)), c: Math.max(1, Math.min(dims.cols, p.c)) };
    setFocus(next);
    if (!extend) setAnchor(next);
    const el = gridRef.current;
    if (!el) return;
    const top = dims.rowY[next.r - 1];
    const bottom = dims.rowY[next.r];
    const left = dims.colX[next.c - 1];
    const right = dims.colX[next.c];
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight - HEADER_H) el.scrollTop = bottom - el.clientHeight + HEADER_H;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (right > el.scrollLeft + el.clientWidth - HEADER_W) el.scrollLeft = right - el.clientWidth + HEADER_W;
  };

  const forSelection = (mutate: (cell: Cell) => void, label: string) => {
    if (!ws) return;
    const area = (selection.r2 - selection.r1 + 1) * (selection.c2 - selection.c1 + 1);
    if (area > 50000) { setStatus('Select a smaller range'); return; }
    const step = capture(selection);
    for (let r = selection.r1; r <= selection.r2; r += 1) for (let c = selection.c1; c <= selection.c2; c += 1) mutate(ws.getCell(r, c));
    push(step);
    setStatus(label);
    setVersion((v) => v + 1);
  };
  const setFont = (patch: Partial<Font>) => forSelection((cell) => { cell.font = { ...(cell.font ?? {}), ...patch }; }, 'Formatted');
  const setAlign = (patch: Partial<Alignment>) => forSelection((cell) => { cell.alignment = { ...(cell.alignment ?? {}), ...patch }; }, 'Aligned');
  const setFill = (hex: string) => forSelection((cell) => { cell.fill = (hex === 'transparent' ? { type: 'pattern', pattern: 'none' } : { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(hex) } }) as Fill; }, 'Fill');
  const setBorders = (kind: string) => {
    const thin = { style: 'thin' as const, color: { argb: 'FF000000' } };
    forSelection((cell) => {
      const r = Number(cell.row);
      const c = Number(cell.col);
      const b: Partial<Borders> = {};
      if (kind === 'all') Object.assign(b, { top: thin, bottom: thin, left: thin, right: thin });
      if (kind === 'outside') {
        if (r === selection.r1) b.top = thin;
        if (r === selection.r2) b.bottom = thin;
        if (c === selection.c1) b.left = thin;
        if (c === selection.c2) b.right = thin;
      }
      if (kind === 'bottom' && r === selection.r2) b.bottom = thin;
      cell.border = kind === 'none' ? {} : { ...(kind === 'all' ? {} : cell.border ?? {}), ...b };
    }, 'Borders');
  };
  const setNumFmt = (fmt: string) => forSelection((cell) => { cell.numFmt = fmt; }, 'Number format');

  // ---------- clipboard ----------
  const copy = async (cut = false) => {
    if (!ws) return;
    const lines: string[] = [];
    for (let r = selection.r1; r <= selection.r2; r += 1) {
      const cells: string[] = [];
      for (let c = selection.c1; c <= selection.c2; c += 1) {
        const cell = ws.findCell(r, c);
        cells.push(cell ? formatValue(scalarOf(cell), cell.numFmt, cell.type === 4).replace(/\t|\n/g, ' ') : '');
      }
      lines.push(cells.join('\t'));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setStatus(cut ? 'Cut' : 'Copied');
    } catch {
      setStatus('Clipboard is not available here');
    }
    if (cut) forSelection((cell) => { cell.value = null; }, 'Cut');
  };
  const pasteText = (text: string) => {
    if (!wb || !ws || !text) return;
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
    const range = { r1: focus.r, c1: focus.c, r2: focus.r + rows.length - 1, c2: focus.c + Math.max(...rows.map((row) => row.length)) - 1 };
    if ((range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1) > 50000) { setStatus('That paste is too large'); return; }
    const step = capture(range);
    rows.forEach((row, i) => row.forEach((value, j) => writeInput(focus.r + i, focus.c + j, value)));
    recalc(wb);
    push(step);
    setAnchor({ r: range.r1, c: range.c1 });
    setFocus({ r: range.r2, c: range.c2 });
    setVersion((v) => v + 1);
    setStatus('Pasted');
  };

  const onGridKey = (event: React.KeyboardEvent) => {
    const mod = event.ctrlKey || event.metaKey;
    if (renaming !== null) return;
    if (editing !== null) {
      // Keys typed before the cell editor took focus still belong to the edit.
      if (!mod && event.key.length === 1) { event.preventDefault(); setEditing((value) => (value ?? '') + event.key); }
      return;
    }
    const k = event.key;
    const move = (dr: number, dc: number) => { event.preventDefault(); moveTo({ r: focus.r + dr, c: focus.c + dc }, event.shiftKey); };
    if (k === 'ArrowDown') return move(1, 0);
    if (k === 'ArrowUp') return move(-1, 0);
    if (k === 'ArrowLeft') return move(0, -1);
    if (k === 'ArrowRight') return move(0, 1);
    if (k === 'Tab') return move(0, event.shiftKey ? -1 : 1);
    if (k === 'Enter' || k === 'F2') { event.preventDefault(); setEditing(rawInput(activeCell)); return; }
    if (k === 'Delete' || k === 'Backspace') { event.preventDefault(); forSelection((cell) => { cell.value = null; }, 'Cleared'); if (wb) recalc(wb); return; }
    if (mod && k.toLowerCase() === 'c') { event.preventDefault(); void copy(); return; }
    if (mod && k.toLowerCase() === 'x') { event.preventDefault(); void copy(true); return; }
    if (mod && k.toLowerCase() === 'b') { event.preventDefault(); setFont({ bold: !activeCell?.font?.bold }); return; }
    if (mod && k.toLowerCase() === 'i') { event.preventDefault(); setFont({ italic: !activeCell?.font?.italic }); return; }
    if (mod && k.toLowerCase() === 'u') { event.preventDefault(); setFont({ underline: !activeCell?.font?.underline }); return; }
    if (mod && k.toLowerCase() === 'a') { event.preventDefault(); setAnchor({ r: 1, c: 1 }); setFocus({ r: Math.max(1, ws?.actualRowCount ?? 1), c: Math.max(1, ws?.actualColumnCount ?? 1) }); return; }
    if (!mod && k.length === 1) { event.preventDefault(); setEditing(k); }
  };

  useEffect(() => {
    if (editing !== null) window.setTimeout(() => { const el = editorRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0);
  }, [editing === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- resize ----------
  const startResize = (event: React.PointerEvent, kind: 'col' | 'row', index: number) => {
    event.preventDefault();
    event.stopPropagation();
    if (!ws) return;
    const startPos = kind === 'col' ? event.clientX : event.clientY;
    const startSize = kind === 'col' ? colPx(ws.getColumn(index).width) : rowPx(ws.findRow(index)?.height);
    const before: UndoStep = kind === 'col' ? { sheet: sheetIndex, cells: [], cols: [{ c: index, width: ws.getColumn(index).width }] } : { sheet: sheetIndex, cells: [], rows: [{ r: index, height: ws.findRow(index)?.height }] };
    const move = (e: PointerEvent) => {
      const size = Math.max(kind === 'col' ? 12 : 8, startSize + ((kind === 'col' ? e.clientX : e.clientY) - startPos));
      if (kind === 'col') ws.getColumn(index).width = Math.round(((size - 5) / 7) * 100) / 100;
      else ws.getRow(index).height = Math.round(size * (72 / 96) * 100) / 100;
      setVersion((v) => v + 1);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      push(before);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- sheets ----------
  const addSheet = () => {
    if (!wb) return;
    let n = wb.worksheets.length + 1;
    while (wb.getWorksheet(`Sheet${n}`)) n += 1;
    wb.addWorksheet(`Sheet${n}`);
    setSheetIndex(wb.worksheets.length - 1);
    setDirty(true);
    setVersion((v) => v + 1);
  };
  const renameSheet = (index: number, name: string) => {
    const clean = name.replace(/[\\/?*[\]:]/g, '').slice(0, 31).trim();
    setRenaming(null);
    if (!wb || !clean || wb.worksheets.some((s, i) => i !== index && s.name === clean)) return;
    wb.worksheets[index].name = clean;
    setDirty(true);
    setVersion((v) => v + 1);
  };

  // ---------- export ----------
  const download = useCallback(async () => {
    if (!wb) return;
    setBusy(true);
    setStatus('Saving workbook…');
    try {
      // Excel recalculates every formula when the file is opened.
      wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
      const buffer = await wb.xlsx.writeBuffer();
      const ExcelJS = (await import('exceljs')).default;
      const check = new ExcelJS.Workbook();
      await check.xlsx.load(buffer as ArrayBuffer);
      if (check.worksheets.length !== wb.worksheets.length) throw new Error('The saved workbook did not pass the check.');
      await downloadBlob(new Blob([buffer as ArrayBuffer], { type: MIME.xlsx }), outputName(file.name, 'xlsx'));
      setDirty(false);
      setStatus('Downloaded');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The workbook could not be saved.');
    } finally {
      setBusy(false);
    }
  }, [file.name, wb]);

  // ---------- render ----------
  const cellStyle = (cell: Cell | undefined): CSSProperties => {
    if (!cell) return {};
    const f = cell.font ?? {};
    const fill = cell.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
    const a = cell.alignment ?? {};
    const border = cell.border ?? {};
    const side = (s?: { style?: string; color?: { argb?: string } }) => (s?.style ? `${s.style === 'medium' || s.style === 'thick' ? 2 : 1}px solid ${argbToHex(s.color?.argb) ?? '#000'}` : undefined);
    const numeric = typeof scalarOf(cell) === 'number';
    return {
      fontWeight: f.bold ? 700 : undefined,
      fontStyle: f.italic ? 'italic' : undefined,
      textDecoration: [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
      color: argbToHex(f.color?.argb),
      fontSize: f.size ? `${f.size}pt` : undefined,
      fontFamily: f.name ? `"${f.name}", Calibri, Carlito, Arial, sans-serif` : undefined,
      background: fill?.type === 'pattern' && fill.pattern === 'solid' ? argbToHex(fill.fgColor?.argb) : undefined,
      justifyContent: a.horizontal === 'center' ? 'center' : a.horizontal === 'right' || (!a.horizontal && numeric) ? 'flex-end' : 'flex-start',
      alignItems: a.vertical === 'top' ? 'flex-start' : a.vertical === 'middle' ? 'center' : 'flex-end',
      whiteSpace: a.wrapText ? 'normal' : 'nowrap',
      borderTop: side(border.top),
      borderBottom: side(border.bottom),
      borderLeft: side(border.left),
      borderRight: side(border.right),
    };
  };

  if (error && !wb) {
    return (
      <OfficeShell kindLabel="XLSX" accent="bg-emerald-700" fileName={file.name} status={error} busy={false} dirty={false} warnings={[]} canUndo={false} canRedo={false} onUndo={() => undefined} onRedo={() => undefined} onDownload={() => undefined} onClose={onClose} toolbar={null}>
        <div className="grid h-full place-items-center p-6 text-center"><p role="alert" className="max-w-md rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p></div>
      </OfficeShell>
    );
  }

  const font = activeCell?.font ?? {};
  const toolbar = ws ? (
    <>
      <div className="w-36 shrink-0"><FontSelect compact value={font.name ?? 'Calibri'} onChange={(name) => setFont({ name })} /></div>
      <div className="w-20 shrink-0"><SizeSelect value={font.size ?? 11} onChange={(size) => setFont({ size })} /></div>
      <IconButton title="Bold (Ctrl+B)" active={Boolean(font.bold)} onClick={() => setFont({ bold: !font.bold })}><Bold className="h-4 w-4" /></IconButton>
      <IconButton title="Italic (Ctrl+I)" active={Boolean(font.italic)} onClick={() => setFont({ italic: !font.italic })}><Italic className="h-4 w-4" /></IconButton>
      <IconButton title="Underline (Ctrl+U)" active={Boolean(font.underline)} onClick={() => setFont({ underline: !font.underline })}><Underline className="h-4 w-4" /></IconButton>
      <IconButton title="Strikethrough" active={Boolean(font.strike)} onClick={() => setFont({ strike: !font.strike })}><Strikethrough className="h-4 w-4" /></IconButton>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Text color" value={argbToHex(font.color?.argb) ?? '#000000'} onChange={(hex) => setFont({ color: { argb: hexToArgb(hex) } })} /></div>
      <div className="w-[52px] shrink-0 [&_span.text-xs]:hidden"><ColorPicker label="Fill color" allowNone value={argbToHex((activeCell?.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb) ?? 'transparent'} onChange={setFill} /></div>
      <select aria-label="Borders" defaultValue="" onChange={(event) => { if (event.target.value) setBorders(event.target.value); event.target.value = ''; }} className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold">
        <option value="" disabled>Borders</option><option value="all">All borders</option><option value="outside">Outside</option><option value="bottom">Bottom</option><option value="none">No borders</option>
      </select>
      <Divider />
      <IconButton title="Align left" onClick={() => setAlign({ horizontal: 'left' })}><AlignLeft className="h-4 w-4" /></IconButton>
      <IconButton title="Center" onClick={() => setAlign({ horizontal: 'center' })}><AlignCenter className="h-4 w-4" /></IconButton>
      <IconButton title="Align right" onClick={() => setAlign({ horizontal: 'right' })}><AlignRight className="h-4 w-4" /></IconButton>
      <IconButton title="Wrap text" active={Boolean(activeCell?.alignment?.wrapText)} onClick={() => setAlign({ wrapText: !activeCell?.alignment?.wrapText })}><WrapText className="h-4 w-4" /></IconButton>
      <select aria-label="Number format" value={NUMBER_FORMATS.find((f) => f.fmt === (activeCell?.numFmt || 'General'))?.fmt ?? ''} onChange={(event) => setNumFmt(event.target.value)} className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold">
        {!NUMBER_FORMATS.some((f) => f.fmt === (activeCell?.numFmt || 'General')) && <option value="">Custom</option>}
        {NUMBER_FORMATS.map((f) => <option key={f.fmt} value={f.fmt}>{f.label}</option>)}
      </select>
    </>
  ) : null;

  const totalW = dims.colX[dims.cols] ?? 0;
  const totalH = dims.rowY[dims.rows] ?? 0;
  const cellsOut: React.ReactElement[] = [];
  if (ws) {
    for (let r = visible.r1; r <= visible.r2; r += 1) {
      for (let c = visible.c1; c <= visible.c2; c += 1) {
        const key = `${r}:${c}`;
        if (dims.covered.has(key)) continue;
        const merge = dims.merges.get(key);
        const cell = ws.findCell(r, c);
        const left = dims.colX[c - 1];
        const top = dims.rowY[r - 1];
        const width = (merge ? dims.colX[merge.c2] : dims.colX[c]) - left;
        const height = (merge ? dims.rowY[merge.r2] : dims.rowY[r]) - top;
        if (width <= 0 || height <= 0) continue;
        const value = cell ? formatValue(scalarOf(cell), cell.numFmt, cell.type === 4) : '';
        cellsOut.push(
          <div key={key} data-cell={address(r, c)} className="absolute flex overflow-hidden border-b border-r border-slate-200 bg-white px-1 text-[13px] leading-tight text-slate-900" style={{ left, top, width, height, ...cellStyle(cell) }}>
            <span className="min-w-0 truncate">{value}</span>
          </div>
        );
      }
    }
  }
  const sel = selection;
  const selBox = { left: dims.colX[sel.c1 - 1], top: dims.rowY[sel.r1 - 1], width: dims.colX[sel.c2] - dims.colX[sel.c1 - 1], height: dims.rowY[sel.r2] - dims.rowY[sel.r1 - 1] };
  const focusBox = { left: dims.colX[focus.c - 1], top: dims.rowY[focus.r - 1], width: dims.colX[focus.c] - dims.colX[focus.c - 1], height: dims.rowY[focus.r] - dims.rowY[focus.r - 1] };

  const cellFromPoint = (event: React.PointerEvent): Pos => {
    const el = gridRef.current!;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left + el.scrollLeft - HEADER_W;
    const y = event.clientY - rect.top + el.scrollTop - HEADER_H;
    const find = (arr: number[], v: number) => {
      let lo = 1;
      let hi = arr.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] <= v) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    return { r: find(dims.rowY, y), c: find(dims.colX, x) };
  };

  return (
    <OfficeShell kindLabel="XLSX" accent="bg-emerald-700" fileName={file.name} status={error || status} busy={busy} dirty={dirty} warnings={warnings} canUndo={undoStack.current.length > 0} canRedo={redoStack.current.length > 0} onUndo={undo} onRedo={redo} onDownload={() => void download()} onClose={onClose} toolbar={toolbar}>
      {!ws ? (
        <div className="m-6 h-[60vh] animate-pulse rounded-2xl bg-white/70" />
      ) : (
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-2 py-1.5">
            <span className="w-16 shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-center text-xs font-bold text-slate-600" aria-label="Selected cell">{address(focus.r, focus.c)}</span>
            <span className="text-sm font-semibold italic text-slate-400">fx</span>
            <input
              aria-label="Formula bar"
              value={editing ?? rawInput(activeCell)}
              onFocus={() => { if (editing === null) setEditing(rawInput(activeCell)); }}
              onChange={(event) => setEditing(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value); }
                if (event.key === 'Escape') { setEditing(null); gridRef.current?.focus(); }
              }}
              className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 font-mono text-sm outline-none focus:border-emerald-500"
            />
          </div>
          <div
            ref={gridRef}
            tabIndex={0}
            role="grid"
            aria-label={`Sheet ${ws.name}`}
            data-ajn-xlsx-grid="true"
            onKeyDown={onGridKey}
            onPaste={(event) => { if (editing === null) { event.preventDefault(); pasteText(event.clipboardData.getData('text/plain')); } }}
            onScroll={(event) => { const el = event.currentTarget; setScroll({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight }); }}
            className="relative min-h-0 flex-1 overflow-auto bg-slate-50 outline-none"
          >
            <div style={{ width: totalW + HEADER_W, height: totalH + HEADER_H, position: 'relative' }}>
              <div
                className="absolute"
                style={{ left: HEADER_W, top: HEADER_H, width: totalW, height: totalH }}
                onPointerDown={(event) => {
                  if (editing !== null) commit(editorRef.current?.value ?? editing, null);
                  const p = cellFromPoint(event);
                  dragging.current = true;
                  if (event.shiftKey) setFocus(p); else { setAnchor(p); setFocus(p); }
                  gridRef.current?.focus();
                }}
                onPointerMove={(event) => { if (dragging.current && event.buttons) setFocus(cellFromPoint(event)); }}
                onPointerUp={() => { dragging.current = false; }}
                onDoubleClick={() => setEditing(rawInput(activeCell))}
              >
                {cellsOut}
                <div className="pointer-events-none absolute border-2 border-emerald-600 bg-emerald-500/10" style={selBox} />
                <div className="pointer-events-none absolute border-2 border-emerald-700" style={focusBox} />
                {editing !== null && (
                  <input
                    ref={editorRef}
                    autoFocus
                    aria-label="Cell editor"
                    value={editing}
                    onChange={(event) => setEditing(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value, { r: event.shiftKey ? -1 : 1, c: 0 }); }
                      else if (event.key === 'Tab') { event.preventDefault(); commit(event.currentTarget.value, { r: 0, c: event.shiftKey ? -1 : 1 }); }
                      else if (event.key === 'Escape') { setEditing(null); gridRef.current?.focus(); }
                    }}
                    className="absolute z-10 border-2 border-emerald-700 bg-white px-1 text-[13px] shadow-lg outline-none"
                    style={{ left: focusBox.left, top: focusBox.top, minWidth: Math.max(focusBox.width, 120), height: Math.max(focusBox.height, 26) }}
                  />
                )}
              </div>
              {/* column headers (follow the scroll position) */}
              <div className="absolute left-0 z-20 h-6" style={{ top: scroll.top, width: totalW + HEADER_W }}>
                {Array.from({ length: visible.c2 - visible.c1 + 1 }, (_, i) => visible.c1 + i).map((c) => (
                  <div key={c} className={`absolute top-0 flex h-6 items-center justify-center border-b border-r border-slate-300 text-[11px] font-semibold ${c >= sel.c1 && c <= sel.c2 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`} style={{ left: HEADER_W + dims.colX[c - 1], width: dims.colX[c] - dims.colX[c - 1] }} onPointerDown={() => { setAnchor({ r: 1, c }); setFocus({ r: dims.rows, c }); }}>
                    {indexToCol(c)}
                    <span className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-emerald-500" onPointerDown={(event) => startResize(event, 'col', c)} />
                  </div>
                ))}
              </div>
              {/* row headers */}
              <div className="absolute z-10 w-[46px]" style={{ left: scroll.left, top: HEADER_H, height: totalH }}>
                {Array.from({ length: visible.r2 - visible.r1 + 1 }, (_, i) => visible.r1 + i).map((r) => (
                  <div key={r} className={`absolute left-0 flex w-[46px] items-center justify-center border-b border-r border-slate-300 text-[11px] font-semibold ${r >= sel.r1 && r <= sel.r2 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`} style={{ top: dims.rowY[r - 1], height: dims.rowY[r] - dims.rowY[r - 1] }} onPointerDown={() => { setAnchor({ r, c: 1 }); setFocus({ r, c: dims.cols }); }}>
                    {r}
                    <span className="absolute bottom-0 left-0 h-1.5 w-full cursor-row-resize hover:bg-emerald-500" onPointerDown={(event) => startResize(event, 'row', r)} />
                  </div>
                ))}
              </div>
              <div className="absolute z-30 h-6 w-[46px] border-b border-r border-slate-300 bg-slate-100" style={{ left: scroll.left, top: scroll.top }} />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-slate-200 bg-white px-2 py-1" role="tablist" aria-label="Sheets">
            {wb!.worksheets.map((sheet, index) => sheet.state === 'hidden' ? null : renaming === index ? (
              <input key={sheet.id} autoFocus defaultValue={sheet.name} aria-label="Sheet name" onBlur={(event) => renameSheet(index, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') renameSheet(index, event.currentTarget.value); if (event.key === 'Escape') setRenaming(null); }} className="h-8 w-28 rounded-lg border border-emerald-400 px-2 text-xs" />
            ) : (
              <button key={sheet.id} type="button" role="tab" aria-selected={index === sheetIndex} onClick={() => { setSheetIndex(index); setAnchor({ r: 1, c: 1 }); setFocus({ r: 1, c: 1 }); setEditing(null); }} onDoubleClick={() => setRenaming(index)} className={`h-8 shrink-0 rounded-lg px-3 text-xs font-semibold ${index === sheetIndex ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{sheet.name}</button>
            ))}
            <IconButton title="Add sheet" onClick={addSheet}><Plus className="h-4 w-4" /></IconButton>
          </div>
        </div>
      )}
    </OfficeShell>
  );
}

/**
 * ExcelJS cannot read drawings that hold charts. Remove chart anchors (pictures
 * stay) and drop drawings that end up empty, then hand the package to ExcelJS.
 * The user is warned that charts are not kept.
 */
async function withoutCharts(zip: import('jszip'), dropAll = false): Promise<ArrayBuffer> {
  const drawings = Object.keys(zip.files).filter((n) => /^xl\/drawings\/drawing\d+\.xml$/.test(n));
  const emptied = new Set<string>();
  for (const path of drawings) {
    const doc = await readXml(zip, path);
    if (!doc) continue;
    const anchors = Array.from(doc.documentElement.children);
    let removed = 0;
    // Files from other tools may use a default namespace instead of the xdr: prefix.
    for (const anchor of anchors) if (dropAll || anchor.getElementsByTagNameNS('*', 'graphicFrame').length) { anchor.remove(); removed += 1; }
    if (!removed) continue;
    if (!doc.documentElement.children.length) {
      // An empty drawing part breaks the engine: remove it completely.
      emptied.add(path.split('/').pop()!);
      zip.remove(path);
      zip.remove(path.replace('drawings/', 'drawings/_rels/') + '.rels');
    } else writeXml(zip, path, doc);
  }
  if (emptied.size) {
    const ct = await readXml(zip, '[Content_Types].xml');
    if (ct) {
      for (const o of Array.from(ct.getElementsByTagName('Override'))) if (emptied.has((o.getAttribute('PartName') ?? '').split('/').pop() ?? '')) o.remove();
      writeXml(zip, '[Content_Types].xml', ct);
    }
  }
  if (emptied.size) {
    for (const relsPath of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/_rels\/.*\.rels$/.test(n))) {
      const rels = await readXml(zip, relsPath);
      if (!rels) continue;
      const dropIds: string[] = [];
      for (const rel of Array.from(rels.getElementsByTagName('Relationship'))) {
        if (emptied.has((rel.getAttribute('Target') ?? '').split('/').pop() ?? '')) { dropIds.push(rel.getAttribute('Id') ?? ''); rel.remove(); }
      }
      if (!dropIds.length) continue;
      writeXml(zip, relsPath, rels);
      const sheetPath = relsPath.replace('_rels/', '').replace(/\.rels$/, '');
      const sheet = await readXml(zip, sheetPath);
      if (sheet) {
        for (const d of Array.from(sheet.getElementsByTagNameNS('*', 'drawing'))) if (dropIds.includes(d.getAttribute('r:id') ?? '')) d.remove();
        writeXml(zip, sheetPath, sheet);
      }
    }
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

function colIndex(letters: string) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
