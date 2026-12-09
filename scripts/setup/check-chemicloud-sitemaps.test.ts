import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import {
  decideSubmission,
  homeIsNoindex,
  runFleet,
  validSitemapXml,
  validateManifest,
  type Site,
} from "./check-chemicloud-sitemaps.js";

const sites = (JSON.parse(readFileSync(new URL("./chemicloud-sitemap-sites.json", import.meta.url), "utf8")) as { sites: Site[] }).sites;
const xml = (host: string) => `<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="//${host}/style.xsl"?><sitemapindex><sitemap><loc>https://${host}/post-sitemap.xml</loc></sitemap></sitemapindex>`;
const green = (path: string) => ({
  path,
  lastSubmitted: "2026-11-01T00:00:00Z",
  lastDownloaded: "2026-11-01T00:00:01Z",
  errors: 0,
  warnings: 0,
  isPending: false,
});

test("manifest is exactly the authorized 42 hosts and paths", () => {
  expect(() => validateManifest(sites)).not.toThrow();
  expect(sites.map((site) => site.host)).not.toContain("kayest.com");
  expect(sites.map((site) => site.host)).not.toContain("lo.klick.kr");
  expect(sites.map((site) => site.host)).not.toContain("bit.coinyo.kr");
  expect(sites.map((site) => site.host)).not.toContain("alt.coinyo.kr");
  expect(sites.find((site) => site.host === "coinyo.kr")?.feedpath).toBe("https://coinyo.kr/sitemap.xml");
  expect(sites.find((site) => site.host === "www.certifi.kr")?.siteUrl).toBe("https://www.certifi.kr/");
  expect(() => validateManifest([...sites.slice(1), { ...sites[0], host: "kayest.com" }])).toThrow();
});

test("XML accepts WordPress stylesheet but rejects malformed, foreign, and empty feeds", () => {
  expect(validSitemapXml(xml("example.com"), "example.com")).toBe(true);
  expect(validSitemapXml(xml("other.com"), "example.com")).toBe(false);
  expect(validSitemapXml("<urlset><url><loc>https://example.com/a</loc></url><broken></urlset>", "example.com")).toBe(false);
  expect(validSitemapXml("<sitemapindex></sitemapindex>", "example.com")).toBe(false);
  expect(validSitemapXml("<html><sitemapindex></sitemapindex></html>", "example.com")).toBe(false);
});

test("noindex checks robot headers and meta tags in either attribute order", () => {
  expect(homeIsNoindex("<html><meta content='index, noindex' name='googlebot'></html>", new Headers())).toBe(true);
  expect(homeIsNoindex("<html></html>", new Headers({ "x-robots-tag": "googlebot: noindex" }))).toBe(true);
  expect(homeIsNoindex("<html><meta name='robots' content='none'></html>", new Headers())).toBe(true);
  expect(homeIsNoindex("<html><meta content=noindex,follow name=robots></html>", new Headers())).toBe(true);
  expect(homeIsNoindex("<html><meta name=googlebot content=noindex></html>", new Headers())).toBe(true);
  expect(homeIsNoindex("<html><meta name='robots' content='index, follow'></html>", new Headers())).toBe(false);
});

test("green GSC state is never resubmitted solely because it is old", () => {
  expect(decideSubmission(green("https://example.com/sitemap.xml"), Date.parse("2026-12-09T00:00:00Z"))).toBe("green");
  expect(decideSubmission({ ...green("https://example.com/sitemap.xml"), lastDownloaded: "2026-10-31T00:00:00Z" }, Date.parse("2026-12-09T00:00:00Z"))).toBe("submit");
  expect(decideSubmission({ isPending: true, lastSubmitted: "2026-11-01T00:00:00Z" })).toBe("delayed");
  expect(decideSubmission(undefined)).toBe("submit");
});

function setup(overrides: {
  missing?: string;
  noindex?: string;
  noPermission?: string;
  crossHost?: string;
  pending?: string;
  issue?: string;
} = {}) {
  const submit = vi.fn().mockResolvedValue({});
  const list = vi.fn(async ({ siteUrl }: { siteUrl: string }) => {
    const site = sites.find((entry) => entry.siteUrl === siteUrl)!;
    if (site.host === overrides.missing) return { data: { sitemap: [] } };
    const state = green(site.feedpath);
    return { data: { sitemap: [{ ...state, isPending: site.host === overrides.pending, errors: site.host === overrides.issue ? 1 : 0 }] } };
  });
  const client = {
    sites: { list: vi.fn(async () => ({ data: { siteEntry: sites.map((site) => ({
      siteUrl: site.siteUrl,
      permissionLevel: site.host === overrides.noPermission ? "siteRestrictedUser" : "siteOwner",
    })) } })) },
    sitemaps: { list, submit, get: vi.fn(async ({ feedpath }: { feedpath: string }) => ({
      data: green(feedpath),
    })) },
  };
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const requested = new URL(String(url));
    const host = requested.hostname;
    if (requested.pathname === "/") return new Response(
      `<html><meta name="robots" content="${host === overrides.noindex ? "noindex" : "index"}"></html>`,
      { status: 200 },
    );
    return new Response(xml(host === overrides.crossHost ? "other.com" : host), { status: 200 });
  }) as unknown as typeof fetch;
  return { client: client as Parameters<typeof runFleet>[1], submit, list, fetchImpl };
}

test("dry run plans only missing sitemap and keeps green sites untouched", async () => {
  const missing = sites[0];
  const { client, submit, fetchImpl } = setup({ missing: missing.host });
  const result = await runFleet(sites, client, { apply: false, fetchImpl });
  expect(result).toEqual({ green: 41, submitted: 0, planned: 1, delayed: 0, errors: 0 });
  expect(submit).not.toHaveBeenCalled();
});

test("apply submits only missing sitemap after checks and confirms processing", async () => {
  const missing = sites[0];
  const { client, submit, fetchImpl } = setup({ missing: missing.host });
  const result = await runFleet(sites, client, { apply: true, fetchImpl, sleep: async () => {} });
  expect(result).toEqual({ green: 41, submitted: 1, planned: 0, delayed: 0, errors: 0 });
  expect(submit).toHaveBeenCalledExactlyOnceWith({ siteUrl: missing.siteUrl, feedpath: missing.feedpath });
});

test.each(["noindex", "noPermission", "crossHost"] as const)("%s blocks submission and reports error", async (key) => {
  const blocked = sites[0];
  const { client, submit, fetchImpl } = setup({ [key]: blocked.host });
  const result = await runFleet(sites, client, { apply: true, fetchImpl });
  expect(result.errors).toBe(1);
  expect(submit).not.toHaveBeenCalled();
});

test("pending state is reported without retrying", async () => {
  const pending = sites[0];
  const { client, submit, fetchImpl } = setup({ pending: pending.host });
  const result = await runFleet(sites, client, { apply: true, fetchImpl });
  expect(result.delayed).toBe(1);
  expect(submit).not.toHaveBeenCalled();
});

test.each([
  ["foreign host", "https://other.com/sitemap.xml"],
  ["insecure scheme", "http://fastjob.kr/sitemap.xml"],
] as const)("redirect to %s is blocked before the target is fetched", async (_reason, location) => {
  const blocked = sites[0];
  const { client, submit, fetchImpl } = setup();
  const visited: string[] = [];
  const guardedFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    visited.push(String(url));
    expect(init?.redirect).toBe("manual");
    if (String(url) === blocked.feedpath) return new Response(null, {
      status: 302,
      headers: { location },
    });
    return fetchImpl(url, init);
  }) as unknown as typeof fetch;
  const result = await runFleet(sites, client, { apply: true, fetchImpl: guardedFetch });
  expect(result.errors).toBe(1);
  expect(visited).not.toContain(location);
  expect(submit).not.toHaveBeenCalled();
});

test("same-host HTTPS sitemap redirect is inspected and remains eligible", async () => {
  const redirected = sites[0];
  const { client, submit, fetchImpl } = setup({ missing: redirected.host });
  const visited: string[] = [];
  const guardedFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    visited.push(String(url));
    expect(init?.redirect).toBe("manual");
    if (String(url) === redirected.feedpath) return new Response(null, {
      status: 301,
      headers: { location: "/wp-sitemap.xml" },
    });
    return fetchImpl(url, init);
  }) as unknown as typeof fetch;
  const result = await runFleet(sites, client, { apply: true, fetchImpl: guardedFetch, sleep: async () => {} });
  expect(result.errors).toBe(0);
  expect(result.submitted).toBe(1);
  expect(visited).toContain(`https://${redirected.host}/wp-sitemap.xml`);
  expect(submit).toHaveBeenCalledExactlyOnceWith({ siteUrl: redirected.siteUrl, feedpath: redirected.feedpath });
});
