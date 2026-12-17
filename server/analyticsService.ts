import { getUpstashRedisConfig } from './env.js';
import { ALLOWED_INTERNAL_ROUTES } from './seoValidation.js';

export const ALLOWED_TOOL_IDS = [
  'merge-pdf',
  'split-pdf',
  'compress-pdf',
  'jpg-to-pdf',
  'pdf-to-jpg',
  'text-to-pdf',
  'edit-pdf',
  'sign-pdf',
  'organize-pdf',
  'rotate-pdf',
  'watermark-pdf',
  'add-page-numbers',
  'resize-image',
  'fill-pdf-form',
  'scan-to-pdf',
  'protect-pdf',
  'unlock-pdf',
  'ocr-pdf',
  'repair-pdf',
  'crop-pdf',
  'compare-pdf',
] as const;

export type AllowedToolId = (typeof ALLOWED_TOOL_IDS)[number];

const BOT_UA_PATTERN =
  /\b(bot|crawler|spider|slurp|bingpreview|facebookexternalhit|lighthouse|headlesschrome|puppeteer|playwright|curl|wget|python-requests|go-http-client|uptime|pingdom|ahrefs|semrush|mj12bot|yandex|baidu|duckduckbot|googlebot|bytespider)\b/i;

export function isLikelyBotUserAgent(userAgent: string | undefined): boolean {
  // Inspect in memory only — NEVER log, store, or return user-agent strings
  if (!userAgent) return false;
  return BOT_UA_PATTERN.test(userAgent);
}

export function normalizeAllowedPublicPath(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.length > 180) return null;
  const withoutQuery = trimmed.split(/[?#]/)[0];
  const normalized = withoutQuery === '/' ? '/' : withoutQuery.replace(/\/+$/, '');

  if (ALLOWED_INTERNAL_ROUTES.has(normalized)) {
    return normalized;
  }
  if (/^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    return normalized;
  }
  return null;
}

export function validateTrackPayload(body: unknown):
  | { ok: true; event: { type: 'pageview'; path: string } | { type: 'tool_run'; tool: AllowedToolId; files: number; pages: number } }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid event payload.' };
  }

  const record = body as Record<string, unknown>;
  const type = record.type;

  if (type === 'pageview') {
    const path = normalizeAllowedPublicPath(record.path ?? record.page);
    if (!path) {
      return { ok: false, error: 'Path is not an allowed public page.' };
    }
    return { ok: true, event: { type: 'pageview', path } };
  }

  if (type === 'tool_run') {
    const tool = typeof record.tool === 'string' ? record.tool.trim() : '';
    if (!(ALLOWED_TOOL_IDS as readonly string[]).includes(tool)) {
      return { ok: false, error: 'Tool name is not allowed.' };
    }
    const filesRaw = Number(record.files);
    const pagesRaw = Number(record.pages);
    if (!Number.isInteger(filesRaw) || filesRaw < 1 || filesRaw > 500) {
      return { ok: false, error: 'Invalid files count.' };
    }
    if (!Number.isInteger(pagesRaw) || pagesRaw < 0 || pagesRaw > 50000) {
      return { ok: false, error: 'Invalid pages count.' };
    }
    return {
      ok: true,
      event: {
        type: 'tool_run',
        tool: tool as AllowedToolId,
        files: filesRaw,
        pages: pagesRaw,
      },
    };
  }

  return { ok: false, error: 'Unsupported event type.' };
}

export function getUtcDateString(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

async function upstashPipeline(commands: Array<Array<string | number>>): Promise<Array<{ result: unknown }> | null> {
  const cfg = getUpstashRedisConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) return null;
    return (await res.json()) as Array<{ result: unknown }>;
  } catch {
    return null;
  }
}

const RETENTION_SECONDS = 400 * 86400;

export async function recordTrackEvent(
  event:
    | { type: 'pageview'; path: string }
    | { type: 'tool_run'; tool: AllowedToolId; files: number; pages: number }
): Promise<{ stored: boolean; reason?: string }> {
  const redis = getUpstashRedisConfig();
  if (!redis) {
    return { stored: false, reason: 'analytics_store_not_configured' };
  }

  const today = getUtcDateString(0);
  if (event.type === 'pageview') {
    const key = `ajn:pv:${today}`;
    const res = await upstashPipeline([
      ['HINCRBY', key, event.path, 1],
      ['EXPIRE', key, RETENTION_SECONDS],
      ['SADD', 'ajn:pv:dates', today],
    ]);
    return { stored: Boolean(res), reason: res ? undefined : 'upstash_write_failed' };
  }

  const key = `ajn:tool:${today}`;
  const res = await upstashPipeline([
    ['HINCRBY', key, `${event.tool}:runs`, 1],
    ['HINCRBY', key, `${event.tool}:files`, event.files],
    ['HINCRBY', key, `${event.tool}:pages`, event.pages],
    ['EXPIRE', key, RETENTION_SECONDS],
    ['SADD', 'ajn:tool:dates', today],
  ]);
  return { stored: Boolean(res), reason: res ? undefined : 'upstash_write_failed' };
}

export interface DailyStatRow {
  date: string;
  page: string;
  views: number;
}

export interface ToolStatRow {
  date: string;
  tool: AllowedToolId;
  runs: number;
  files_count: number;
  pages_count: number;
}

export function parseDateRange(query: Record<string, string | undefined>): {
  from: string;
  to: string;
  range: string;
} {
  const today = getUtcDateString(0);
  const range = (query.range || '30d').toLowerCase();

  if (range === 'today') {
    return { from: today, to: today, range: 'today' };
  }
  if (range === '7d') {
    return { from: getUtcDateString(-6), to: today, range: '7d' };
  }
  if (range === 'custom') {
    const fromRaw = query.from || '';
    const toRaw = query.to || '';
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (isoDate.test(fromRaw) && isoDate.test(toRaw) && fromRaw <= toRaw) {
      return { from: fromRaw, to: toRaw, range: 'custom' };
    }
  }
  return { from: getUtcDateString(-29), to: today, range: '30d' };
}

function parseRedisHashArray(raw: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length - 1; i += 2) {
      map[String(raw[i])] = String(raw[i + 1]);
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      map[k] = String(v);
    }
  }
  return map;
}

export async function fetchAnalyticsData(from: string, to: string): Promise<{
  configured: boolean;
  error: string | null;
  dailyStats: DailyStatRow[];
  toolStats: ToolStatRow[];
  allTimeTotals: {
    totalViews: number;
    viewsToday: number;
    viewsLast7Days: number;
    viewsLast30Days: number;
    totalToolRuns: number;
    toolRunsToday: number;
  };
}> {
  const emptyTotals = {
    totalViews: 0,
    viewsToday: 0,
    viewsLast7Days: 0,
    viewsLast30Days: 0,
    totalToolRuns: 0,
    toolRunsToday: 0,
  };

  if (!getUpstashRedisConfig()) {
    return {
      configured: false,
      error: null,
      dailyStats: [],
      toolStats: [],
      allTimeTotals: emptyTotals,
    };
  }

  const dateLists = await upstashPipeline([
    ['SMEMBERS', 'ajn:pv:dates'],
    ['SMEMBERS', 'ajn:tool:dates'],
  ]);
  if (!dateLists) {
    return {
      configured: true,
      error: 'Unable to read aggregate analytics from Upstash Redis.',
      dailyStats: [],
      toolStats: [],
      allTimeTotals: emptyTotals,
    };
  }

  const pvDates = Array.isArray(dateLists[0]?.result)
    ? (dateLists[0].result as string[]).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
    : [];
  const toolDates = Array.isArray(dateLists[1]?.result)
    ? (dateLists[1].result as string[]).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
    : [];

  const commands: Array<Array<string>> = [
    ...pvDates.map((d) => ['HGETALL', `ajn:pv:${d}`]),
    ...toolDates.map((d) => ['HGETALL', `ajn:tool:${d}`]),
  ];

  const hashResults = commands.length > 0 ? await upstashPipeline(commands) : [];
  if (!hashResults) {
    return {
      configured: true,
      error: 'Unable to load aggregate counters from Upstash Redis.',
      dailyStats: [],
      toolStats: [],
      allTimeTotals: emptyTotals,
    };
  }

  const allDaily: DailyStatRow[] = [];
  pvDates.forEach((date, idx) => {
    const map = parseRedisHashArray(hashResults[idx]?.result);
    for (const [page, val] of Object.entries(map)) {
      const views = Number(val) || 0;
      if (views > 0) allDaily.push({ date, page, views });
    }
  });

  const allTools: ToolStatRow[] = [];
  toolDates.forEach((date, idx) => {
    const map = parseRedisHashArray(hashResults[pvDates.length + idx]?.result);
    for (const tool of ALLOWED_TOOL_IDS) {
      const runs = Number(map[`${tool}:runs`] || 0);
      const files_count = Number(map[`${tool}:files`] || 0);
      const pages_count = Number(map[`${tool}:pages`] || 0);
      if (runs > 0 || files_count > 0 || pages_count > 0) {
        allTools.push({ date, tool, runs, files_count, pages_count });
      }
    }
  });

  const today = getUtcDateString(0);
  const last7 = getUtcDateString(-6);
  const last30 = getUtcDateString(-29);

  let totalViews = 0;
  let viewsToday = 0;
  let viewsLast7Days = 0;
  let viewsLast30Days = 0;

  for (const row of allDaily) {
    totalViews += row.views;
    if (row.date === today) viewsToday += row.views;
    if (row.date >= last7 && row.date <= today) viewsLast7Days += row.views;
    if (row.date >= last30 && row.date <= today) viewsLast30Days += row.views;
  }

  let totalToolRuns = 0;
  let toolRunsToday = 0;
  for (const row of allTools) {
    totalToolRuns += row.runs;
    if (row.date === today) toolRunsToday += row.runs;
  }

  return {
    configured: true,
    error: null,
    dailyStats: allDaily.filter((r) => r.date >= from && r.date <= to),
    toolStats: allTools.filter((r) => r.date >= from && r.date <= to),
    allTimeTotals: {
      totalViews,
      viewsToday,
      viewsLast7Days,
      viewsLast30Days,
      totalToolRuns,
      toolRunsToday,
    },
  };
}

export function aggregateDailyViews(rows: DailyStatRow[], from: string, to: string): Array<{ date: string; views: number }> {
  const byDate = new Map<string, number>();
  for (const r of rows) {
    byDate.set(r.date, (byDate.get(r.date) || 0) + r.views);
  }

  const result: Array<{ date: string; views: number }> = [];
  const cursor = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  let safety = 0;
  while (cursor <= end && safety < 400) {
    const iso = cursor.toISOString().slice(0, 10);
    result.push({ date: iso, views: byDate.get(iso) || 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety++;
  }
  return result;
}

export function aggregateViewsByPage(rows: DailyStatRow[]): Array<{ page: string; views: number }> {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.page, (map.get(r.page) || 0) + r.views);
  }
  return [...map.entries()]
    .map(([page, views]) => ({ page, views }))
    .sort((a, b) => b.views - a.views);
}

export function aggregateToolStats(rows: ToolStatRow[]): Array<{
  tool: AllowedToolId;
  runs: number;
  filesCount: number;
  pagesCount: number;
}> {
  const map = new Map<AllowedToolId, { runs: number; filesCount: number; pagesCount: number }>();
  for (const tool of ALLOWED_TOOL_IDS) {
    map.set(tool, { runs: 0, filesCount: 0, pagesCount: 0 });
  }
  for (const r of rows) {
    const entry = map.get(r.tool);
    if (entry) {
      entry.runs += r.runs;
      entry.filesCount += r.files_count;
      entry.pagesCount += r.pages_count;
    }
  }
  return [...map.entries()]
    .map(([tool, stats]) => ({ tool, ...stats }))
    .sort((a, b) => b.runs - a.runs);
}

export function aggregateDailyToolRuns(rows: ToolStatRow[], from: string, to: string): Array<{
  date: string;
  runs: number;
  filesCount: number;
  pagesCount: number;
}> {
  const byDate = new Map<string, { runs: number; filesCount: number; pagesCount: number }>();
  for (const r of rows) {
    const cur = byDate.get(r.date) || { runs: 0, filesCount: 0, pagesCount: 0 };
    cur.runs += r.runs;
    cur.filesCount += r.files_count;
    cur.pagesCount += r.pages_count;
    byDate.set(r.date, cur);
  }

  const result: Array<{ date: string; runs: number; filesCount: number; pagesCount: number }> = [];
  const cursor = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  let safety = 0;
  while (cursor <= end && safety < 400) {
    const iso = cursor.toISOString().slice(0, 10);
    const val = byDate.get(iso) || { runs: 0, filesCount: 0, pagesCount: 0 };
    result.push({ date: iso, ...val });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety++;
  }
  return result;
}
