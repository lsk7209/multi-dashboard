"use client";

import { useMemo, useState } from "react";
import type {
  DashboardSegment,
  EnrichedSiteStat,
  TrafficBreakdownMetric,
  CollectionSourceKey,
  CollectionSourceState,
  OperationalStatus,
  SegmentKey,
} from "../lib/dashboard-data";

type StatusFilter = "all" | OperationalStatus;
type MonetizationFilter =
  | "all"
  | "adsense_ok"
  | "adsense_missing"
  | "ads_txt_missing"
  | "monetization_issue";
type CollectionFilter =
  | "all"
  | `${CollectionSourceKey}:${Exclude<CollectionSourceState, "ok">}`;
type SortKey =
  | "site"
  | "priority"
  | "health"
  | "oneDayUsers"
  | "sevenDayUsers"
  | "thirtyDayUsers"
  | "change"
  | "gscClicks"
  | "gscImpressions"
  | "googleIndexed"
  | "indexPresence"
  | "topQueries"
  | "trafficBreakdown"
  | "ctr"
  | "adsense"
  | "adsTxt"
  | "position"
  | "lastScheduledAt"
  | "sitemapCollectedAt"
  | "status";
type SortDirection = "asc" | "desc";
type IndexPresenceEngineResult =
  NonNullable<EnrichedSiteStat["searchIndexPresence"]>["engines"]["google"];

const SITEMAP_COLLECTION_LAG_DAYS = 5;

const sortLabels: Record<SortKey, string> = {
  site: "사이트",
  priority: "우선순위",
  health: "점수",
  oneDayUsers: "1일 사용자",
  sevenDayUsers: "7일 사용자",
  thirtyDayUsers: "30일 사용자",
  change: "증감률",
  gscClicks: "GSC 클릭",
  gscImpressions: "GSC 노출",
  googleIndexed: "사이트맵 URL",
  topQueries: "대표 유입 키워드",
  trafficBreakdown: "GA4 breakdown",
  indexPresence: "site: 노출",
  ctr: "CTR",
  adsense: "AdSense",
  adsTxt: "ads.txt",
  position: "평균순위",
  lastScheduledAt: "예약글",
  sitemapCollectedAt: "사이트맵 수집일",
  status: "상태",
};

const statusLabels: Record<StatusFilter, string> = {
  all: "전체",
  normal: "정상",
  needsPermission: "권한 필요",
  apiError: "API 실패",
  processing: "재처리중",
  stale: "오래된 데이터",
};

const monetizationLabels: Record<MonetizationFilter, string> = {
  all: "전체",
  adsense_ok: "코드 연동",
  adsense_missing: "코드 미탐지",
  ads_txt_missing: "ads.txt 없음",
  monetization_issue: "수익화 이슈",
};

const collectionFilterLabels: Record<CollectionFilter, string> = {
  all: "전체",
  "ga4:stale": "GA4 지연",
  "ga4:error": "GA4 오류",
  "ga4:missing": "GA4 누락",
  "ga4:processing": "GA4 처리중",
  "gsc:stale": "GSC 지연",
  "gsc:error": "GSC 오류",
  "gsc:missing": "GSC 누락",
  "gsc:processing": "GSC 처리중",
  "sitemap:stale": "사이트맵 지연",
  "sitemap:error": "사이트맵 오류",
  "sitemap:missing": "사이트맵 누락",
  "sitemap:processing": "사이트맵 처리중",
  "adsense:stale": "AdSense 지연",
  "adsense:error": "AdSense 오류",
  "adsense:missing": "AdSense 누락",
  "adsense:processing": "AdSense 처리중",
  "adsTxt:stale": "ads.txt 지연",
  "adsTxt:error": "ads.txt 오류",
  "adsTxt:missing": "ads.txt 누락",
  "adsTxt:processing": "ads.txt 처리중",
};

const sortableHeaders: Array<{ key: SortKey; label: string }> = [
  { key: "site", label: "사이트" },
  { key: "health", label: "점수" },
  { key: "oneDayUsers", label: "1일" },
  { key: "sevenDayUsers", label: "7일" },
  { key: "thirtyDayUsers", label: "30일" },
  { key: "change", label: "증감" },
  { key: "gscClicks", label: "GSC 클릭" },
  { key: "gscImpressions", label: "GSC 노출" },
  { key: "googleIndexed", label: "사이트맵 URL" },
  { key: "topQueries", label: "유입 키워드" },
  { key: "trafficBreakdown", label: "GA4 breakdown" },
  { key: "indexPresence", label: "site: 노출" },
  { key: "ctr", label: "CTR" },
  { key: "adsense", label: "AdSense" },
  { key: "adsTxt", label: "ads.txt" },
  { key: "position", label: "평균순위" },
  { key: "lastScheduledAt", label: "예약글" },
  { key: "sitemapCollectedAt", label: "사이트맵 수집일" },
  { key: "status", label: "상태" },
];

export function SiteStatsTable({
  stats,
  failedCount,
  segments,
  readOnlyBlocked = false,
}: {
  stats: EnrichedSiteStat[];
  failedCount: number;
  segments: DashboardSegment[];
  readOnlyBlocked?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [monetizationFilter, setMonetizationFilter] =
    useState<MonetizationFilter>("all");
  const [collectionFilter, setCollectionFilter] =
    useState<CollectionFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("priority");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [segmentKey, setSegmentKey] = useState<SegmentKey | "all">("all");

  const visibleStats = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const segmentIds = new Set(
      segments.find((segment) => segment.key === segmentKey)?.memberIds ?? [],
    );

    return stats
      .filter((stat) => segmentKey === "all" || segmentIds.has(stat.id))
      .filter((stat) => matchesQuery(stat, normalizedQuery))
      .filter((stat) => matchesStatus(stat, statusFilter))
      .filter((stat) => matchesMonetization(stat, monetizationFilter))
      .filter((stat) => matchesCollection(stat, collectionFilter))
      .sort((a, b) => compareStats(a, b, sortKey, sortDirection));
  }, [
    collectionFilter,
    monetizationFilter,
    query,
    segmentKey,
    segments,
    sortDirection,
    sortKey,
    stats,
    statusFilter,
  ]);

  function changeSort(nextSortKey: SortKey) {
    if (nextSortKey === sortKey) {
      setSortDirection((direction) => (direction === "desc" ? "asc" : "desc"));
      return;
    }

    setSortKey(nextSortKey);
    setSortDirection(getDefaultSortDirection(nextSortKey));
  }

  return (
    <article className="panel wide-panel stats-panel">
      <div className="panel-heading stats-heading">
        <div>
          <h2>사이트 탐색</h2>
          <p>세그먼트, 상태, 수익화 조건으로 사이트별 지표를 비교합니다.</p>
        </div>
        <span>{failedCount > 0 ? `확인 필요 ${failedCount}개` : "정상"}</span>
      </div>

      <SegmentTabs
        segments={segments}
        activeKey={segmentKey}
        totalCount={stats.length}
        onChange={setSegmentKey}
      />

      <div className="table-controls" aria-label="사이트 통계 필터">
        <label>
          <span>사이트 검색</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="도메인 또는 사이트명"
          />
        </label>
        <label>
          <span>상태</span>
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as StatusFilter)
            }
          >
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>수익화</span>
          <select
            value={monetizationFilter}
            onChange={(event) =>
              setMonetizationFilter(event.target.value as MonetizationFilter)
            }
          >
            {Object.entries(monetizationLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>수집 상태</span>
          <select
            value={collectionFilter}
            onChange={(event) =>
              setCollectionFilter(event.target.value as CollectionFilter)
            }
          >
            {Object.entries(collectionFilterLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>정렬</span>
          <select
            value={sortKey}
            onChange={(event) => {
              const nextSortKey = event.target.value as SortKey;
              setSortKey(nextSortKey);
              setSortDirection(getDefaultSortDirection(nextSortKey));
            }}
          >
            {Object.entries(sortLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <strong>{formatNumber(visibleStats.length)}개 표시</strong>
      </div>

      <TrafficKeywordLegend />

      <div className="stats-table-wrap">
        <table className="stats-table">
          <thead>
            <tr>
              <SortableHeader
                activeKey={sortKey}
                direction={sortDirection}
                label="사이트"
                sortKey="site"
                onSort={changeSort}
              />
              <SortableHeader
                activeKey={sortKey}
                direction={sortDirection}
                label="점수"
                sortKey="health"
                onSort={changeSort}
              />
              <th>추세</th>
              {sortableHeaders.slice(2).map((header) => (
                <SortableHeader
                  activeKey={sortKey}
                  direction={sortDirection}
                  key={header.key}
                  label={header.label}
                  sortKey={header.key}
                  onSort={changeSort}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleStats.length === 0 ? (
              <tr>
                <td className="table-empty" colSpan={18}>
                  조건에 맞는 사이트가 없습니다.
                </td>
              </tr>
            ) : (
              visibleStats.map((stat) => (
                <StatsRow
                  key={`${stat.id}-${stat.ga4PropertyId}`}
                  stat={stat}
                  readOnlyBlocked={readOnlyBlocked}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function TrafficKeywordLegend() {
  const items = [
    { className: "keyword-google", label: "G", text: "Google" },
    { className: "keyword-naver", label: "N", text: "Naver" },
    { className: "keyword-daum", label: "D/K", text: "Daum/Kakao" },
    { className: "keyword-bing", label: "B", text: "Bing" },
    { className: "keyword-youtube", label: "Y", text: "YouTube" },
  ];

  return (
    <div className="keyword-legend" aria-label="유입 키워드 소스 범례">
      {items.map((item) => (
        <span
          className={`keyword-legend-item ${item.className}`}
          key={item.text}
        >
          <b>{item.label}</b>
          <span>{item.text}</span>
        </span>
      ))}
    </div>
  );
}

function SortableHeader({
  activeKey,
  direction,
  label,
  sortKey,
  onSort,
}: {
  activeKey: SortKey;
  direction: SortDirection;
  label: string;
  sortKey: SortKey;
  onSort: (sortKey: SortKey) => void;
}) {
  const active = activeKey === sortKey;
  const ariaSort: "ascending" | "descending" | "none" = active
    ? direction === "asc"
      ? "ascending"
      : "descending"
    : "none";

  return (
    <th aria-sort={ariaSort}>
      <button
        className={active ? "table-sort active" : "table-sort"}
        title={`${sortLabels[sortKey]} 정렬`}
        onClick={() => onSort(sortKey)}
        type="button"
      >
        <span>{label}</span>
        <span aria-hidden>
          {active ? (direction === "asc" ? "↑" : "↓") : "↕"}
        </span>
      </button>
    </th>
  );
}

function SegmentTabs({
  segments,
  activeKey,
  totalCount,
  onChange,
}: {
  segments: DashboardSegment[];
  activeKey: SegmentKey | "all";
  totalCount: number;
  onChange: (key: SegmentKey | "all") => void;
}) {
  return (
    <div className="segment-tabs" aria-label="사이트 세그먼트">
      <button
        className={activeKey === "all" ? "active" : ""}
        type="button"
        onClick={() => onChange("all")}
      >
        전체 <strong>{formatNumber(totalCount)}</strong>
      </button>
      {segments.map((segment) => (
        <button
          className={activeKey === segment.key ? "active" : ""}
          key={segment.key}
          type="button"
          onClick={() => onChange(segment.key)}
        >
          {segment.label} <strong>{formatNumber(segment.count)}</strong>
        </button>
      ))}
    </div>
  );
}

function StatsRow({
  stat,
  readOnlyBlocked,
}: {
  stat: EnrichedSiteStat;
  readOnlyBlocked: boolean;
}) {
  return (
    <tr>
      <td>
        <div className="site-cell">
          <strong>{stat.name}</strong>
          <a href={stat.url} onClick={(event) => event.stopPropagation()}>
            {formatHost(stat.url)}
          </a>
          <DevelopmentPaths stat={stat} />
          {stat.duplicateCount ? (
            <span className="duplicate-note" title={formatDuplicateTitle(stat)}>
              중복 {stat.duplicateCount}개 숨김
            </span>
          ) : null}
        </div>
      </td>
      <td>
        <span className={getHealthClass(stat.health.grade)}>
          {stat.health.score}
        </span>
      </td>
      <td>
        <Sparkline values={stat.sparkline} />
      </td>
      <td>{formatNumber(stat.last1Days.activeUsers)}</td>
      <td>{formatNumber(stat.last7Days.activeUsers)}</td>
      <td>{formatNumber(stat.last30Days.activeUsers)}</td>
      <td>{formatChange(stat.trend.activeUsersChange)}</td>
      <td>{formatNumber(stat.gscLast7Days?.clicks ?? 0)}</td>
      <td>{formatNumber(stat.gscLast7Days?.impressions ?? 0)}</td>
      <td>
        {stat.googleSubmittedCount
          ? formatNumber(stat.googleSubmittedCount)
          : stat.googleIndexedCount
            ? formatNumber(stat.googleIndexedCount)
            : "—"}
      </td>
      <td>
        <TopQueriesCell stat={stat} />
      </td>
      <td>
        <TrafficBreakdownCell stat={stat} />
      </td>
      <td>
        <IndexPresenceCell stat={stat} readOnlyBlocked={readOnlyBlocked} />
      </td>
      <td>{formatPercent(stat.gscLast7Days?.ctr ?? 0)}</td>
      <td>
        <span
          className={getAdsenseBadgeClass(stat)}
          title={getAdsenseStatusTitle(stat, readOnlyBlocked)}
        >
          {getAdsenseStatusLabel(stat)}
        </span>
      </td>
      <td>
        <span
          className={getAdsTxtBadgeClass(stat)}
          title={getAdsTxtStatusTitle(stat, readOnlyBlocked)}
        >
          {getAdsTxtStatusLabel(stat)}
        </span>
      </td>
      <td>{formatPosition(stat.gscLast7Days?.position ?? 0)}</td>
      <td>
        <ScheduledPostCell stat={stat} />
      </td>
      <td>
        <SitemapCollectionCell stat={stat} />
      </td>
      <td>
        <span
          className={getBadgeClass(stat.operationalStatus)}
          title={formatOperationalStatusTitle(stat)}
        >
          {stat.statusLabel}
        </span>
      </td>
    </tr>
  );
}

function DevelopmentPaths({ stat }: { stat: EnrichedSiteStat }) {
  if (stat.developmentPaths.length === 0) {
    return (
      <span
        className="development-path development-path-missing"
        title={formatDevelopmentPathTitle(stat)}
      >
        dev: path missing
      </span>
    );
  }

  return (
    <>
      {stat.developmentPaths.map((path) =>
        path.kind === "github" ? (
          <a
            className="development-path development-path-github"
            href={path.path}
            key={`${path.label}-${path.path}`}
            onClick={(event) => event.stopPropagation()}
            rel="noreferrer"
            target="_blank"
            title={`${path.label} ${formatDevelopmentPathKind(path.kind)}: ${path.path}`}
          >
            {path.label}: {formatGitHubRepo(path.path)}
          </a>
        ) : (
          <span
            className={`development-path development-path-${path.kind}`}
            key={`${path.label}-${path.path}`}
            title={`${path.label} ${formatDevelopmentPathKind(path.kind)}: ${path.path}`}
          >
            {path.label}: {path.path}
          </span>
        ),
      )}
    </>
  );
}

function ScheduledPostCell({ stat }: { stat: EnrichedSiteStat }) {
  const count = stat.scheduledFutureCount;
  // count 미수집(undefined) → "-", 소진(0) → "소진", 보유(>0) → "N편"
  const hasData = count != null;
  const isFresh = (count != null && count > 0) || Boolean(stat.lastScheduledAt);
  const label = hasData
    ? count > 0
      ? `${count}편`
      : "소진"
    : stat.lastScheduledAt
      ? "예약"
      : "-";
  return (
    <span
      className={`collection-cell ${isFresh ? "collection-fresh" : "collection-missing"}`}
      title={formatScheduledPostTitle(stat)}
    >
      <strong>{label}</strong>
      <small>{formatScheduledDate(stat.lastScheduledAt)}</small>
    </span>
  );
}

function SitemapCollectionCell({ stat }: { stat: EnrichedSiteStat }) {
  const collectedAt = getSitemapCollectionValue(stat);

  return (
    <span
      className={`collection-cell ${getSitemapCollectionClass(stat)}`}
      title={formatSitemapCollectionTitle(stat)}
    >
      <strong>{getSitemapCollectionStatusLabel(stat)}</strong>
      <small>{formatShortDate(collectedAt)}</small>
    </span>
  );
}

function IndexPresenceCell({
  stat,
  readOnlyBlocked,
}: {
  stat: EnrichedSiteStat;
  readOnlyBlocked: boolean;
}) {
  const presence = stat.searchIndexPresence;
  if (!presence) {
    return (
      <span
        className="index-presence-empty"
        title={
          readOnlyBlocked
            ? "post-recovery 통과 전 실행 금지. site: 노출 상태는 읽기 전용으로만 확인하세요."
            : "아직 site: 검색 노출 수를 수집하지 않았습니다. pnpm index-presence:update 실행 후 갱신됩니다."
        }
      >
        -
      </span>
    );
  }

  const engines = [
    { key: "google" as const, label: "G" },
    { key: "naver" as const, label: "N" },
    { key: "daum" as const, label: "D" },
  ];

  return (
    <div
      className="index-presence-list"
      title={formatIndexPresenceTitle(stat)}
    >
      {engines.map((engine) => {
        const result = presence.engines[engine.key];
        return (
          <a
            className={`index-presence-chip index-presence-${result.status}`}
            href={result.queryUrl}
            key={engine.key}
            onClick={(event) => event.stopPropagation()}
            target="_blank"
            rel="noreferrer"
          >
            <b>{engine.label}</b>
            <span>{formatIndexPresenceValue(result)}</span>
          </a>
        );
      })}
    </div>
  );
}

function TopQueriesCell({ stat }: { stat: EnrichedSiteStat }) {
  const keywords = getTrafficKeywords(stat);
  if (keywords.length === 0) {
    return <span className="keyword-empty">-</span>;
  }

  return (
    <div className="keyword-list" title={formatTopQueriesTitle(stat)}>
      {keywords.slice(0, 3).map((keyword) => (
        <span
          className={`keyword-chip ${getTrafficSourceClass(keyword.source)}`}
          key={`${keyword.sourceMedium}-${keyword.keyword}`}
        >
          <b>{formatTrafficSourceLabel(keyword.source)}</b>
          <span>{keyword.keyword}</span>
          <small>{formatKeywordCount(keyword)}</small>
        </span>
      ))}
    </div>
  );
}

function TrafficBreakdownCell({ stat }: { stat: EnrichedSiteStat }) {
  const source = stat.ga4SourceMedium?.[0];
  const landing = stat.ga4LandingPages?.[0];
  if (!source && !landing) {
    return <span className="keyword-empty">-</span>;
  }

  return (
    <div className="keyword-list" title={formatTrafficBreakdownTitle(stat)}>
      {source ? (
        <span className="keyword-chip keyword-direct">
          <b>src</b>
          <span>{source.dimension}</span>
          <small>{formatTrafficBreakdownChange(source.activeUsersChange)}</small>
        </span>
      ) : null}
      {landing ? (
        <span className="keyword-chip keyword-other">
          <b>page</b>
          <span>{landing.dimension}</span>
          <small>{formatTrafficBreakdownChange(landing.activeUsersChange)}</small>
        </span>
      ) : null}
    </div>
  );
}

function getTrafficKeywords(stat: EnrichedSiteStat) {
  if (stat.trafficKeywords && stat.trafficKeywords.length > 0) {
    return stat.trafficKeywords;
  }

  return (stat.gscTopQueries ?? []).slice(0, 3).map((query) => ({
    keyword: query.query,
    source: "google",
    medium: "organic",
    sourceMedium: "google / organic",
    activeUsers: query.clicks,
    sessions: query.clicks,
    clicks: query.clicks,
    impressions: query.impressions,
    sourceType: "gsc" as const,
  }));
}

function getTrafficSourceClass(source: string): string {
  const normalized = source.toLowerCase();
  if (normalized.includes("naver") || normalized.includes("네이버")) {
    return "keyword-naver";
  }
  if (
    normalized.includes("daum") ||
    normalized.includes("kakao") ||
    normalized.includes("다음") ||
    normalized.includes("카카오")
  ) {
    return "keyword-daum";
  }
  if (normalized.includes("google")) {
    return "keyword-google";
  }
  if (normalized.includes("youtube")) {
    return "keyword-youtube";
  }
  if (normalized.includes("bing")) {
    return "keyword-bing";
  }
  if (normalized === "(direct)") {
    return "keyword-direct";
  }
  return "keyword-other";
}

function formatTrafficSourceLabel(source: string): string {
  const normalized = source.toLowerCase();
  if (normalized.includes("naver") || normalized.includes("네이버")) {
    return "N";
  }
  if (normalized.includes("daum") || normalized.includes("다음")) {
    return "D";
  }
  if (normalized.includes("kakao") || normalized.includes("카카오")) {
    return "K";
  }
  if (normalized.includes("google")) {
    return "G";
  }
  if (normalized.includes("youtube")) {
    return "Y";
  }
  if (normalized.includes("bing")) {
    return "B";
  }
  if (normalized === "(direct)") {
    return "직";
  }
  return "기";
}

function formatKeywordCount(
  keyword: ReturnType<typeof getTrafficKeywords>[number],
) {
  if (keyword.sourceType === "gsc") {
    return formatNumber(keyword.impressions ?? keyword.activeUsers);
  }
  return formatNumber(keyword.activeUsers);
}

function getKeywordSortValue(stat: EnrichedSiteStat): number {
  const keyword = getTrafficKeywords(stat)[0];
  if (!keyword) {
    return 0;
  }
  return keyword.sourceType === "gsc"
    ? (keyword.impressions ?? keyword.activeUsers)
    : keyword.activeUsers;
}

function getIndexPresenceSortValue(stat: EnrichedSiteStat): number {
  const engines = stat.searchIndexPresence?.engines;
  if (!engines) {
    return 0;
  }
  return Object.values(engines).reduce(
    (sum, result) => sum + (result.status === "ok" ? (result.count ?? 0) : 0),
    0,
  );
}

function formatIndexPresenceValue(result: IndexPresenceEngineResult): string {
  if (result.status === "ok") {
    return formatNumber(result.count ?? 0);
  }
  if (result.status === "not_checked") {
    return "-";
  }
  return "확인";
}

function formatIndexPresenceTitle(stat: EnrichedSiteStat): string {
  const presence = stat.searchIndexPresence;
  if (!presence) {
    return "site: 검색 노출 수 미수집";
  }
  return [
    `${presence.query} 기준 검색 노출 추정치`,
    `수집: ${formatShortDate(presence.checkedAt)}`,
    ...Object.values(presence.engines).map((result) => {
      const count =
        result.status === "ok" ? `${formatNumber(result.count ?? 0)}개` : result.status;
      const detail = result.error ? ` - ${result.error}` : "";
      return `${result.engine}: ${count}${detail}`;
    }),
  ].join("\n");
}

function matchesQuery(
  stat: EnrichedSiteStat,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) {
    return true;
  }

  return `${stat.name} ${stat.url} ${formatDevelopmentPathsForSearch(stat)} ${formatIndexPresenceForSearch(stat)} ${getTrafficKeywords(stat)
    .map((keyword) => `${keyword.keyword} ${keyword.sourceMedium}`)
    .join(" ")}`
    .toLowerCase()
    .includes(normalizedQuery);
}

function formatIndexPresenceForSearch(stat: EnrichedSiteStat): string {
  const presence = stat.searchIndexPresence;
  if (!presence) {
    return "";
  }
  return `${presence.host} ${presence.query} ${Object.values(presence.engines)
    .map((engine) => `${engine.engine} ${engine.status} ${engine.count ?? ""}`)
    .join(" ")}`;
}

function matchesStatus(
  stat: EnrichedSiteStat,
  statusFilter: StatusFilter,
): boolean {
  if (statusFilter === "all") {
    return true;
  }

  return stat.operationalStatus === statusFilter;
}

function matchesMonetization(
  stat: EnrichedSiteStat,
  monetizationFilter: MonetizationFilter,
): boolean {
  if (monetizationFilter === "all") {
    return true;
  }
  if (monetizationFilter === "adsense_ok") {
    return stat.adsenseStatus === "ok";
  }
  if (monetizationFilter === "adsense_missing") {
    return stat.adsenseStatus === "missing_config";
  }
  if (monetizationFilter === "ads_txt_missing") {
    return stat.adsTxtStatus === "missing_config";
  }
  return (
    stat.adsenseStatus === "missing_config" ||
    stat.adsTxtStatus === "missing_config"
  );
}

function matchesCollection(
  stat: EnrichedSiteStat,
  collectionFilter: CollectionFilter,
): boolean {
  if (collectionFilter === "all") {
    return true;
  }

  const [key, state] = collectionFilter.split(":") as [
    CollectionSourceKey,
    CollectionSourceState,
  ];
  return stat.collectionSources.some(
    (source) => source.key === key && source.state === state,
  );
}

function compareStats(
  a: EnrichedSiteStat,
  b: EnrichedSiteStat,
  sortKey: SortKey,
  direction: SortDirection,
): number {
  const multiplier = direction === "asc" ? 1 : -1;
  const aValue = getSortValue(a, sortKey);
  const bValue = getSortValue(b, sortKey);

  if (typeof aValue === "string" || typeof bValue === "string") {
    return (
      String(aValue).localeCompare(String(bValue), "ko-KR", {
        numeric: true,
        sensitivity: "base",
      }) * multiplier
    );
  }

  return (aValue - bValue) * multiplier;
}

function getSortValue(
  stat: EnrichedSiteStat,
  sortKey: SortKey,
): number | string {
  if (sortKey === "site") {
    return `${stat.name} ${formatHost(stat.url)} ${formatDevelopmentPathsForSearch(stat)}`;
  }
  if (sortKey === "priority") {
    return 100 - stat.health.score;
  }
  if (sortKey === "health") {
    return stat.health.score;
  }
  if (sortKey === "oneDayUsers") {
    return stat.last1Days.activeUsers;
  }
  if (sortKey === "sevenDayUsers") {
    return stat.last7Days.activeUsers;
  }
  if (sortKey === "thirtyDayUsers") {
    return stat.last30Days.activeUsers;
  }
  if (sortKey === "change") {
    return stat.trend.activeUsersChange ?? Number.NEGATIVE_INFINITY;
  }
  if (sortKey === "gscClicks") {
    return stat.gscLast7Days?.clicks ?? 0;
  }
  if (sortKey === "gscImpressions") {
    return stat.gscLast7Days?.impressions ?? 0;
  }
  if (sortKey === "googleIndexed") {
    return stat.googleSubmittedCount ?? stat.googleIndexedCount ?? 0;
  }
  if (sortKey === "indexPresence") {
    return getIndexPresenceSortValue(stat);
  }
  if (sortKey === "topQueries") {
    return getKeywordSortValue(stat);
  }
  if (sortKey === "trafficBreakdown") {
    return stat.ga4SourceMedium?.[0]?.activeUsers ?? 0;
  }
  if (sortKey === "ctr") {
    return stat.gscLast7Days?.ctr ?? 0;
  }
  if (sortKey === "adsense") {
    return getAdsenseStatusLabel(stat);
  }
  if (sortKey === "adsTxt") {
    return getAdsTxtStatusLabel(stat);
  }
  if (sortKey === "position") {
    const position = stat.gscLast7Days?.position ?? 0;
    return position === 0 ? Number.POSITIVE_INFINITY : position;
  }
  if (sortKey === "lastScheduledAt") {
    return parseCollectionTime(stat.lastScheduledAt);
  }
  if (sortKey === "sitemapCollectedAt") {
    return parseCollectionTime(getSitemapCollectionValue(stat));
  }
  if (sortKey === "status") {
    return stat.statusLabel;
  }
  return stat.last7Days.activeUsers;
}

function getDefaultSortDirection(sortKey: SortKey): SortDirection {
  if (
    sortKey === "site" ||
    sortKey === "adsense" ||
    sortKey === "adsTxt" ||
    sortKey === "position" ||
    sortKey === "lastScheduledAt" ||
    sortKey === "sitemapCollectedAt" ||
    sortKey === "status"
  ) {
    return "asc";
  }

  return "desc";
}

function getBadgeClass(status: EnrichedSiteStat["operationalStatus"]): string {
  if (status === "needsPermission") {
    return "badge badge-error";
  }

  if (status === "apiError" || status === "stale" || status === "processing") {
    return "badge badge-warning";
  }

  return "badge";
}

function formatOperationalStatusTitle(stat: EnrichedSiteStat): string {
  const sourceLines = stat.collectionSources.map(
    (source) =>
      `${source.label}: ${getCollectionSourceStateLabel(source.state)} - ${source.reason}`,
  );
  return [stat.statusReason, ...sourceLines].join("\n");
}

function getCollectionSourceStateLabel(
  state: EnrichedSiteStat["collectionSources"][number]["state"],
): string {
  if (state === "ok") return "정상";
  if (state === "stale") return "지연";
  if (state === "error") return "오류";
  if (state === "missing") return "누락";
  return "처리중";
}

function getAdsenseStatusLabel(stat: EnrichedSiteStat): string {
  if (stat.adsenseCollectorStatus === "transient_error") {
    return "수집 일시 오류";
  }
  if (stat.adsenseStatus === "ok") {
    return "정상";
  }
  if (stat.adsenseStatus === "editorial_hold") {
    return "편집 승인 대기";
  }
  if (stat.adsenseStatus === "launch_hold") {
    return "출시 승인 대기";
  }
  if (stat.adsenseStatus === "missing_config") {
    return "코드 미탐지";
  }
  if (
    stat.adsenseStatus === "auth_error" ||
    stat.adsenseStatus === "api_error"
  ) {
    return "수집 오류";
  }
  return "미수집";
}

function getAdsenseStatusTitle(
  stat: EnrichedSiteStat,
  readOnlyBlocked = false,
): string {
  if (stat.adsenseCollectorStatus === "transient_error") {
    return stat.adsenseError
      ? `${stat.adsenseError} 최근 정상 증거가 있으면 설치 상태는 유지됩니다.`
      : "AdSense 수집이 일시적으로 실패했습니다. 최근 정상 증거가 있으면 설치 상태는 유지됩니다.";
  }
  if (stat.adsenseStatus === "ok") {
    return "홈페이지에서 AdSense 코드가 확인됐습니다.";
  }
  if (stat.adsenseStatus === "editorial_hold") {
    return "이 사이트는 이름 있는 편집자 승인 전까지 AdSense와 공개 색인을 보류합니다.";
  }
  if (stat.adsenseStatus === "launch_hold") {
    return "이 사이트는 출시, 게시, 운영 데이터 gate가 해제될 때까지 AdSense 활성화를 보류합니다.";
  }
  if (stat.adsenseError) {
    return stat.adsenseError === "Missing AdSense code" ||
      stat.adsenseError === "AdSense code not detected on homepage"
      ? "홈페이지 HTML에서 AdSense 코드가 감지되지 않았습니다. 글 상세, 조건부 삽입, 캐시 상태는 별도 확인이 필요합니다."
      : stat.adsenseError;
  }
  return readOnlyBlocked
    ? "post-recovery 통과 전 실행 금지. AdSense 상태는 읽기 전용으로만 확인하세요."
    : "아직 AdSense 코드 상태를 수집하지 않았습니다. pnpm stats:update 실행 후 갱신됩니다.";
}

function getAdsenseBadgeClass(stat: EnrichedSiteStat): string {
  if (stat.adsenseCollectorStatus === "transient_error") {
    return "badge badge-warning";
  }
  return getMonetizationBadgeClass(stat.adsenseStatus);
}

function getAdsTxtStatusLabel(stat: EnrichedSiteStat): string {
  if (stat.adsTxtCollectorStatus === "transient_error") {
    return "수집 일시 오류";
  }
  if (stat.adsTxtStatus === "ok") {
    return "정상";
  }
  if (stat.adsTxtStatus === "missing_config") {
    return "없음";
  }
  if (stat.adsTxtStatus === "auth_error" || stat.adsTxtStatus === "api_error") {
    return "수집 오류";
  }
  return "미수집";
}

function getAdsTxtStatusTitle(
  stat: EnrichedSiteStat,
  readOnlyBlocked = false,
): string {
  if (stat.adsTxtCollectorStatus === "transient_error") {
    return stat.adsTxtError
      ? `${stat.adsTxtError} 최근 정상 증거가 있으면 ads.txt 정상 상태는 유지됩니다.`
      : "ads.txt 수집이 일시적으로 실패했습니다. 최근 정상 증거가 있으면 정상 상태는 유지됩니다.";
  }
  if (stat.adsTxtStatus === "ok") {
    return "ads.txt에서 Google publisher 항목이 확인됐습니다.";
  }
  if (stat.adsTxtError) {
    return stat.adsTxtError;
  }
  return readOnlyBlocked
    ? "post-recovery 통과 전 실행 금지. ads.txt 상태는 읽기 전용으로만 확인하세요."
    : "아직 ads.txt 상태를 수집하지 않았습니다. pnpm stats:update 실행 후 갱신됩니다.";
}

function getAdsTxtBadgeClass(stat: EnrichedSiteStat): string {
  if (stat.adsTxtCollectorStatus === "transient_error") {
    return "badge badge-warning";
  }
  return getMonetizationBadgeClass(stat.adsTxtStatus);
}

function getMonetizationBadgeClass(
  status: EnrichedSiteStat["adsenseStatus"] | EnrichedSiteStat["adsTxtStatus"],
): string {
  if (status === "ok") {
    return "badge";
  }
  if (status === "editorial_hold" || status === "launch_hold") {
    return "badge badge-info";
  }
  if (status === "missing_config") {
    return "badge badge-warning";
  }
  if (status === "auth_error" || status === "api_error") {
    return "badge badge-error";
  }
  return "badge badge-muted";
}

function getHealthClass(grade: EnrichedSiteStat["health"]["grade"]): string {
  if (grade === "위험") {
    return "health-score danger";
  }
  if (grade === "주의") {
    return "health-score warning";
  }
  return "health-score";
}

function formatHost(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function formatDuplicateTitle(stat: EnrichedSiteStat): string {
  const details =
    stat.duplicateStats?.map(
      (duplicate) =>
        `${duplicate.name} (${duplicate.ga4PropertyId}) · 7일 ${formatNumber(duplicate.activeUsers)}명 · 점수 ${duplicate.healthScore} · ${duplicate.operationalStatus}`,
    ) ?? [];

  return [
    "같은 호스트의 다른 GA4 속성은 대표 항목에서 숨겼습니다.",
    ...details,
  ].join("\n");
}

function formatDevelopmentPathTitle(stat: EnrichedSiteStat): string {
  if (stat.developmentPaths.length > 0) {
    return stat.developmentPaths
      .map(
        (path) =>
          `${path.label} ${formatDevelopmentPathKind(path.kind)}: ${path.path}`,
      )
      .join("\n");
  }
  if (stat.developmentPathKind === "local") {
    return `${formatDevelopmentPathLabel(stat)} development folder: ${stat.developmentPath}`;
  }
  if (stat.developmentPathKind === "remote") {
    return `${formatDevelopmentPathLabel(stat)} WordPress path: ${stat.developmentPath}`;
  }
  if (stat.developmentPathKind === "github") {
    return `${formatDevelopmentPathLabel(stat)} GitHub repository: ${stat.developmentPath}`;
  }
  return "Development folder is not registered in scripts/setup/sites.yaml";
}

function formatDevelopmentPathLabel(stat: EnrichedSiteStat): string {
  if (stat.developmentPathLabel) {
    return stat.developmentPathLabel;
  }
  if (stat.developmentPathKind === "github") {
    return "GitHub";
  }
  if (stat.developmentPathKind === "remote") {
    return "remote";
  }
  return "dev";
}

function formatDevelopmentPathKind(
  kind: EnrichedSiteStat["developmentPaths"][number]["kind"],
): string {
  if (kind === "github") {
    return "GitHub repository";
  }
  if (kind === "remote") {
    return "WordPress path";
  }
  return "development folder";
}

function formatGitHubRepo(value: string): string {
  try {
    const parsed = new URL(value);
    return parsed.pathname.replace(/^\//, "");
  } catch {
    return value;
  }
}

function formatDevelopmentPathsForSearch(stat: EnrichedSiteStat): string {
  if (stat.developmentPaths.length > 0) {
    return stat.developmentPaths
      .map((path) => `${path.label} ${path.path}`)
      .join(" ");
  }
  return stat.developmentPath ?? "";
}

function formatTopQueriesTitle(stat: EnrichedSiteStat): string {
  const keywords = getTrafficKeywords(stat);
  if (keywords.length === 0) {
    return "대표 유입 키워드 없음";
  }

  return keywords
    .map((keyword) => {
      const metricLabel =
        keyword.sourceType === "gsc"
          ? `GSC 노출 ${formatNumber(
              keyword.impressions ?? keyword.activeUsers,
            )}, 클릭 ${formatNumber(keyword.clicks ?? keyword.activeUsers)}`
          : `GA4 사용자 ${formatNumber(keyword.activeUsers)}, 세션 ${formatNumber(
              keyword.sessions,
            )}`;
      return `${keyword.keyword}: ${keyword.sourceMedium} · ${metricLabel}`;
    })
    .join("\n");
}

function formatTrafficBreakdownTitle(stat: EnrichedSiteStat): string {
  const sections: string[] = [];
  const append = (label: string, rows: TrafficBreakdownMetric[] | undefined) => {
    if (!rows?.length) return;
    sections.push(label);
    for (const row of rows) {
      sections.push(
        `${row.dimension}: users ${formatNumber(row.activeUsers)} (${formatTrafficBreakdownChange(row.activeUsersChange)}), sessions ${formatNumber(row.sessions)}`,
      );
    }
  };
  append("GA4 source / medium", stat.ga4SourceMedium);
  append("GA4 landing pages", stat.ga4LandingPages);
  return sections.join("\n");
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("ko-KR").format(value);
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatTrafficBreakdownChange(value: number | null): string {
  return value === null ? "이전 기간 비교 불가" : formatChange(value);
}

function formatChange(value: number | null): string {
  if (value === null) {
    return "신규";
  }

  const prefix = value > 0 ? "+" : "";
  return `${prefix}${formatPercent(value)}`;
}

function Sparkline({ values }: { values: (number | null)[] }) {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < 2 || present.every((v) => v === 0)) {
    return <span className="sparkline-empty">-</span>;
  }
  const max = Math.max(...present, 1);
  const W = 56;
  const H = 20;
  const denom = values.length > 1 ? values.length - 1 : 1;

  // 수집 누락일(null)에서 선을 끊어 별개 구간으로 그린다.
  const segments: Point[][] = [];
  let current: Point[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }
    const x = (i / denom) * W;
    const y = H - (v / max) * H;
    current.push({ x, y });
  });
  if (current.length > 0) {
    segments.push(current);
  }

  const lastVal = present[present.length - 1] ?? 0;
  const prevVal = present[present.length - 2] ?? 0;
  const isUp = lastVal >= prevVal;
  return (
    <svg
      width={W}
      height={H}
      className={`sparkline ${isUp ? "spark-up" : "spark-down"}`}
      aria-hidden
    >
      {segments.map((pts, index) => (
        <path
          key={index}
          fill="none"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          d={toSmoothPath(pts)}
        />
      ))}
    </svg>
  );
}

interface Point {
  x: number;
  y: number;
}

// 점들을 Catmull-Rom 스플라인 기반 베지어 곡선 path로 변환해 추세선을 부드럽게 그린다.
function toSmoothPath(points: Point[]): string {
  if (points.length === 0) {
    return "";
  }
  if (points.length === 1) {
    // 단일 점은 짧은 가로선으로 표시 (점만 있으면 보이지 않으므로)
    const pt = points[0]!;
    return `M ${pt.x - 1},${pt.y} L ${pt.x + 1},${pt.y}`;
  }
  let d = `M ${points[0]!.x},${points[0]!.y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2.x},${p2.y}`;
  }
  return d;
}

function formatPosition(value: number): string {
  return value === 0 ? "-" : value.toFixed(1);
}

function getSitemapCollectionValue(stat: EnrichedSiteStat): string | undefined {
  return stat.sitemapLastDownloadedAt;
}

function parseCollectionTime(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function formatShortDate(value: string | undefined): string {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  }).format(date);
}

function formatScheduledDate(value: string | undefined): string {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  const now = new Date();
  const dateYear = Number(
    new Intl.DateTimeFormat("en", {
      year: "numeric",
      timeZone: "Asia/Seoul",
    }).format(date),
  );
  const currentYear = Number(
    new Intl.DateTimeFormat("en", {
      year: "numeric",
      timeZone: "Asia/Seoul",
    }).format(now),
  );

  return new Intl.DateTimeFormat("ko-KR", {
    ...(dateYear === currentYear ? {} : { year: "numeric" as const }),
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  }).format(date);
}

function formatDateTime(value: string | undefined): string {
  if (!value) {
    return "수집 기록 없음";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "수집 기록 없음";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  }).format(date);
}

function formatScheduledPostTitle(stat: EnrichedSiteStat): string {
  const lines = [
    stat.lastScheduledAt
      ? `마지막 예약글: ${formatDateTime(stat.lastScheduledAt)}`
      : "예약글 없음",
    stat.lastPublishedAt
      ? `마지막 발행글: ${formatDateTime(stat.lastPublishedAt)}`
      : "",
  ].filter(Boolean);

  return lines.join("\n");
}

function formatSitemapCollectionTitle(stat: EnrichedSiteStat): string {
  if (stat.sitemapError) {
    return `GSC 사이트맵 수집일 확인 실패: ${stat.sitemapError}`;
  }

  const downloadedAt = stat.sitemapLastDownloadedAt;
  const submittedAt = stat.sitemapLastSubmittedAt;
  const sitemapDetailLines =
    stat.sitemapDetails?.map((detail) => {
      const status = [
        detail.isPending ? "pending" : "",
        detail.errors !== undefined ? `errors=${detail.errors}` : "",
        detail.warnings !== undefined ? `warnings=${detail.warnings}` : "",
        detail.lastDownloaded
          ? `downloaded=${formatDateTime(detail.lastDownloaded)}`
          : "",
        detail.lastSubmitted
          ? `submitted=${formatDateTime(detail.lastSubmitted)}`
          : "",
      ].filter(Boolean);

      return `${detail.path}${status.length > 0 ? ` (${status.join(", ")})` : ""}`;
    }) ?? [];
  const lines = [
    stat.sitemapCount ? `sitemap count: ${stat.sitemapCount}` : "",
    ...sitemapDetailLines,
    downloadedAt
      ? `GSC 사이트맵 마지막 수집: ${formatDateTime(downloadedAt)}`
      : "GSC 사이트맵 마지막 수집 기록 없음",
    submittedAt ? `GSC 사이트맵 제출: ${formatDateTime(submittedAt)}` : "",
    stat.sitemapPath ? `사이트맵: ${stat.sitemapPath}` : "",
    stat.sitemapErrors !== undefined ? `오류: ${stat.sitemapErrors}` : "",
    stat.sitemapWarnings !== undefined ? `경고: ${stat.sitemapWarnings}` : "",
  ].filter(Boolean);

  return lines.join("\n");
}

function getSitemapCollectionClass(stat: EnrichedSiteStat): string {
  if (stat.sitemapError || !getSitemapCollectionValue(stat)) {
    return "collection-missing";
  }

  if (hasCleanPendingSitemap(stat)) {
    return "collection-processing";
  }

  if (
    stat.operationalStatus === "processing" ||
    isOlderThanDays(
      stat.sitemapLastDownloadedAt,
      SITEMAP_COLLECTION_LAG_DAYS,
    ) ||
    (stat.sitemapErrors ?? 0) > 0 ||
    (stat.sitemapWarnings ?? 0) > 0
  ) {
    return stat.operationalStatus === "processing"
      ? "collection-processing"
      : "collection-stale";
  }

  return "collection-fresh";
}

function getSitemapCollectionStatusLabel(stat: EnrichedSiteStat): string {
  if (stat.sitemapError) {
    return "오류";
  }
  if (!getSitemapCollectionValue(stat)) {
    return "미수집";
  }
  if (stat.operationalStatus === "processing") {
    return "재처리";
  }
  if (hasCleanPendingSitemap(stat)) {
    return "처리중";
  }
  if ((stat.sitemapErrors ?? 0) > 0 || (stat.sitemapWarnings ?? 0) > 0) {
    return "오류";
  }
  if (
    isOlderThanDays(stat.sitemapLastDownloadedAt, SITEMAP_COLLECTION_LAG_DAYS)
  ) {
    return "오래됨";
  }

  return "정상";
}

function hasCleanPendingSitemap(stat: EnrichedSiteStat): boolean {
  if ((stat.sitemapErrors ?? 0) > 0 || (stat.sitemapWarnings ?? 0) > 0) {
    return false;
  }

  if (stat.sitemapIsPending) {
    return true;
  }

  if (!stat.sitemapLastSubmittedAt) {
    return false;
  }

  const submittedAt = Date.parse(stat.sitemapLastSubmittedAt);
  const downloadedAt = stat.sitemapLastDownloadedAt
    ? Date.parse(stat.sitemapLastDownloadedAt)
    : Number.NEGATIVE_INFINITY;

  if (Number.isNaN(submittedAt) || Number.isNaN(downloadedAt)) {
    return false;
  }

  return submittedAt > downloadedAt;
}

function isOlderThanDays(value: string | undefined, days: number): boolean {
  if (!value) {
    return true;
  }

  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return true;
  }

  return Date.now() - timestamp > days * 24 * 60 * 60 * 1000;
}
