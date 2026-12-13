import {describe, expect, it} from "vitest";
import {readFileSync} from "node:fs";
import {operationStatus, expectedHost, parseSiteOperationsPolicy} from "./site-operations";
import {serverSiteMatchesFocus, serverSiteMatchesHost} from "./server-site-insights";
import type {ServerSiteRow} from "./server-site-metrics";

const policy = {decidedAt:"2026-11-15T00:00:00Z",source:"operator",coreSites:[{domain:"example.com",host:"ovh"}],pausedSites:["old.example.com"]};
describe("operator site policy", () => {
  it("keeps exact core host despite routing drift and never inherits to subdomains", () => {
    const parsed = parseSiteOperationsPolicy(policy);
    expect(operationStatus("EXAMPLE.COM",parsed)).toBe("core");
    expect(operationStatus("old.example.com",parsed)).toBe("paused");
    expect(operationStatus("new.example.com",parsed)).toBe("paused");
    const row = {host:"unknown",operationStatus:"core",operationExpectedHost:expectedHost("example.com",parsed)} as ServerSiteRow;
    expect(serverSiteMatchesHost(row,"ovh")).toBe(true);
    expect(serverSiteMatchesHost(row,"paused")).toBe(false);
  });
  it("fails closed for missing or conflicting policy", () => {
    expect(operationStatus("example.com",null)).toBe("paused");
    expect(parseSiteOperationsPolicy({...policy,pausedSites:["EXAMPLE.COM"]})).toBeNull();
    expect(parseSiteOperationsPolicy({...policy,coreSites:[...policy.coreSites,...policy.coreSites]})).toBeNull();
    expect(parseSiteOperationsPolicy({})).toBeNull();
  });
  it("preserves paused rows in all/history but removes all actionable focus matches", () => {
    const row = {operationStatus:"paused",host:"ovh",httpStatus:410,ga4Status:"auth_error",gscStatus:"auth_error"} as ServerSiteRow;
    expect(serverSiteMatchesFocus(row,"all")).toBe(true);
    for (const focus of ["access","decline","search","migration","attention"] as const) expect(serverSiteMatchesFocus(row,focus)).toBe(false);
    expect(serverSiteMatchesHost(row,"paused")).toBe(true);
    expect(serverSiteMatchesHost(row,"ovh")).toBe(false);
  });
  it("keeps the live inventory aligned with the operator-approved active sites", () => {
    const current = parseSiteOperationsPolicy(JSON.parse(readFileSync("data/site-operations-policy.json", "utf8")))!;
    const inventory = JSON.parse(readFileSync("data/site-inventory.json", "utf8"));
    expect(current.coreSites.length).toBeGreaterThan(0);
    expect(new Set(current.coreSites.map(site => site.domain))).toEqual(
      new Set(inventory.sites.map((site: { domain: string }) => site.domain)),
    );
    for (const domain of ["cartain.kr", "chatgipt.kr", "educaer.com", "homeimer.com", "luxurytraver.com", "nowtip.kr", "texturb.com"]) {
      expect(operationStatus(domain, current)).toBe("paused");
    }
  });
});
