import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchOverview } from '../api';
import { DailyLineChart, HorizontalBarChart } from '../components/Charts';
import { DateRangeBar } from '../components/DateRangeBar';
import type {
  AdminNavSection,
  DateRangeFilter,
  OverviewResponse,
} from '../types';

interface OverviewViewProps {
  rangeFilter: DateRangeFilter;
  onChangeRange: (next: DateRangeFilter) => void;
  onNavigate: (section: AdminNavSection) => void;
}

const EMPTY_ANALYTICS_COPY =
  'No analytics data recorded yet for the selected range.';

function formatShortTimestamp(iso: string | null): string {
  if (!iso) return 'Unpublished';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function OverviewView({
  rangeFilter,
  onChangeRange,
  onNavigate,
}: OverviewViewProps) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await fetchOverview(rangeFilter);
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [rangeFilter]
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void load(true);
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const metricCards = data
    ? [
        { label: 'Total page views', value: data.metrics.totalPageViews, accent: 'text-[#1F2421]' },
        { label: 'Page views today', value: data.metrics.pageViewsToday, accent: 'text-[#2D6A4F]' },
        { label: 'Views (last 7 days)', value: data.metrics.pageViewsLast7Days, accent: 'text-[#1F2421]' },
        { label: 'Views (last 30 days)', value: data.metrics.pageViewsLast30Days, accent: 'text-[#1F2421]' },
        { label: 'Total PDF tool runs', value: data.metrics.totalPdfToolRuns, accent: 'text-[#D96B27]' },
        { label: 'Tool runs today', value: data.metrics.toolRunsToday, accent: 'text-[#D96B27]' },
        { label: 'Blog posts published', value: data.metrics.blogPostsPublished, accent: 'text-[#2D6A4F]' },
        { label: 'Draft posts', value: data.metrics.draftPosts, accent: 'text-[#6D5BD0]' },
      ]
    : [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1F2421]">
            Overview
          </h1>
          <p className="mt-1 text-sm text-[#5C635F]">
            Aggregate site performance, PDF tool activity, and editorial publishing status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <DateRangeBar value={rangeFilter} onChange={onChangeRange} />
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#E6E4DF] bg-white text-xs font-medium text-[#1F2421] hover:bg-[#FAF9F6] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#FDF2EA] border border-[#D96B27]/30 px-4 py-3 text-sm text-[#9A4212]"
        >
          {error}
        </div>
      )}

      {/* 8 Metric Cards */}
      <section aria-label="Key metrics">
        {loading && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-[104px] rounded-2xl bg-white border border-[#E6E4DF] p-5 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {metricCards.map((card) => (
              <div
                key={card.label}
                className="rounded-2xl bg-white border border-[#E6E4DF] p-5 flex flex-col justify-between"
              >
                <span className="text-xs font-medium text-[#5C635F]">{card.label}</span>
                <span className={`mt-3 text-2xl sm:text-3xl font-bold font-mono tabular-nums ${card.accent}`}>
                  {card.value.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Daily Traffic + Tool Usage */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-[#E6E4DF] rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-[#1F2421]">Daily traffic</h2>
                <p className="text-xs text-[#5C635F] mt-0.5">
                  Aggregate anonymous page views per day
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-[#2D6A4F] hover:underline whitespace-nowrap"
              >
                Full analytics
              </button>
            </div>

            <DailyLineChart
              data={data.dailyTraffic.map((d) => ({ date: d.date, value: d.views }))}
              accentColor="#2D6A4F"
              fillColor="#ECF5F0"
              valueLabel="views"
              emptyMessage={EMPTY_ANALYTICS_COPY}
            />
          </section>

          <section className="lg:col-span-5 bg-white border border-[#E6E4DF] rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-[#1F2421]">Tool usage overview</h2>
                <p className="text-xs text-[#5C635F] mt-0.5">
                  Aggregate runs across all tools
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tools')}
                className="text-xs font-medium text-[#2D6A4F] hover:underline whitespace-nowrap"
              >
                PDF Tools
              </button>
            </div>

            <HorizontalBarChart
              items={data.toolUsage.map((t) => ({
                label: t.tool,
                value: t.runs,
                meta: `${t.filesCount.toLocaleString()} files`,
              }))}
              accentColor="#D96B27"
              emptyMessage={EMPTY_ANALYTICS_COPY}
            />
          </section>
        </div>
      )}

      {/* Top Pages, Recent Published Posts, Recent Activity */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="bg-white border border-[#E6E4DF] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[#1F2421]">Top pages</h2>
              <button
                type="button"
                onClick={() => onNavigate('pages')}
                className="text-xs font-medium text-[#2D6A4F] hover:underline"
              >
                All pages
              </button>
            </div>
            {data.topPages.length === 0 ? (
              <p className="text-sm text-[#5C635F] py-6">{EMPTY_ANALYTICS_COPY}</p>
            ) : (
              <div className="divide-y divide-[#E6E4DF]">
                {data.topPages.map((row) => (
                  <div
                    key={row.page}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="font-mono text-xs text-[#1F2421] truncate">{row.page}</span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#2D6A4F] shrink-0">
                      {row.views.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-[#E6E4DF] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[#1F2421]">Recently published posts</h2>
              <button
                type="button"
                onClick={() => onNavigate('blog')}
                className="text-xs font-medium text-[#2D6A4F] hover:underline"
              >
                Blog Manager
              </button>
            </div>
            <div className="divide-y divide-[#E6E4DF]">
              {data.recentPublished.map((post) => (
                <div key={post.id} className="py-2.5 space-y-1">
                  <p className="text-sm font-medium text-[#1F2421] leading-snug line-clamp-1">
                    {post.title}
                  </p>
                  <p className="text-xs text-[#5C635F] tabular-nums">
                    {post.category} · {formatShortTimestamp(post.publishedAt)} · {post.wordCount} words
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-[#E6E4DF] rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[#1F2421] mb-4">Recent dashboard activity</h2>
            {data.recentActivity.length === 0 ? (
              <p className="text-sm text-[#5C635F] py-6">
                No recorded activity yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E4DF]">
                {data.recentActivity.map((item) => (
                  <div key={item.id} className="py-2.5 space-y-0.5">
                    <p className="text-sm text-[#1F2421]">{item.summary}</p>
                    <p className="text-xs text-[#5C635F] font-mono">
                      {formatShortTimestamp(item.created_at)} · {item.entity_type}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
