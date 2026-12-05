import type { BetaAnalyticsDataClient } from "@google-analytics/data";
import { describe, expect, it, vi } from "vitest";
import { fetchGa4TrafficBreakdown } from "./update-ga4-stats.js";

const row = (dimensions: string[], users: number, sessions: number) => ({
  dimensionValues: dimensions.map((value) => ({ value })),
  metricValues: [users, sessions].map((value) => ({ value: String(value) })),
});

describe("GA4 breakdown period comparison", () => {
  it.each(["landingPage", "sourceMedium"] as const)(
    "keeps missing, observed zero, and positive previous metrics distinct for %s",
    async (dimension) => {
      const dims = (key: string) =>
        dimension === "landingPage" ? [`/${key}`] : [key, "organic"];
      const label = (key: string) =>
        dimension === "landingPage" ? `/${key}` : `${key} / organic`;
      const runReport = vi.fn(async (request: { dateRanges: { endDate: string }[] }) => [
        request.dateRanges[0]?.endDate === "yesterday"
          ? { rows: [row(dims("absent"), 12, 14), row(dims("zero"), 6, 8), row(dims("match"), 4, 5)] }
          : {
              rowCount: 24,
              rows: [row(dims("zero"), 0, 0), row(dims("match"), 8, 10),
                ...Array.from({ length: 8 }, (_, index) => row(dims(`other-${index}`), 1, 1))],
            },
      ]);
      const client = { runReport } as unknown as BetaAnalyticsDataClient;
      const results = await fetchGa4TrafficBreakdown(client, "123", dimension, "https://example.org");
      expect(results).toEqual([
        { dimension: label("absent"), activeUsers: 12, sessions: 14, previousActiveUsers: null, previousSessions: null, activeUsersChange: null },
        { dimension: label("zero"), activeUsers: 6, sessions: 8, previousActiveUsers: 0, previousSessions: 0, activeUsersChange: null },
        { dimension: label("match"), activeUsers: 4, sessions: 5, previousActiveUsers: 8, previousSessions: 10, activeUsersChange: -0.5 },
      ]);
      expect(runReport).toHaveBeenCalledTimes(2);
    },
  );
});
