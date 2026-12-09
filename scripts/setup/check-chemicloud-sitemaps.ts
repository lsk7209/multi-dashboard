import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { google } from "googleapis";
import { makeGoogleAuth } from "./lib/gcp.js";
import { loadLocalSecrets, readSecret } from "./lib/secrets.js";
import { getErrorMessage } from "./lib/errors.js";

const MANIFEST = new URL("./chemicloud-sitemap-sites.json", import.meta.url);
const RETRY_AGE_MS = 7 * 86_400_000;

export interface Site {
  host: string;
  siteUrl: string;
  feedpath: string;
}

interface SitemapState {
  path?: string | null;
  lastDownloaded?: string | null;
  lastSubmitted?: string | null;
  errors?: string | number | null;
  warnings?: string | number | null;
  isPending?: boolean | null;
}

interface GscClient {
  sites: { list: () => Promise<{ data: { siteEntry?: { siteUrl?: string | null; permissionLevel?: string | null }[] } }> };
  sitemaps: {
    list: (args: { siteUrl: string }) => Promise<{ data: { sitemap?: SitemapState[] } }>;
    submit: (args: { siteUrl: string; feedpath: string }) => Promise<unknown>;
    get: (args: { siteUrl: string; feedpath: string }) => Promise<{ data: SitemapState }>;
  };
}

export function validateManifest(sites: Site[]): void {
  if (sites.length !== 42 || new Set(sites.map((site) => site.host)).size !== 42) {
    throw new Error("ChemiCloud manifest must contain exactly 42 unique hosts.");
  }
  for (const site of sites) {
    if (!/^[a-z0-9.-]+$/.test(site.host) ||
      ["kayest.com", "lo.klick.kr", "bit.coinyo.kr", "alt.coinyo.kr"].includes(site.host)) {
      throw new Error(`Out-of-scope host: ${site.host}`);
    }
    const expectedFeedpath = `https://${site.host}/sitemap.xml`;
    if (site.feedpath !== expectedFeedpath) throw new Error(`Unexpected sitemap path: ${site.host}`);
    if (site.siteUrl !== `https://${site.host}/` &&
      site.siteUrl !== `sc-domain:${site.host}`) {
      throw new Error(`GSC property does not match host: ${site.host}`);
    }
  }
}

function hasBalancedXml(text: string): boolean {
  const stack: string[] = [];
  let roots = 0;
  let consumed = 0;
  const tokens = /<(?:[^<>"']|"[^"<]*"|'[^'<]*')*>/g;
  for (const token of text.matchAll(tokens)) {
    if (text.slice(consumed, token.index).includes("<")) return false;
    consumed = token.index + token[0].length;
    const value = token[0];
    const close = value.match(/^<\/([A-Za-z_][\w:.-]*)\s*>$/);
    if (close) {
      if (stack.pop() !== close[1]) return false;
      continue;
    }
    const open = value.match(/^<([A-Za-z_][\w:.-]*)(?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>$/);
    if (!open) return false;
    if (!stack.length && ++roots > 1) return false;
    if (!value.endsWith("/>")) stack.push(open[1]);
  }
  return roots === 1 && stack.length === 0 && !text.slice(consumed).includes("<");
}

export function validSitemapXml(xml: string, host: string): boolean {
  const text = xml.trim()
    .replace(/^<\?xml\s+[\s\S]*?\?>\s*/, "")
    .replace(/^<\?xml-stylesheet\b[\s\S]*?\?>\s*/, "")
    .replace(/<!--[\s\S]*?-->/g, "").trim();
  if (!hasBalancedXml(text) || /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.test(text)) return false;
  const root = text.match(/^<(urlset|sitemapindex)\b[^>]*>[\s\S]*<\/\1>\s*$/);
  if (!root) return false;
  const tag = root[1] === "urlset" ? "url" : "sitemap";
  const entries = [...text.matchAll(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<loc\\b[^>]*>\\s*([^<]+)\\s*<\\/loc>[\\s\\S]*?<\\/${tag}>`, "g"))];
  if (!entries.length || entries.length !== [...text.matchAll(new RegExp(`<${tag}\\b`, "g"))].length) return false;
  return entries.every((entry) => {
    try {
      const loc = new URL(entry[1].trim().replace(/&amp;/g, "&"));
      return loc.protocol === "https:" && loc.hostname === host;
    } catch {
      return false;
    }
  });
}

function isNoindex(value: string | null): boolean {
  return Boolean(value && /(?:^|[,\s])(?:noindex|none)(?:$|[,\s])/i.test(value));
}

export function homeIsNoindex(html: string, headers: Headers): boolean {
  if (isNoindex(headers.get("x-robots-tag"))) return true;
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attributes = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/g)]
      .map((match) => [match[1].toLowerCase(), match[2] ?? match[3] ?? match[4]]));
    if (["robots", "googlebot"].includes(attributes.name?.toLowerCase()) && isNoindex(attributes.content ?? null)) return true;
  }
  return false;
}

async function getPublic(url: string, host: string, fetchImpl: typeof fetch): Promise<Response> {
  let current = new URL(url);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount++) {
    if (current.protocol !== "https:" || current.hostname !== host) throw new Error("redirect-crosses-host-or-scheme");
    const response = await fetchImpl(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "MultiDashboardChemiCloudSitemapCheck/1.0", Accept: "text/html,application/xml,text/xml" },
    });
    const actual = new URL(response.url || current);
    if (actual.protocol !== "https:" || actual.hostname !== host) throw new Error("response-crosses-host-or-scheme");
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("redirect-without-location");
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }
  throw new Error("too-many-redirects");
}

export function decideSubmission(state: SitemapState | undefined, now = Date.now()): "green" | "submit" | "delayed" | "issue" {
  if (!state) return "submit";
  if (state.isPending) return "delayed";
  const errors = Number(state.errors ?? 0);
  const warnings = Number(state.warnings ?? 0);
  const submitted = state.lastSubmitted ? Date.parse(state.lastSubmitted) : NaN;
  const downloaded = state.lastDownloaded ? Date.parse(state.lastDownloaded) : NaN;
  if (Number.isFinite(downloaded) && (!Number.isFinite(submitted) || downloaded >= submitted) &&
    errors === 0 && warnings === 0) return "green";
  if (Number.isFinite(submitted) && now - submitted < RETRY_AGE_MS) return "delayed";
  if (errors > 0 || warnings > 0) return "issue";
  return "submit";
}

export async function runFleet(sites: Site[], client: GscClient, options: {
  apply: boolean;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<{ green: number; submitted: number; planned: number; delayed: number; errors: number }> {
  validateManifest(sites);
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const permitted = new Map((await client.sites.list()).data.siteEntry?.map((entry) => [entry.siteUrl, entry.permissionLevel]) ?? []);
  const summary = { green: 0, submitted: 0, planned: 0, delayed: 0, errors: 0 };
  for (const site of sites) {
    try {
      if (!["siteOwner", "siteFullUser"].includes(permitted.get(site.siteUrl) ?? "")) throw new Error("GSC submit permission missing");
      const home = await getPublic(`https://${site.host}/`, site.host, fetchImpl);
      const html = await home.text();
      if (!/<html\b/i.test(html) || homeIsNoindex(html, home.headers)) throw new Error("home is not indexable");
      const sitemap = await getPublic(site.feedpath, site.host, fetchImpl);
      if (!validSitemapXml(await sitemap.text(), site.host)) throw new Error("invalid or cross-host sitemap XML");
      const states = (await client.sitemaps.list({ siteUrl: site.siteUrl })).data.sitemap ?? [];
      const state = states.find((entry) => entry.path === site.feedpath);
      const decision = decideSubmission(state, now());
      if (decision === "green") { summary.green++; console.log(`GREEN ${site.host} lastDownloaded=${state?.lastDownloaded}`); continue; }
      if (decision === "delayed") { summary.delayed++; console.log(`DELAYED ${site.host} lastSubmitted=${state?.lastSubmitted ?? "unknown"}`); continue; }
      if (!options.apply) { summary.planned++; console.log(`PLAN ${site.host} reason=${decision}`); continue; }
      await client.sitemaps.submit({ siteUrl: site.siteUrl, feedpath: site.feedpath });
      let processed = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        await sleep(5_000);
        const current = (await client.sitemaps.get({ siteUrl: site.siteUrl, feedpath: site.feedpath })).data;
        if (current.lastDownloaded && current.lastSubmitted &&
          (!state?.lastSubmitted || Date.parse(current.lastSubmitted) > Date.parse(state.lastSubmitted)) &&
          Date.parse(current.lastDownloaded) >= Date.parse(current.lastSubmitted) &&
          !current.isPending && Number(current.errors ?? 0) === 0 && Number(current.warnings ?? 0) === 0) {
          processed = true;
          break;
        }
      }
      if (processed) { summary.submitted++; console.log(`SUBMITTED ${site.host} processed=green`); }
      else { summary.delayed++; console.log(`DELAYED ${site.host} submitted=true processed=unconfirmed`); }
    } catch (error) {
      summary.errors++;
      console.error(`ERROR ${site.host} ${getErrorMessage(error)}`);
    }
  }
  console.log(JSON.stringify({ event: "chemicloud_sitemap_check", apply: options.apply, ...summary }));
  return summary;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const manifest = JSON.parse(await readFile(MANIFEST, "utf8")) as { sites: Site[] };
  validateManifest(manifest.sites);
  loadLocalSecrets();
  const keyJson = readSecret("GCP_SA_KEY_JSON");
  if (!keyJson) throw new Error("GCP_SA_KEY_JSON is missing.");
  const auth = makeGoogleAuth(keyJson, ["https://www.googleapis.com/auth/webmasters"]);
  const summary = await runFleet(manifest.sites, google.searchconsole({ version: "v1", auth }) as GscClient, { apply });
  if (summary.errors) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(getErrorMessage(error)); process.exitCode = 1; });
}
