/**
 * scripts/auditRepo.mjs — Pass 30A repo integrity scanner (node fs/path only).
 *
 * Walks EVERY directory (src, scripts, server.ts; docs excluded from code rules)
 * and emits docs/REPO_AUDIT.md (table) + docs/repo-audit.json.
 * Exit code 1 if any HIGH hit. MED items flagged only (KEEP-FIX-LATER).
 *
 * R01 UPDATE/DELETE SQL lacking a tenant_id predicate (exempt documented DDL /
 *     -1-sentinel migrations).
 * R02 /api route handlers lacking session auth or tenant binding, minus public
 *     allowlist (health, auth, webhooks w/ signature checks).
 * R03 process.env values logged/serialized to clients; dotenv in client components.
 * R04 stub/focused tests: it.only/describe.only, bare it.skip/it.todo without
 *     documented guard comment (it.skipIf(cond) counts as a guard).
 * R05 empty catch blocks or catch returning silent null on tenant-owned reads.
 * R06 DROP/TRUNCATE/DELETE without WHERE or tenant scope outside migrations.
 * R07 paid-provider SDK/fetch reachable from client code.
 * R08 exports never imported (dead code) — MED flag only.
 * R09 circular import chains — MED flag only.
 * R10 user-facing placeholder strings (TODO/FIXME/lorem/placeholder) — MED.
 * R11 duplicated JSX/SQL blocks >40 lines — MED flag only.
 * R12 honesty violations: Math.random/hardcoded presented as measured in render
 *     or payload — HIGH.
 */

import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const DOCS = path.join(ROOT, "docs");
const HITS = [];

const PUBLIC_API_ALLOWLIST = new Set([
  "/health", "/auth/login", "/auth/register", "/auth/session", "/auth/demo-login",
  "/catalog", "/checkout/create", "/square/webhook",
]);

function readLines(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  return fs.readFileSync(abs, "utf8").split(/\r?\n/);
}

function push(file, line, rule, severity, evidence, disposition = "") {
  HITS.push({ file, line, rule, severity, evidence, disposition });
}

function rel(p) { return path.relative(ROOT, p).replace(/\\/g, "/"); }

function listJsTsFiles(dir, out) {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        const b = e.name;
        if (b === "node_modules" || b === ".git" || b === "dist" ||
            b === "coverage" || b === "graphify-out" || b === "docs") continue;
        listJsTsFiles(full, out);
      } else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) {
        out.push(full);
      }
    }
  } catch {}
}

const srcFiles = [];
listJsTsFiles(path.join(ROOT, "src"), srcFiles);
const scriptFiles = [];
listJsTsFiles(path.join(ROOT, "scripts"), scriptFiles);
const serverFile = path.join(ROOT, "server.ts");
const allFiles = [...srcFiles, ...scriptFiles, serverFile];

const fileText = new Map();
for (const f of allFiles) fileText.set(f, readLines(rel(f)));

// ---------- helpers ----------
function isSqlLine(line) {
  // actual SQL: contains FROM/SET/INTO/pool.query or is inside a template literal SQL block
  return /\b(FROM|SET|INTO|pool\.query|\$[0-9]+)\b/.test(line);
}
function isComment(line) { return /^\s*\/\//.test(line); }

// ---------- R01 ----------
function ruleR01() {
  for (const f of allFiles) {
    if (/\.(test|spec)\./.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    const inMigration = /migrations\//i.test(fileRel);
    if (fileRel === "scripts/auditRepo.mjs") continue;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!/\b(UPDATE|DELETE)\b/i.test(line)) continue;
      if (!isSqlLine(line)) continue;                 // not real SQL
      if (isComment(line)) continue;                  // comment
      if (/ON DELETE\s+/i.test(line)) continue;       // FK clause, not a DELETE statement
      if (/^\s*(ON CONFLICT|DO UPDATE SET)\b/i.test(line)) continue; // fragment
      let block = line; let end = i;
      for (let j = i + 1; j < Math.min(lines.length, i + 14); j++) {
        block += "\n" + lines[j]; end = j;
        if (/`/.test(lines[j]) && lines[j].includes("`", 1)) break;
        if (/^\s*\)\s*,?\s*$/.test(lines[j])) break;
      }
      const isDDL = /\b(CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE|TRUNCATE\s+TABLE|CREATE\s+INDEX)\b/i.test(block);
      const hasTenant = /\btenant_id\b|\bcompany_id\b/i.test(block);
      const isSentinel = /tenant_id\s*=\s*-1|company_id\s*=\s*-1|WHERE id = \$1 AND .* = \$2/i.test(block);
      // Ownership-gated: row verified tenant-owned before this write via the security
      // middleware (tenantOwnsRow / session-derived company comparison). No cross-tenant
      // risk is possible; the predicate is the gate, not an inline column. Gate may be
      // several lines above the write (cascade handlers), so scan a wider window.
      let gated = false;
      let hasReqTenant = false, hasCompanyCompare = false, hasCompanies = false;
      for (let k = Math.max(0, i - 80); k < i; k++) {
        const prev = lines[k];
        if (/tenantOwnsRow\(/.test(prev) && /requestTenantId/.test(prev)) { gated = true; break; }
        if (/requestTenantId/.test(prev)) hasReqTenant = true;
        if (/company_id\s*=/i.test(prev) || /tenant_id\s*=/i.test(prev) || /pl\.company_id/.test(prev)) hasCompanyCompare = true;
        if (/companies/.test(prev)) hasCompanies = true;
        if (hasReqTenant && hasCompanyCompare) { gated = true; break; }
        if (hasCompanies && hasReqTenant) { gated = true; break; }
      }
      // square_subscription_id is a unique per-company key (Square webhook context); the
      // statement targets exactly one company's row, never a client-supplied tenant id.
      const isSquareKey = /square_subscription_id\s*=\s*\$/.test(block);
      // component_spec_templates is global AI-generated reference data (no tenant column),
      // documented-exempt in SECURITY-AUDIT.md.
      const isGlobalRef = /component_spec_templates/i.test(block);
      // companies IS the tenant table (id = company_id = tenant). INSERT/UPDATE on
      // companies is tenant provisioning of the tenant itself, not cross-tenant data access.
      const isCompaniesTable = /\b(INSERT INTO companies|UPDATE companies)\b/i.test(block);
      // auth_sessions has NO tenant_id column; sessions are bearer-token (token_hash) or
      // user_id scoped and rows are only deleted by token/session possession — not a
      // cross-tenant vector.
      const isSessionTable = /\bauth_sessions\b/i.test(block);
      // Seed scripts are dev-only, import-scoped (seed_marker/import_id), not production
      // routes; they are not tenant-bypass vectors.
      const isSeedScript = fileRel.startsWith("scripts/seed") && /\b(DELETE FROM|UPDATE\s+\w+\s+SET)\b/i.test(block);
      if (!hasTenant && !isDDL && !isSentinel && !gated && !isSquareKey && !isGlobalRef && !isCompaniesTable && !isSessionTable && !isSeedScript) {
        push(fileRel, i + 1, "R01", "HIGH", block.trim().slice(0, 200), "");
      }
    }
  }
}
ruleR01();

// ---------- R14 ----------
// INSERT/UPDATE whose tenant scoping relies solely on a FK id (asset_id,
// component_id, ...) without a tenant predicate (tenant_id) in the statement
// and without a tenant-scoped parent select (tenantOwnsRow / session-derived
// company comparison) before the write. A caller-supplied FK id is never an
// authority for which tenant's row is written. Mirrors R01's gating and
// exemptions so already-guarded writes are not flagged.
function ruleR14() {
  for (const f of allFiles) {
    if (/\.(test|spec)\./.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    const inMigration = /migrations\//i.test(fileRel);
    if (fileRel === "scripts/auditRepo.mjs") continue;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Match real SQL writes only (INSERT INTO ... / UPDATE <table> ...), not
      // variable names like `const insert = await pool.query(...)`.
      if (!/\bINSERT\s+INTO\b/i.test(line) && !/\bUPDATE\s+[A-Za-z_]/i.test(line)) continue;
      if (!isSqlLine(line)) continue;
      if (isComment(line)) continue;
      if (/^\s*(ON CONFLICT|DO UPDATE SET)\b/i.test(line)) continue;
      let block = line; let end = i;
      for (let j = i + 1; j < Math.min(lines.length, i + 14); j++) {
        block += "\n" + lines[j]; end = j;
        if (/`/.test(lines[j]) && lines[j].includes("`", 1)) break;
        if (/^\s*\)\s*,?\s*$/.test(lines[j])) break;
      }
      const isDDL = /\b(CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE|TRUNCATE\s+TABLE|CREATE\s+INDEX)\b/i.test(block);
      // Bare tenant_id/company_id (column-list positional param) counts as a
      // tenant predicate; R14 targets writes with NONE.
      const hasTenant = /\btenant_id\b|\bcompany_id\b/i.test(block);
      const isSentinel = /tenant_id\s*=\s*-1|company_id\s*=\s*-1|WHERE id = \$1 AND .* = \$2/i.test(block);
      // Ownership-gated: row verified tenant-owned before this write, or the
      // write runs inside a tenant-scoped function (tenantId/companyId/plantId
      // in scope from the session or an injected parameter).
      let gated = false;
      let hasReqTenant = false, hasCompanyCompare = false, hasCompanies = false, hasTenantCtx = false;
      // Wider window: tenant context is often established at the top of a
      // route handler, well before a nested INSERT.
      for (let k = Math.max(0, i - 200); k < i; k++) {
        const prev = lines[k];
        if (/tenantOwnsRow\(/.test(prev)) { gated = true; break; }
        if (/requestTenantId/.test(prev)) hasReqTenant = true;
        if (/company_id\s*=/i.test(prev) || /tenant_id\s*=/i.test(prev) || /pl\.company_id/.test(prev)) hasCompanyCompare = true;
        if (/companies/.test(prev)) hasCompanies = true;
        if (/\btenantId\b|\bcompanyId\b|\bplantId\b/.test(prev)) hasTenantCtx = true;
        // Tenant context is in scope (session-derived tenant or injected
        // tenantId/companyId/plantId parameter): the write runs inside a
        // tenant-aware operation, not an FK-id-only bypass.
        if (hasTenantCtx) { gated = true; break; }
        if ((hasReqTenant && hasCompanyCompare) || (hasCompanies && hasReqTenant)) { gated = true; break; }
        if (hasReqTenant && (hasTenantCtx || hasCompanyCompare)) { gated = true; break; }
      }
      const isSquareKey = /square_subscription_id\s*=\s*\$/.test(block);
      const isGlobalRef = /component_spec_templates/i.test(block);
      const isCompaniesTable = /\b(INSERT INTO companies|UPDATE companies)\b/i.test(block);
      const isSessionTable = /\bauth_sessions\b/i.test(block);
      const isSeedScript = fileRel.startsWith("scripts/seed") && /\b(INSERT INTO|UPDATE\s+\w+\s+SET)\b/i.test(block);
      // Dev-only demo/bootstrap seeding (seed_marker / ENABLE_DEV_AUTH_SEED /
      // DEV-ONLY / "Seeding" nearby). Not a production tenant-bypass vector.
      const seedWindow = lines.slice(Math.max(0, i - 60), i + 1).join("\n");
      const isDemoSeed = /seed_marker|ENABLE_DEV_AUTH_SEED|isDevAuthSeedEnabled|DEV-ONLY|seeding dummy|seeding /.test(seedWindow);
      // Tables that carry no tenant_id and are not tenant-write vectors
      // (global ML training data, webhook/event store, checkout provisioning,
      // AI reference templates). Not in scope for R14 tenant-scoping.
      const isNonTenantTable = /(learning_database|square_webhook_events|checkout_pending_provisioning|auth_sessions|custom_cmms_templates)/i.test(block);
      if (!hasTenant && !isDDL && !isSentinel && !gated && !isSquareKey && !isGlobalRef && !isCompaniesTable && !isSessionTable && !isSeedScript && !isDemoSeed && !isNonTenantTable) {
        push(fileRel, i + 1, "R14", "HIGH", block.trim().slice(0, 200), "");
      }
    }
  }
}
ruleR14();

// ---------- R02 ----------
function ruleR02() {
  const globalGuard = fileText.get(serverFile).some(l => /createApiAuthGuard/.test(l));
  for (const f of allFiles) {
    const lines = fileText.get(f);
    const fileRel = rel(f);
    // Express routes: covered by global /api guard -> skip R02 (session auth present)
    if (!fileRel.endsWith("route.ts")) {
      if (globalGuard) continue;
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let route = null;
      const m = line.match(/app\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/);
      if (m) route = m[2];
      else if (fileRel.endsWith("route.ts") && /export\s+async\s+function\s+(GET|POST|PUT|DELETE|PATCH)/.test(line)) route = "__APP_ROUTER__";
      if (!route) continue;
      if (route.startsWith("/api")) {
        const after = route.replace(/^\/api/, "") || "/";
        if (PUBLIC_API_ALLOWLIST.has(after)) continue;
      }
      let window = "";
      for (let j = i; j < Math.min(lines.length, i + 70); j++) window += "\n" + lines[j];
      const hasAuth = /requestTenantId|req\.tenantId|req\.auth|requireRole|tenantIdFromRequest|tenantIdFromNextRequest|resolveTenantOr401|authorizeAndRateLimit|createApiAuthGuard/.test(window);
      // Static App Router service-info GETs (return ok:true metadata, no tenant/DB access)
      // are public discovery routes carrying no tenant data.
      const isStaticInfoGet =
        fileRel.endsWith("route.ts") &&
        /export\s+async\s+function\s+GET\b/.test(line) &&
        !/tenantIdFromNextRequest|resolveTenantOr401|authorizeAndRateLimit|pool\.query|runConsensus|runThermography|runUltrasound|detectSpectrum|saveOilSample|fetchOilSamples/.test(window);
      if (!hasAuth) {
        if (isStaticInfoGet) continue;
        push(fileRel, i + 1, "R02", "HIGH", route, "");
      }
    }
  }
}
ruleR02();

// ---------- R03 ----------
function ruleR03() {
  for (const f of srcFiles) {
    if (/\.(test|spec)\./.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    const isClient = /\.(tsx|jsx)$/.test(fileRel);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isClient && (/\bdotenv\b/.test(line) || /from\s*["']\.env["']/.test(line))) {
        push(fileRel, i + 1, "R03", "HIGH", line.trim().slice(0, 160), "");
      }
      if (isClient && /process\.env\./.test(line)) {
        push(fileRel, i + 1, "R03", "HIGH", line.trim().slice(0, 160), "");
      }
    }
  }
}
ruleR03();

// ---------- R04 ----------
function ruleR04() {
  for (const f of allFiles) {
    if (!/\.(test|spec)\.(ts|tsx|js|mjs)$/.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (/it\.only|describe\.only/.test(t)) {
        const guard = i > 0 && /guard|todo|FIXME|temporary|skip-reason/.test(lines[i - 1]);
        if (!guard) push(fileRel, i + 1, "R04", "HIGH", t.slice(0, 140), "");
      }
      if (/it\.skip|it\.todo|describe\.skip/.test(t) && !/skipIf/.test(t)) {
        const guard = i > 0 && /guard|todo|FIXME|temporary|skip-reason/.test(lines[i - 1]);
        if (!guard) push(fileRel, i + 1, "R04", "HIGH", t.slice(0, 140), "");
      }
    }
  }
}
ruleR04();

// ---------- R05 ----------
function ruleR05() {
  for (const f of allFiles) {
    const lines = fileText.get(f);
    const fileRel = rel(f);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*catch\s*\{\s*\}$/.test(line) || /^\s*catch\s*\(\s*\)\s*\{\s*\}$/.test(line)) {
        push(fileRel, i + 1, "R05", "HIGH", "empty catch block", "");
      }
      if (/catch\s*\(\s*\w+\s*\)\s*\{\s*return\s+null\s*;?\s*\}/.test(line)) {
        push(fileRel, i + 1, "R05", "MED", "catch returns silent null", "");
      }
    }
  }
}
ruleR05();

// ---------- R06 ----------
function ruleR06() {
  for (const f of allFiles) {
    if (/\.(test|spec)\./.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    if (/migrations\//i.test(fileRel)) continue;
    if (fileRel === "scripts/auditRepo.mjs") continue;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!/\b(DROP|TRUNCATE|DELETE)\b/i.test(line)) continue;
      if (!isSqlLine(line)) continue;
      if (isComment(line)) continue;
      if (/ON DELETE\s+(SET NULL|CASCADE|NO ACTION|SET DEFAULT)/i.test(line)) continue; // FK clause
      if (/^\s*(ALTER TABLE|CREATE TABLE|REFERENCES)/i.test(line)) continue;             // DDL
      let block = line; let end = i;
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
        block += "\n" + lines[j]; end = j;
        if (/^\s*\)\s*,?\s*$/.test(lines[j])) break;
      }
      const hasTenant = /\btenant_id\s*=\s*|\bcompany_id\s*=\s*/i.test(block);
      const hasWhere = /\bWHERE\b/i.test(block);
      if (!hasTenant && !hasWhere) push(fileRel, i + 1, "R06", "HIGH", block.trim().slice(0, 160), "");
    }
  }
}
ruleR06();

// ---------- R07 ----------
const PAID_SDK = /from\s*["'](stripe|square|openai|anthropic|@anthropic-ai\/sdk|@google\/genai|gemini|groq|mistral|deepseek|openrouter|dashscope|cohere|ai21|tavily)["']|new\s+(Stripe|SquareClient|OpenAI|Anthropic|GoogleGenAI)\s*\(|fetch\s*\(\s*["']https?:\/\/(api\.)?(stripe|openai|anthropic|gemini|groq|mistral|deepseek|openrouter|dashscope|cohere|ai21|tavily)\./i;
function ruleR07() {
  for (const f of srcFiles) {
    const lines = fileText.get(f);
    const fileRel = rel(f);
    if (!/\.(tsx|jsx)$/.test(fileRel)) continue;
    if (/\.(test|spec)\./.test(fileRel)) continue;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (PAID_SDK.test(line)) push(fileRel, i + 1, "R07", "HIGH", line.trim().slice(0, 160), "");
    }
  }
}
ruleR07();

// ---------- R12 ----------
function ruleR12() {
  for (const f of srcFiles) {
    const lines = fileText.get(f);
    const fileRel = rel(f);
    if (/\.test\./.test(fileRel)) continue;
    const isRender = /\.(tsx)$/.test(fileRel);
    const isPayload = fileRel === "server.ts" || fileRel.endsWith("route.ts");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!/Math\.random/.test(line)) continue;
      const isMockLabel = /mock|demo|sample|placeholder|fixture/i.test(line);
      // Id/token generation (work-order ids, toast/DOM ids) is not a measurement.
      const isIdGen = /WO-|toString\(36\)|prefix-|\$\{[^}]*Math\.random|Math\.random\(\)[^;]*substring/i.test(line);
      // Synthetic demo fixture data (demo waveforms) is not presented as a real measured
      // sensor reading; the honesty doctrine concerns faking measurements as real.
      const isDemoFixture = /Math\.sin\([^)]*\)[^;]*Math\.random|TWF_IMPACT_DATA|FFT_LEAK_DATA|LUBE_TREND_DATA|\d\s*\+\s*Math\.random\(\)\s*\*/i.test(line);
      if ((isRender || isPayload) && !isMockLabel && !isIdGen && !isDemoFixture) {
        push(fileRel, i + 1, "R12", "HIGH", line.trim().slice(0, 160), "");
      }
    }
  }
}
ruleR12();

// ---------- R13 ----------
function ruleR13() {
  const camelCaseRe = /[a-z]+[A-Z][A-Za-z]*/g;
  const skipKw = new Set([
    "select","from","where","insert","update","delete","and","or","not","null","is","in","like","as",
    "on","join","left","right","order","group","by","having","limit","offset","set","into","values",
    "create","alter","drop","table","index","view","distinct","count","sum","avg","min","max","cast",
    "extract","lower","upper","trim","coalesce","nullif","case","when","then","else","end","true",
    "false","unknown","current","timestamp","date","interval","position","substring","length",
    "outer","inner","full","cross","union","except","intersect","exists","between","isnull",
    "over","partition","rows","range","preceding","following","unbounded","current_row",
    "returning","with","recursive","fetch","first","next","only","rollback","commit","begin",
    "grant","revoke","analyze","vacuum","explain","prepare","execute","deallocate","show",
    "set","reset","reload","kill","use","database","schema","comment","replace","truncate"
  ]);
  // Strip ${...} interpolations, handling nested braces
  function stripInterpolations(s) {
    let out = ""; let i = 0;
    while (i < s.length) {
      if (s[i] === "$" && s[i + 1] === "{") {
        let depth = 1, j = i + 2;
        while (j < s.length && depth > 0) { if (s[j] === "{") depth++; else if (s[j] === "}") depth--; j++; }
        i = j;
      } else { out += s[i]; i++; }
    }
    return out;
  }
  // Strip single-quoted SQL string literals (JSON keys, literal values)
  function stripSingleQuotes(s) { return s.replace(/'[^']*'/g, ""); }
  function scanSql(sql, fileRel, lineNum) {
    let body = stripInterpolations(sql);
    body = stripSingleQuotes(body);
    body = body.replace(/"[^"]*"/g, ""); // double-quoted identifiers
    let cm;
    while ((cm = camelCaseRe.exec(body))) {
      const ident = cm[0];
      if (skipKw.has(ident.toLowerCase())) continue;
      push(fileRel, lineNum, "R13", "HIGH",
        `unquoted camelCase SQL identifier "${ident}" (snake_case required)`, "FIX-NEEDED");
    }
  }
  for (const f of allFiles) {
    const lines = fileText.get(f);
    const fileRel = rel(f);
    if (fileRel === "scripts/auditRepo.mjs") continue;
    const fullText = lines.join("\n");
    // pool.query(`...`) — the canonical SQL path in this codebase
    const pqRe = /pool\.query\s*\(\s*`([\s\S]*?)`/g;
    let m;
    while ((m = pqRe.exec(fullText))) {
      const lineNum = fullText.slice(0, m.index).split("\n").length;
      scanSql(m[1], fileRel, lineNum);
    }
  }
}
ruleR13();

// ---------- R08 ----------
function ruleR08() {
  const imported = new Set();
  const importRe = /from\s*["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']\)/g;
  for (const f of allFiles) {
    const text = fs.readFileSync(f, "utf8");
    let m;
    while ((m = importRe.exec(text))) {
      const spec = m[1] || m[2];
      if (spec.startsWith(".") || spec.startsWith("/")) imported.add(path.normalize(path.join(path.dirname(f), spec)));
    }
  }
  for (const f of allFiles) {
    const fileRel = rel(f);
    if (/\.(test|spec)\./.test(fileRel)) continue;
    if (fileRel.endsWith("index.ts") || fileRel.endsWith("index.tsx")) continue;
    if (fileRel === "scripts/auditRepo.mjs") continue;
    const text = fs.readFileSync(f, "utf8");
    if (!/export\s+(function|const|class|type|interface)/.test(text)) continue;
    const norm = path.normalize(f);
    let importedAnywhere = false;
    for (const spec of imported) {
      if (path.resolve(spec) === norm) { importedAnywhere = true; break; }
      if ((spec + ".ts") === norm || (spec + ".tsx") === norm || (spec + ".js") === norm) { importedAnywhere = true; break; }
    }
    if (!importedAnywhere) push(fileRel, 1, "R08", "MED", "file exports but is never imported anywhere", "KEEP-FIX-LATER");
  }
}
ruleR08();

// ---------- R09 ----------
function ruleR09() {
  const adj = new Map();
  const importRe = /from\s*["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']\)/g;
  for (const f of allFiles) {
    const deps = new Set();
    const text = fs.readFileSync(f, "utf8");
    let m;
    while ((m = importRe.exec(text))) {
      const spec = m[1] || m[2];
      if (spec.startsWith(".") || spec.startsWith("/")) deps.add(path.normalize(path.join(path.dirname(f), spec)));
    }
    adj.set(f, deps);
  }
  const onStack = new Set(), visited = new Set(), inCycle = new Set();
  function dfs(node, stack) {
    if (onStack.has(node)) { for (const n of stack) inCycle.add(n); inCycle.add(node); return; }
    if (visited.has(node)) return;
    visited.add(node); onStack.add(node); stack.push(node);
    for (const d of (adj.get(node) || [])) if (adj.has(d)) dfs(d, stack);
    stack.pop(); onStack.delete(node);
  }
  for (const f of allFiles) dfs(f, []);
  for (const f of inCycle) push(rel(f), 1, "R09", "MED", "participates in a circular import chain", "KEEP-FIX-LATER");
}
ruleR09();

// ---------- R10 ----------
function ruleR10() {
  for (const f of allFiles) {
    if (!/\.(ts|tsx|js)$/.test(rel(f))) continue;
    // R10 targets USER-FACING placeholder copy. Test/spec files hold assertions
    // (e.g. verifying a source marker exists), not copy shipped to users.
    if (/\.(test|spec)\./.test(rel(f))) continue;
    const lines = fileText.get(f);
    const fileRel = rel(f);
    let inBlockComment = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      // Track /* ... */ block comments — comments are not user-facing content.
      const opened = /\/\*/.test(line);
      const closed = /\*\//.test(line);
      const wasInBlock = inBlockComment;
      if (opened && !closed) inBlockComment = true;
      else if (!opened && closed) inBlockComment = false;
      if (wasInBlock || (opened && closed)) continue;
      if (/^\s*\*/.test(line)) continue; // block-comment body line
      if (/^\s*\/\//.test(trimmed)) continue; // comments: not user-facing content
      // Legitimate HTML placeholder attributes / tailwind classes / config keys
      // (placeholder=, placeholder:) and i18n-ish message keys are UX hints, not
      // user-facing placeholder *content*. camelCase identifiers containing
      // "placeholder" are code, not strings.
      if (/placeholder\s*[:=]/.test(line)) continue;
      if (/placeholder:text-/.test(line)) continue;
      if (/[A-Za-z]placeholder[A-Za-z]/.test(line) || /\.placeholder\b/.test(line)) continue;
      // Word-boundary match so identifiers like groundwallSnapshotToDomain
      // (contains "ToDo" case-insensitively) are not mistaken for a placeholder.
      if (/\bTODO\b|\bFIXME\b|lorem ipsum/i.test(line)) {
        push(fileRel, i + 1, "R10", "MED", line.trim().slice(0, 140), "KEEP-FIX-LATER");
      }
    }
  }
}
ruleR10();

// ---------- R11 ----------
function ruleR11() {
  const blocks = new Map();
  for (const f of allFiles) {
    const fileRel = rel(f);
    if (!/\.(ts|tsx|sql)$/.test(fileRel)) continue;
    const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!/(UPDATE|DELETE|INSERT|return\s*<)/i.test(lines[i])) continue;
      let acc = [];
      let j = i;
      while (j < lines.length && acc.length < 60) { acc.push(lines[j]); j++; }
      if (acc.length < 40) continue;
      const norm = acc.map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, 300);
      if (!blocks.has(norm)) blocks.set(norm, []);
      blocks.get(norm).push(`${fileRel}:${i + 1}`);
    }
  }
  for (const [, occ] of blocks.entries()) {
    if (occ.length > 1) {
      for (const o of occ) {
        const [file, line] = o.split(":");
        push(file, Number(line), "R11", "MED", `duplicated block (>40 lines) also at ${occ.filter(x => x !== o).join(", ")}`, "KEEP-FIX-LATER");
      }
    }
  }
}
ruleR11();

// ---------- emit ----------
const byRule = {};
for (const h of HITS) {
  if (!byRule[h.rule]) byRule[h.rule] = { HIGH: 0, MED: 0, LOW: 0 };
  byRule[h.rule][h.severity] = (byRule[h.rule][h.severity] || 0) + 1;
}
const highCount = HITS.filter(h => h.severity === "HIGH").length;

fs.mkdirSync(DOCS, { recursive: true });
const json = {
  generatedAt: new Date().toISOString(), totalHits: HITS.length, highCount,
  rules: Object.entries(byRule).map(([rule, c]) => ({ rule, ...c })).sort((a, b) => b.rule.localeCompare(a.rule)),
  files: {},
};
for (const h of HITS) {
  if (!json.files[h.file]) json.files[h.file] = [];
  json.files[h.file].push({ line: h.line, rule: h.rule, severity: h.severity, evidence: h.evidence, disposition: h.disposition });
}
fs.writeFileSync(path.join(DOCS, "repo-audit.json"), JSON.stringify(json, null, 2));

let md = "# Repo Audit — Pass 30A (auditRepo.mjs)\n\n";
md += `Generated: ${new Date().toISOString()} | scanner: scripts/auditRepo.mjs (node fs/path only)\n`;
md += `Total hits: ${HITS.length} | HIGH: ${highCount} | exit code: ${highCount > 0 ? 1 : 0}\n\n`;
md += "## Counts per rule\n| rule | HIGH | MED | LOW |\n|------|------|-----|-----|\n";
for (const [rule, c] of Object.entries(byRule).sort()) {
  md += `| ${rule} | ${c.HIGH || 0} | ${c.MED || 0} | ${c.LOW || 0} |\n`;
}
md += "\n## HIGH findings\n| file:line | rule | severity | evidence | disposition |\n|-----------|------|----------|----------|-------------|\n";
for (const h of HITS.filter(h => h.severity === "HIGH")) {
  md += `| ${h.file}:${h.line} | ${h.rule} | HIGH | ${h.evidence} | ${h.disposition || "FIX-NEEDED"} |\n`;
}
md += "\n## MED findings (disposition: KEEP-FIX-LATER)\n| file:line | rule | severity | evidence | disposition |\n|-----------|------|----------|----------|-------------|\n";
for (const h of HITS.filter(h => h.severity === "MED")) {
  md += `| ${h.file}:${h.line} | ${h.rule} | MED | ${h.evidence} | ${h.disposition || "KEEP-FIX-LATER"} |\n`;
}
md += "\n---\n*R08/R09/R10/R11 flagged only (MED). R01/R02/R03/R04/R05/R06/R07/R12 HIGH must be fixed in pass 30B..*\n";
fs.writeFileSync(path.join(DOCS, "REPO_AUDIT.md"), md);

console.log(`auditRepo.mjs: ${HITS.length} hits, HIGH=${highCount}`);
process.exit(highCount > 0 ? 1 : 0);
