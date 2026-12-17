import { m } from 'framer-motion';

interface ProcessingProgressProps {
  progress: number;
  label: string;
  onCancel?: () => void;
}

export function ProcessingProgress({ progress, label, onCancel }: ProcessingProgressProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="py-10 px-4 sm:px-8 max-w-lg mx-auto text-center"
    >
      <div className="flex items-center justify-between text-sm font-medium text-gray-700 mb-2.5">
        <span className="truncate pr-3">{label || 'Processing in your browser...'}</span>
        <span className="tabular-nums text-brand font-semibold shrink-0">{clamped}%</span>
      </div>

      <div className="w-full h-3.5 bg-gray-100 rounded-full overflow-hidden border border-gray-200">
        <m.div
          className="h-full rounded-full bg-gradient-to-r from-brand via-brand-hover to-brand"
          initial={{ width: '0%' }}
          animate={{ width: `${clamped}%` }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        />
      </div>

      <p className="text-xs text-gray-500 mt-4">
        Processing locally on your device. Please keep this tab open.
      </p>

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="mt-4 min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        >
          Cancel
        </button>
      )}
    </div>
  );
}
