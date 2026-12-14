import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Pass 32E + Pass 37 coverage lock.
 *
 * Guards the env-absent suite composition restored in Pass 32E and the
 * env-immutability / pool-isolation invariant established in Pass 37:
 *   - the DB-adjacent suites + reportsRouteIsolation run and pass without
 *     DATABASE_URL (baseline 44de006: 2014 passed env-absent; Pass 37: 2071);
 *   - skipped == 5, limited to the five genuine live E2E guards in
 *     dashboardTabs.test.tsx;
 *   - no describe-level `describe.skipIf(!process.env.DATABASE_URL)` exists
 *     outside those live guards (the live guards are `it.skipIf`, not describe);
 *   - no src test assigns `process.env.DATABASE_URL` at runtime;
 *   - no src test forges then deletes DATABASE_URL in the same file (the
 *     cross-worker race that hung reportsRouteIsolation);
 *   - no `localhost:5432/sec10` reference remains in src tests;
 *   - reportsRouteIsolation uses the db test query override, not env mutation;
 *   - docs/PAGE_AUDIT.md records BOTH env compositions.
 *
 * Reads source/docs only via node fs/path; no new dependency; no secret values.
 */

const ROOT = process.cwd();
const DOCS = path.join(ROOT, "docs/PAGE_AUDIT.md");
const DASHBOARD = path.join(ROOT, "src/components/dashboard/dashboardTabs.test.tsx");
const REPORTS = path.join(ROOT, "src/lib/reportsRouteIsolation.test.ts");

const DESCRIBE_SKIP_DB = /describe\.skipIf\(!process\.env\.DATABASE_URL\)/;
const IT_SKIP_DB = /it\.skipIf\(!process\.env\.DATABASE_URL\)\(/;
const ASSIGN_DB = /process\.env\.DATABASE_URL\s*=/;
const DELETE_DB = /delete\s+process\.env\.DATABASE_URL\b/;
const SEC10 = /localhost:5432\/sec10/;

function listTestFiles(dir: string, out: string[]): void {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".git", "dist", "coverage", "graphify-out"].includes(e.name)) continue;
      listTestFiles(full, out);
    } else if (/\.test\.[jt]sx?$/.test(e.name)) {
      out.push(full);
    }
  }
}

function isComment(line: string): boolean {
  const t = line.trimStart();
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/**");
}

function isStringDecl(line: string): boolean {
  // e.g. `const MARKER = "it.skipIf(!process.env.DATABASE_URL)(";` — a string,
  // not an active guard.
  return /^\s*(const|let|var)\s+\w+\s*=\s*"/.test(line);
}

function countCodeMatches(file: string, re: RegExp): number {
  let n = 0;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (isComment(line) || isStringDecl(line)) continue;
    if (re.test(line)) n++;
  }
  return n;
}

describe("env-absent suite composition lock (Pass 32E)", () => {
  it("docs/PAGE_AUDIT.md records the env-absent composition", () => {
    const doc = fs.readFileSync(DOCS, "utf8");
    expect(doc).toContain("Pass 32E");
    expect(doc).toContain("env-absent");
    expect(doc).toContain("passed >= 2014");
    expect(doc).toContain("skipped == 5");
  });

  it("has no describe-level DATABASE_URL skip outside the five live E2E guards", () => {
    const files: string[] = [];
    listTestFiles(path.join(ROOT, "src"), files);
    let hits = 0;
    for (const f of files) hits += countCodeMatches(f, DESCRIBE_SKIP_DB);
    expect(hits).toBe(0);
  });

  it("keeps exactly the five live E2E it.skipIf(DATABASE_URL) guards in dashboardTabs", () => {
    expect(countCodeMatches(DASHBOARD, IT_SKIP_DB)).toBe(5);
  });
});

describe("env immutability + pool isolation lock (Pass 37)", () => {
  it("no src test assigns process.env.DATABASE_URL at runtime (VH1)", () => {
    const files: string[] = [];
    listTestFiles(path.join(ROOT, "src"), files);
    let hits = 0;
    for (const f of files) hits += countCodeMatches(f, ASSIGN_DB);
    expect(hits).toBe(0);
  });

  it("no src test deletes process.env.DATABASE_URL at runtime (VH7)", () => {
    const files: string[] = [];
    listTestFiles(path.join(ROOT, "src"), files);
    let hits = 0;
    for (const f of files) hits += countCodeMatches(f, DELETE_DB);
    expect(hits).toBe(0);
  });

  it("no src test forges then deletes DATABASE_URL in the same file (VH3 race)", () => {
    const files: string[] = [];
    listTestFiles(path.join(ROOT, "src"), files);
    const offenders: string[] = [];
    for (const f of files) {
      const assigns = countCodeMatches(f, ASSIGN_DB);
      const deletes = countCodeMatches(f, DELETE_DB);
      if (assigns > 0 && deletes > 0) offenders.push(path.relative(ROOT, f));
    }
    expect(offenders).toEqual([]);
  });

  it("no localhost:5432/sec10 reference remains in src tests (VH2)", () => {
    const files: string[] = [];
    listTestFiles(path.join(ROOT, "src"), files);
    const self = path.resolve(path.join(ROOT, "src/lib/envAbsentCoverageLock.test.ts"));
    let hits = 0;
    for (const f of files) {
      // This lock's own guard text mentions the sentinel; scan only targets.
      if (path.resolve(f) === self) continue;
      hits += countCodeMatches(f, SEC10);
    }
    expect(hits).toBe(0);
  });

  it("reportsRouteIsolation uses the db test query override, never env mutation (VH1/VH4)", () => {
    const src = fs.readFileSync(REPORTS, "utf8");
    expect(src).toContain("setTestQueryImpl");
    expect(src).not.toMatch(ASSIGN_DB);
    expect(src).not.toMatch(DELETE_DB);
    expect(src).not.toContain("timeout: 15000");
    expect(src).not.toContain("sec10");
  });

  it("docs/PAGE_AUDIT.md records BOTH env compositions (VH5/VH6)", () => {
    const doc = fs.readFileSync(DOCS, "utf8");
    expect(doc).toContain("Pass 37");
    expect(doc).toContain("env-loaded");
    expect(doc).toContain("env-absent");
    expect(doc).toContain("2081 passed");
    expect(doc).toContain("2076 passed");
    expect(doc).toContain("5 skipped");
    expect(doc).toContain("setTestQueryImpl");
  });
});
