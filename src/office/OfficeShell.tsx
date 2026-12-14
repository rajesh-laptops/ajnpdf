import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, Download, Loader2, Redo2, Undo2, X } from 'lucide-react';

export function IconButton({ title, onClick, active, disabled, children, className = '' }: { title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${active ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'} ${className}`}
    >
      {children}
    </button>
  );
}

export interface OfficeShellProps {
  kindLabel: string;
  accent: string;
  fileName: string;
  status: string;
  busy: boolean;
  dirty: boolean;
  warnings: string[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDownload: () => void;
  onClose: () => void;
  toolbar: ReactNode;
  sidebar?: ReactNode;
  children: ReactNode;
}

/** Full-screen frame shared by the Word, Excel and PowerPoint editors. */
export function OfficeShell(props: OfficeShellProps) {
  const { kindLabel, accent, fileName, status, busy, dirty, warnings, canUndo, canRedo, onUndo, onRedo, onDownload, onClose, toolbar, sidebar, children } = props;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      const typing = (event.target as HTMLElement | null)?.closest?.('[contenteditable="true"], input, textarea');
      if (key === 's') {
        event.preventDefault();
        onDownload();
      } else if (!typing && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) onRedo();
        else onUndo();
      } else if (!typing && key === 'y') {
        event.preventDefault();
        onRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDownload, onRedo, onUndo]);

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[radial-gradient(circle_at_top,#eef2ff_0,#e5e7eb_60%)] text-slate-900" role="dialog" aria-modal="true" aria-label={`Editing ${fileName}`} data-ajn-office-editor={kindLabel}>
      <header className="z-20 shrink-0 border-b border-white/60 bg-white/80 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2 px-2 sm:px-4">
          <IconButton title="Close editor" onClick={onClose}><X className="h-5 w-5" /></IconButton>
          <span className={`hidden h-8 shrink-0 items-center rounded-xl px-2 text-[11px] font-black text-white shadow sm:inline-flex ${accent}`}>{kindLabel}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{fileName}</p>
            <p className="truncate text-[11px] font-medium text-slate-400">{busy ? <span className="inline-flex items-center gap-1 text-blue-600"><Loader2 className="h-3 w-3 animate-spin" /> {status || 'Working…'}</span> : status || (dirty ? 'Unsaved changes' : 'No changes yet')}</p>
          </div>
          <IconButton title="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo}><Undo2 className="h-4 w-4" /></IconButton>
          <IconButton title="Redo (Ctrl+Y)" onClick={onRedo} disabled={!canRedo}><Redo2 className="h-4 w-4" /></IconButton>
          <button type="button" data-ajn-office-download="true" disabled={busy} onClick={onDownload} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 px-3 text-xs font-bold text-white shadow-[0_8px_20px_rgba(37,99,235,.28)] transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 sm:px-4">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span className="hidden sm:inline">Download</span>
          </button>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto border-t border-slate-100/80 px-2 py-1.5 [scrollbar-width:none] sm:px-4" role="toolbar" aria-label="Formatting">{toolbar}</div>
        {warnings.length > 0 && (
          <div className="flex items-start gap-2 border-t border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 sm:px-4" role="note" data-ajn-office-warnings="true">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{warnings.join(' · ')}</p>
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        {sidebar}
        <main className="relative min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}

export function Divider() {
  return <span className="mx-1 h-6 w-px shrink-0 bg-slate-200" aria-hidden="true" />;
}
