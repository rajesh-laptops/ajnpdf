/**
 * Shared editor controls: searchable font picker, font-size picker and a
 * color picker (palette, HEX/RGB, recent colors, eyedropper, opacity).
 */
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Pipette, Search } from 'lucide-react';
import { FONT_LIBRARY, FONT_SIZES, ensureFontLoaded, findFont, type FontEntry } from './fonts';

function usePopover(width = 288) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    // Panels are portalled to <body> with fixed positioning so they are never clipped
    // by scrolling panels or toolbars; near the bottom of the screen they open upwards.
    const place = () => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const w = Math.min(width, window.innerWidth - 24);
      const left = Math.max(12, Math.min(box.left, window.innerWidth - w - 12));
      const up = box.bottom > window.innerHeight * 0.58;
      setStyle(up ? { left, width: w, bottom: window.innerHeight - box.top + 6, maxHeight: box.top - 16 } : { left, width: w, top: box.bottom + 6, maxHeight: window.innerHeight - box.bottom - 16 });
    };
    place();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
  }, [open, width]);
  return { open, setOpen, ref, panelRef, style };
}

function Popover({ panelRef, style, children, label, role = 'dialog' }: { panelRef: React.RefObject<HTMLDivElement | null>; style: React.CSSProperties; children: ReactNode; label: string; role?: string }) {
  return createPortal(
    <div ref={panelRef} role={role} aria-label={label} style={style} className="fixed z-[400] flex animate-[ajnPop_.14s_ease-out] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 p-2 shadow-[0_18px_48px_rgba(15,23,42,.2)] backdrop-blur-xl">
      {children}
    </div>,
    document.body
  );
}


const cssFamily = (family: string) => {
  const entry = findFont(family);
  const fallback = entry?.category === 'serif' ? 'serif' : entry?.category === 'mono' ? 'monospace' : 'sans-serif';
  return `"${family}", ${fallback}`;
};

const GROUPS: Array<{ title: string; filter: (entry: FontEntry) => boolean; note: string }> = [
  { title: 'Open fonts', filter: (entry) => entry.kind === 'web', note: 'Exact font embedded in PDF' },
  { title: 'Office & system', filter: (entry) => entry.kind === 'system', note: 'Saved as closest PDF font' },
  { title: 'Telugu', filter: (entry) => entry.kind === 'script', note: 'Saved as sharp image' },
];

export function FontSelect({ value, detected, onChange, compact = false }: { value: string; detected?: string; onChange: (family: string) => void; compact?: boolean }) {
  const { open, setOpen, ref, panelRef, style } = usePopover(288);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open) return;
    setQuery('');
    for (const entry of FONT_LIBRARY) if (entry.kind !== 'system') void ensureFontLoaded(entry.family);
  }, [open]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FONT_LIBRARY.filter((entry) => !q || entry.family.toLowerCase().includes(q));
  }, [query]);
  const pick = (family: string) => {
    void ensureFontLoaded(family);
    onChange(family);
    setOpen(false);
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Font: ${value}`}
        onClick={() => setOpen(!open)}
        className={`flex h-10 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold text-slate-800 transition hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${compact ? 'max-w-[150px]' : ''}`}
      >
        <span className="min-w-0 flex-1 truncate" style={{ fontFamily: cssFamily(value) }}>{value}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      </button>
      {open && (
        <Popover panelRef={panelRef} style={style} label="Choose font">
          <label className="flex items-center gap-2 rounded-xl bg-slate-100 px-3">
            <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search fonts" aria-label="Search fonts" className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1" role="listbox">
            {detected && !findFont(detected) && (!query || detected.toLowerCase().includes(query.toLowerCase())) && (
              <FontRow family={detected} label={`${detected} · in document`} active={value === detected} onPick={pick} />
            )}
            {GROUPS.map((group) => {
              const items = matches.filter(group.filter);
              if (!items.length) return null;
              return (
                <div key={group.title} className="mt-1">
                  <p className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400" title={group.note}>{group.title}</p>
                  {items.map((entry) => <FontRow key={entry.family} family={entry.family} active={value === entry.family} onPick={pick} />)}
                </div>
              );
            })}
            {!matches.length && <p className="px-2 py-3 text-xs text-slate-500">No font found</p>}
          </div>
        </Popover>
      )}
    </div>
  );
}

function FontRow({ family, label, active, onPick }: { family: string; label?: string; active: boolean; onPick: (family: string) => void }) {
  return (
    <button type="button" role="option" aria-selected={active} onClick={() => onPick(family)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[15px] transition ${active ? 'bg-blue-50 text-blue-700' : 'text-slate-800 hover:bg-slate-100'}`}>
      <span className="min-w-0 flex-1 truncate" style={{ fontFamily: cssFamily(family) }}>{label ?? family}</span>
      {active && <Check className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}

export function SizeSelect({ value, onChange, min = 4, max = 400 }: { value: number; onChange: (size: number) => void; min?: number; max?: number }) {
  const { open, setOpen, ref, panelRef, style } = usePopover(112);
  const [draft, setDraft] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => setDraft(String(Math.round(value * 10) / 10)), [value]);
  const commit = (next: number) => {
    if (!Number.isFinite(next)) return;
    onChange(Math.max(min, Math.min(max, Math.round(next * 10) / 10)));
  };
  return (
    <div ref={ref} className="relative">
      <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-blue-500/30">
        <input
          value={draft}
          inputMode="decimal"
          aria-label="Font size"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => commit(Number(draft))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(Number(draft));
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              commit(value + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 4 : 1));
            }
          }}
          className="h-full w-12 min-w-0 flex-1 rounded-l-xl bg-transparent px-2 text-sm font-semibold outline-none"
        />
        <button type="button" aria-label="Choose font size" onClick={() => setOpen(!open)} className="grid h-full w-8 place-items-center rounded-r-xl text-slate-400 hover:bg-slate-50">
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {open && (
        <Popover panelRef={panelRef} style={style} label="Font sizes" role="listbox">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {FONT_SIZES.map((size) => (
              <button key={size} type="button" role="option" aria-selected={Math.abs(size - value) < 0.05} onClick={() => { commit(size); setOpen(false); }} className={`block w-full rounded-lg px-3 py-1.5 text-left text-sm ${Math.abs(size - value) < 0.05 ? 'bg-blue-50 font-bold text-blue-700' : 'hover:bg-slate-100'}`}>
                {size}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

const PALETTE = [
  '#000000', '#374151', '#6b7280', '#d1d5db', '#ffffff', '#b91c1c', '#ef4444', '#f97316',
  '#f59e0b', '#facc15', '#16a34a', '#0d9488', '#0ea5e9', '#2563eb', '#1e3a8a', '#7c3aed',
];
const RECENT_KEY = 'ajn-recent-colors';
const readRecent = (): string[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((value) => /^#[0-9a-f]{6}$/i.test(value)).slice(0, 8) : [];
  } catch {
    return [];
  }
};
const pushRecent = (color: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([color, ...readRecent().filter((value) => value !== color)].slice(0, 8)));
  } catch {
    /* storage unavailable */
  }
};
const toRgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export function ColorPicker({
  value,
  onChange,
  label,
  opacity,
  onOpacityChange,
  allowNone = false,
  icon,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
  opacity?: number;
  onOpacityChange?: (opacity: number) => void;
  allowNone?: boolean;
  icon?: ReactNode;
}) {
  const { open, setOpen, ref, panelRef, style } = usePopover(288);
  const none = value === 'transparent';
  const hex = none ? '#ffffff' : value;
  const [hexDraft, setHexDraft] = useState(hex);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setHexDraft(hex), [hex]);
  useEffect(() => {
    if (open) setRecent(readRecent());
  }, [open]);
  const apply = (color: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    onChange(color.toLowerCase());
    pushRecent(color.toLowerCase());
  };
  const rgb = toRgb(hex);
  const eyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={`${label}: ${none ? 'none' : value}`} title={label} onClick={() => setOpen(!open)} className="flex h-10 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 hover:border-blue-300">
        {icon}
        <span className="h-6 w-6 shrink-0 rounded-lg border border-black/10 shadow-inner" style={{ background: none ? 'repeating-conic-gradient(#e5e7eb 0 25%, #fff 0 50%) 50% / 8px 8px' : value }} />
        <span className="min-w-0 flex-1 truncate text-left text-xs uppercase">{none ? 'None' : value}</span>
      </button>
      {open && (
        <Popover panelRef={panelRef} style={style} label={label}>
          <div className="overflow-y-auto">
          <div className="grid grid-cols-8 gap-1.5">
            {PALETTE.map((color) => (
              <button key={color} type="button" aria-label={color} onClick={() => apply(color)} className={`h-7 w-7 rounded-lg border shadow-sm transition hover:scale-110 ${color.toLowerCase() === hex.toLowerCase() && !none ? 'ring-2 ring-blue-500 ring-offset-1' : 'border-black/10'}`} style={{ background: color }} />
            ))}
          </div>
          {recent.length > 0 && (
            <div className="mt-2 flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-400">Recent</span>
              {recent.map((color) => <button key={color} type="button" aria-label={`Recent ${color}`} onClick={() => apply(color)} className="h-5 w-5 rounded-md border border-black/10" style={{ background: color }} />)}
            </div>
          )}
          <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
            <label className="flex items-center gap-1 rounded-xl border border-slate-200 px-2">
              <span className="text-[10px] font-bold text-slate-400">HEX</span>
              <input value={hexDraft} onChange={(event) => setHexDraft(event.target.value)} onBlur={() => apply(hexDraft.startsWith('#') ? hexDraft : `#${hexDraft}`)} onKeyDown={(event) => { if (event.key === 'Enter') apply(hexDraft.startsWith('#') ? hexDraft : `#${hexDraft}`); }} aria-label="HEX color" className="h-8 min-w-0 flex-1 bg-transparent text-xs font-semibold uppercase outline-none" />
            </label>
            <div className="flex gap-1">
              <label className="relative grid h-9 w-9 cursor-pointer place-items-center overflow-hidden rounded-xl border border-slate-200" title="Custom color">
                <span className="h-5 w-5 rounded-full" style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }} />
                <input type="color" value={hex} onChange={(event) => apply(event.target.value)} aria-label="Custom color" className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
              {eyeDropper && (
                <button
                  type="button"
                  title="Pick color from screen"
                  aria-label="Pick color from screen"
                  onClick={async () => {
                    try {
                      const picker = new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper();
                      const result = await picker.open();
                      apply(result.sRGBHex);
                    } catch {
                      /* cancelled */
                    }
                  }}
                  className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 hover:bg-slate-50"
                >
                  <Pipette className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1">
            {(['R', 'G', 'B'] as const).map((channel, index) => (
              <label key={channel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2">
                <span className="text-[10px] font-bold text-slate-400">{channel}</span>
                <input type="number" min={0} max={255} value={rgb[index]} aria-label={`${channel} value`} onChange={(event) => { const next = [...rgb] as [number, number, number]; next[index] = Number(event.target.value) || 0; apply(toHex(...next)); }} className="h-7 min-w-0 flex-1 bg-transparent text-xs font-semibold outline-none" />
              </label>
            ))}
          </div>
          {onOpacityChange && opacity !== undefined && (
            <label className="mt-2 flex items-center gap-2 text-[10px] font-bold uppercase text-slate-400">
              Opacity
              <input type="range" min={10} max={100} value={Math.round(opacity * 100)} onChange={(event) => onOpacityChange(Number(event.target.value) / 100)} className="flex-1 accent-blue-600" aria-label="Opacity" />
              <span className="w-8 text-right text-slate-600">{Math.round(opacity * 100)}%</span>
            </label>
          )}
          {allowNone && <button type="button" onClick={() => { onChange('transparent'); setOpen(false); }} className="mt-2 w-full rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">No color</button>}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** Crop an image by dragging a rectangle over it. Returns the crop as fractions of the image. */
export function CropDialog({ src, onCancel, onApply }: { src: string; onCancel: () => void; onApply: (crop: { x: number; y: number; width: number; height: number }) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const point = (event: React.PointerEvent) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)), y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)) };
  };
  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Crop image">
      <div className="w-full max-w-xl animate-[ajnPop_.16s_ease-out] rounded-3xl bg-white p-4 shadow-2xl">
        <p className="text-sm font-bold text-slate-900">Crop image</p>
        <p className="text-xs text-slate-500">Drag over the part you want to keep.</p>
        <div className="mt-3 grid place-items-center rounded-2xl bg-slate-100 p-2">
          <div
            ref={boxRef}
            className="relative touch-none select-none overflow-hidden"
            onPointerDown={(event) => {
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
              drag.current = point(event);
              setRect({ ...drag.current, width: 0, height: 0 });
            }}
            onPointerMove={(event) => {
              if (!drag.current) return;
              const p = point(event);
              setRect({ x: Math.min(p.x, drag.current.x), y: Math.min(p.y, drag.current.y), width: Math.abs(p.x - drag.current.x), height: Math.abs(p.y - drag.current.y) });
            }}
            onPointerUp={() => { drag.current = null; }}
          >
            <img src={src} alt="" draggable={false} className="block max-h-[56vh] max-w-full" />
            <div data-ajn-crop-rect="true" className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(15,23,42,.55)]" style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%` }} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" disabled={rect.width < 0.02 || rect.height < 0.02} onClick={() => onApply(rect)} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">Apply crop</button>
        </div>
      </div>
    </div>
  );
}
