export type TrackableTool =
  | 'merge-pdf'
  | 'split-pdf'
  | 'compress-pdf'
  | 'jpg-to-pdf'
  | 'pdf-to-jpg'
  | 'text-to-pdf'
  | 'edit-pdf'
  | 'sign-pdf'
  | 'organize-pdf'
  | 'rotate-pdf'
  | 'watermark-pdf'
  | 'add-page-numbers'
  | 'resize-image'
  | 'fill-pdf-form'
  | 'scan-to-pdf'
  | 'protect-pdf'
  | 'unlock-pdf'
  | 'ocr-pdf'
  | 'repair-pdf'
  | 'crop-pdf'
  | 'compare-pdf';

const TRACK_ENDPOINT = '/api/track';

function isClientTrackingEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return import.meta.env.VITE_ANALYTICS_ENABLED === 'true';
}

function sendAnalyticsEvent(payload: Record<string, unknown>): void {
  if (!isClientTrackingEnabled()) return;

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      const queued = navigator.sendBeacon(TRACK_ENDPOINT, blob);
      if (queued) return;
    }

    if (typeof fetch === 'function') {
      void fetch(TRACK_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        credentials: 'omit',
      }).catch(() => undefined);
    }
  } catch {
    // Tracking is strictly non-blocking and must never impact PDF tools or UI.
  }
}

export function trackPageView(pathname: string): void {
  if (!pathname || !pathname.startsWith('/')) return;
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  sendAnalyticsEvent({
    type: 'pageview',
    path: cleanPath,
  });
}

export function trackToolRun(tool: TrackableTool, filesCount: number, pagesCount = 0): void {
  const safeFiles = Number.isFinite(filesCount) ? Math.max(0, Math.min(200, Math.round(filesCount))) : 0;
  const safePages = Number.isFinite(pagesCount) ? Math.max(0, Math.min(10000, Math.round(pagesCount))) : 0;
  sendAnalyticsEvent({
    type: 'tool_run',
    tool,
    files: safeFiles,
    pages: safePages,
  });
}
