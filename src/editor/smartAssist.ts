/**
 * Smart Assist: on-device formatting suggestions for the PDF editor.
 *
 * Every suggestion is computed from the document itself (detected text boxes,
 * fonts, sizes, colours and margins) — no data leaves the browser and nothing is
 * applied until the user taps the suggestion.
 */

export interface AssistText {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  color: string;
  background: string;
  bold: boolean;
  italic: boolean;
  source: 'new' | 'replacement' | 'ocr';
  autoStyle?: boolean;
  sourceHitId?: string;
}

export interface AssistLine {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
}

export interface Suggestion {
  id: string;
  label: string;
  detail?: string;
  tone: 'fix' | 'tip';
  /** Object changes to apply when the user accepts (by object id). */
  patches: Array<{ id: string; patch: Partial<AssistText> }>;
  /** Special actions handled by the editor. */
  action?: 'rematch';
}

const luminance = (hex: string) => {
  const value = hex.replace('#', '');
  if (value.length !== 6) return 1;
  const channels = [0, 2, 4].map((i) => Number.parseInt(value.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

/** WCAG contrast ratio between two colours (1–21). */
export const contrastRatio = (a: string, b: string) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

/** Left edges that several lines on the page share (the page's margins and columns). */
export function commonMargins(lines: AssistLine[]): number[] {
  const xs = lines.map((line) => line.x).sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const x of xs) {
    const last = clusters[clusters.length - 1];
    if (last && x - last[last.length - 1] <= 1.5) last.push(x);
    else clusters.push([x]);
  }
  return clusters.filter((cluster) => cluster.length >= 2).map((cluster) => cluster.reduce((sum, x) => sum + x, 0) / cluster.length);
}

const round = (n: number) => Math.round(n * 10) / 10;

export function suggestionsFor(
  selected: AssistText[],
  context: { lines: AssistLine[]; pageWidth: number; pageHeight: number; fitScale: (item: AssistText) => number }
): Suggestion[] {
  const out: Suggestion[] = [];
  if (!selected.length) return out;
  const first = selected[0];

  // 1. Several texts selected: make them look the same.
  if (selected.length > 1) {
    const differs = selected.slice(1).filter((item) => item.fontFamily !== first.fontFamily || Math.abs(item.fontSize - first.fontSize) > 0.2 || item.color !== first.color || item.bold !== first.bold);
    if (differs.length) {
      out.push({
        id: 'match-selected',
        label: 'Match selected text',
        detail: `${first.fontFamily} ${round(first.fontSize)} pt`,
        tone: 'fix',
        patches: differs.map((item) => ({ id: item.id, patch: { fontFamily: first.fontFamily, fontSize: first.fontSize, color: first.color, bold: first.bold, italic: first.italic, autoStyle: false } })),
      });
    }
  }

  for (const item of selected.slice(0, 1)) {
    // 2. Edited source text drifted from the original style.
    if (item.sourceHitId && item.autoStyle === false) {
      out.push({ id: 'rematch', label: 'Auto match original', detail: 'Font, size and color', tone: 'fix', patches: [], action: 'rematch' });
    }

    // 3. Line up with the page's margins.
    const margins = commonMargins(context.lines);
    const nearest = margins.map((m) => ({ m, d: Math.abs(m - item.x) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d > 0.6 && nearest.d < 14) {
      out.push({ id: 'align-margin', label: 'Align with document', detail: `Move ${round(nearest.d)} pt to the margin`, tone: 'fix', patches: [{ id: item.id, patch: { x: nearest.m } }] });
    }

    // 4. Match the text around it (closest line above or below in the same column).
    const neighbours = context.lines
      .filter((line) => Math.abs(line.x - item.x) < 40 && Math.abs(line.y - item.y) > 1 && Math.abs(line.y - item.y) < Math.max(60, item.fontSize * 4))
      .sort((a, b) => Math.abs(a.y - item.y) - Math.abs(b.y - item.y));
    const neighbour = neighbours[0];
    if (neighbour && item.source === 'new' && (Math.abs(neighbour.fontSize - item.fontSize) > 0.5 || neighbour.bold !== item.bold)) {
      out.push({
        id: 'match-nearby',
        label: 'Match nearby text',
        detail: `${round(neighbour.fontSize)} pt${neighbour.bold ? ' bold' : ''}`,
        tone: 'tip',
        patches: [{ id: item.id, patch: { fontSize: neighbour.fontSize, bold: neighbour.bold } }],
      });
    }

    // 5. Readability: tiny text and weak contrast.
    if (item.fontSize < 7.5) {
      out.push({ id: 'size-up', label: 'Improve readability', detail: `Increase to 9 pt`, tone: 'tip', patches: [{ id: item.id, patch: { fontSize: 9 } }] });
    }
    const background = item.background === 'transparent' ? '#ffffff' : item.background;
    if (/^#[0-9a-f]{6}$/i.test(item.color) && /^#[0-9a-f]{6}$/i.test(background) && contrastRatio(item.color, background) < 4.5) {
      const better = luminance(background) > 0.4 ? '#111827' : '#ffffff';
      out.push({ id: 'contrast', label: 'Low contrast', detail: `Use ${better === '#111827' ? 'dark' : 'white'} text`, tone: 'fix', patches: [{ id: item.id, patch: { color: better } }] });
    }

    // 6. Text squeezed to fit its box.
    const fit = context.fitScale(item);
    if (fit < 0.85) {
      const room = context.pageWidth - 18 - item.x;
      if (room > item.width + 2) {
        out.push({ id: 'widen', label: `Text condensed ${Math.round((1 - fit) * 100)}%`, detail: 'Widen box to the margin', tone: 'fix', patches: [{ id: item.id, patch: { width: room } }] });
      } else {
        out.push({ id: 'shrink', label: `Text condensed ${Math.round((1 - fit) * 100)}%`, detail: `Use ${round(item.fontSize * Math.max(fit, 0.6))} pt instead`, tone: 'fix', patches: [{ id: item.id, patch: { fontSize: round(item.fontSize * Math.max(fit, 0.6)) } }] });
      }
    }

    // 7. Outside the page.
    if (item.x < 0 || item.y < 0 || item.x + item.width > context.pageWidth + 1 || item.y + item.height > context.pageHeight + 1) {
      out.push({
        id: 'inside',
        label: 'Partly off the page',
        detail: 'Move inside',
        tone: 'fix',
        patches: [{ id: item.id, patch: { x: Math.min(Math.max(0, item.x), Math.max(0, context.pageWidth - item.width)), y: Math.min(Math.max(0, item.y), Math.max(0, context.pageHeight - item.height)) } }],
      });
    }
  }
  return out;
}

export interface DocumentIssue {
  id: string;
  page: number;
  label: string;
  objectId: string;
  pageId: string;
}

/** Quick pre-download check over every edited text block. */
export function checkDocument(
  pages: Array<{ instanceId: string; texts: AssistText[]; width: number; height: number }>,
  fitScale: (item: AssistText) => number
): DocumentIssue[] {
  const issues: DocumentIssue[] = [];
  pages.forEach((page, index) => {
    for (const item of page.texts) {
      const at = { page: index + 1, objectId: item.id, pageId: page.instanceId };
      if (!item.text.trim() && item.source === 'new') issues.push({ ...at, id: `${item.id}-empty`, label: 'Empty text box' });
      if (fitScale(item) < 0.8) issues.push({ ...at, id: `${item.id}-fit`, label: `Text squeezed: "${item.text.slice(0, 24)}"` });
      const background = item.background === 'transparent' ? '#ffffff' : item.background;
      if (/^#[0-9a-f]{6}$/i.test(item.color) && /^#[0-9a-f]{6}$/i.test(background) && contrastRatio(item.color, background) < 3) issues.push({ ...at, id: `${item.id}-contrast`, label: `Hard to read: "${item.text.slice(0, 24)}"` });
      if (item.x + item.width > page.width + 1 || item.y < -1 || item.x < -1 || item.y + item.height > page.height + 1) issues.push({ ...at, id: `${item.id}-off`, label: `Off the page: "${item.text.slice(0, 24)}"` });
    }
  });
  return issues;
}
