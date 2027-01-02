import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Read-only route audit: visits every page.tsx route as admin, saves nothing. Findings go to test-results/route-audit.json.
const email = process.env.E2E_EMAIL ?? "";
const password = process.env.E2E_PASSWORD ?? "";
test.skip(!process.env.E2E_BASE_URL || !email || !password, "Set E2E_BASE_URL, E2E_EMAIL and E2E_PASSWORD");

function walk(dir: string, out: string[] = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n === "page.tsx") out.push(p);
  }
  return out;
}
const toRoute = (f: string) =>
  "/" + f.replace(/\\/g, "/").replace(/^.*?app\//, "").replace(/\/page\.tsx$/, "").split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/");
const all = walk(join(process.cwd(), "app")).map(toRoute).map((r) => (r === "/" ? "/" : r.replace(/\/$/, "")));
const routes = all.filter((r) => !r.includes("[") && !["/login", "/change-password"].includes(r));
const patterns = all.filter((r) => r.includes("["));
const rx = (p: string) => new RegExp("^" + p.replace(/\[[^\]]+\]/g, "[^/?#]+") + "/?$");

type Finding = { route: string; status?: number; issues: string[]; finalUrl?: string; ms?: number };
const findings: Finding[] = [];
const sidebarLinks = new Set<string>();
const dynamicSeen = new Map<string, string>();
const hrefsToCheck = new Map<string, string>();

async function visit(page: Page, route: string) {
  const f: Finding = { route, issues: [] };
  const cons: string[] = [];
  const bad: string[] = [];
  const onC = (m: { type(): string; text(): string }) => { if (m.type() === "error") cons.push(m.text().slice(0, 160)); };
  const onR = (r: { status(): number; url(): string }) => { if (r.status() >= 400 && r.url().includes("/api/")) bad.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, "").slice(0, 100)}`); };
  page.on("console", onC); page.on("response", onR);
  const t0 = Date.now();
  try {
    const res = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 30_000 });
    f.status = res?.status();
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => f.issues.push("network not idle 15s"));
    const skel = page.locator('[aria-busy="true"], .animate-pulse, [data-skeleton]');
    const end = Date.now() + 10_000;
    while (Date.now() < end && (await skel.count()) > 0) await page.waitForTimeout(500);
    if ((await skel.count()) > 0) f.issues.push("skeleton still showing after 10s");
    f.ms = Date.now() - t0;
    f.finalUrl = page.url().replace(/^https?:\/\/[^/]+/, "");
    if (f.finalUrl.split("?")[0] !== route) f.issues.push(`redirected to ${f.finalUrl}`);
    if (f.status && f.status >= 400) f.issues.push(`HTTP ${f.status}`);
    const text = (await page.locator("body").innerText()).slice(0, 4000);
    for (const re of [/could not load/i, /something went wrong/i, /page could not be found|404/i, /internal server error/i, /application error/i]) if (re.test(text)) f.issues.push(`text: ${re}`);
    if (!(await page.title()).trim()) f.issues.push("no page title");
    if ((await page.locator("h1, h2, [role=heading]").count()) === 0) f.issues.push("no heading");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) f.issues.push(`horizontal overflow ${over}px`);
    const hrefs = await page.$$eval("a[href^='/']", (as) => as.map((a) => (a.getAttribute("href") ?? "").split(/[?#]/)[0]));
    for (const h of new Set(hrefs)) {
      if (!h || h.startsWith("/api/")) continue;
      if (!hrefsToCheck.has(h)) hrefsToCheck.set(h, route);
    }
    if (route === "/dashboard") for (const h of await page.$$eval("aside a[href^='/'], nav a[href^='/']", (as) => as.map((a) => a.getAttribute("href") ?? ""))) sidebarLinks.add(h.split(/[?#]/)[0]);
  } catch (e) {
    f.issues.push("nav error: " + String(e).slice(0, 120));
  }
  if (cons.length) f.issues.push(`console errors: ${[...new Set(cons)].slice(0, 3).join(" | ")}`);
  if (bad.length) f.issues.push(`api: ${[...new Set(bad)].slice(0, 4).join(" | ")}`);
  page.off("console", onC); page.off("response", onR);
  findings.push(f);
}

test("audit every route", async ({ page }) => {
  test.setTimeout(3_000_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await visit(page, "/dashboard");
  for (const r of routes) if (r !== "/dashboard") await visit(page, r);
  // dynamic routes: one real example per pattern, found from links on visited pages
  for (const [h] of hrefsToCheck) for (const p of patterns) if (!dynamicSeen.has(p) && rx(p).test(h)) dynamicSeen.set(p, h);
  for (const [, h] of dynamicSeen) await visit(page, h);
  // broken links: every distinct href must match a known route
  const matchers = [...routes, ...patterns].map((p) => rx(p));
  const broken = [...hrefsToCheck].filter(([h]) => !matchers.some((m) => m.test(h)) && h !== "/");
  const skipped = patterns.filter((p) => !dynamicSeen.has(p));
  writeFileSync("test-results/route-audit.json", JSON.stringify({ findings, brokenLinks: broken, sidebar: [...sidebarLinks], skippedDynamic: skipped }, null, 1));
});
