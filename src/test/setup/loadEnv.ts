/**
 * Pass 37 — deterministic environment composition for tests.
 *
 * The suite must not depend on incidental import order for DATABASE_URL:
 * `dashboardTabs.test.tsx` decides its five live E2E guards at collection
 * time (`it.skipIf(!process.env.DATABASE_URL)`), while `src/lib/db.ts` only
 * calls dotenv.config() when some test happens to import it first. Loading the
 * env file in a setup file (runs before each test module) makes the default
 * `vitest run` composition env-loaded without any test mutating process.env.
 *
 * Env-absent composition: set `VITEST_SKIP_ENV_FILE=1`. An explicitly empty
 * `DATABASE_URL` is NOT usable for that on Windows (setting a variable to ""
 * removes it from the child environment, so dotenv would repopulate it).
 * No values are printed; dotenv only sets variables.
 */
import dotenv from "dotenv";

if (process.env.VITEST_SKIP_ENV_FILE !== "1") {
  dotenv.config();
}
