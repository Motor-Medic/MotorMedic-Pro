import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Pass 32E coverage lock.
 *
 * Guards the env-absent suite composition restored in this pass:
 *   - the 7 DB-adjacent suites + reportsRouteIsolation run and pass without
 *     DATABASE_URL (baseline 44de006: 2014 passed env-absent);
 *   - skipped == 5, limited to the five genuine live E2E guards in
 *     dashboardTabs.test.tsx;
 *   - no describe-level `describe.skipIf(!process.env.DATABASE_URL)` exists
 *     outside those live guards (the live guards are `it.skipIf`, not describe);
 *   - docs/PAGE_AUDIT.md records the composition.
 *
 * Reads source/docs only via node fs/path; no new dependency; no secret values.
 */

const ROOT = process.cwd();
const DOCS = path.join(ROOT, "docs/PAGE_AUDIT.md");
const DASHBOARD = path.join(ROOT, "src/components/dashboard/dashboardTabs.test.tsx");

const DESCRIBE_SKIP_DB = /describe\.skipIf\(!process\.env\.DATABASE_URL\)/;
const IT_SKIP_DB = /it\.skipIf\(!process\.env\.DATABASE_URL\)\(/;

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
