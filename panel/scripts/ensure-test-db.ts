/**
 * ensure-test-db.ts — safety net for ad-hoc scripts.
 *
 * Any script that writes to the database through `src/db.ts` (directly or via
 * modules like `src/auth.ts`) MUST import this module FIRST so that the
 * production database (`database/panel.db`) is never touched accidentally.
 *
 * How it works: Bun/Node evaluate static imports in declaration order, so
 * placing this import before any `../src/*` import guarantees it runs before
 * `src/config.ts` resolves `config.databasePath`. If `DATABASE_PATH` is not
 * already set, we clone the known-good test fixture `database/panel-test.db`
 * into a per-process file and point the environment at it.
 *
 * If `DATABASE_PATH` IS set (e.g. the suite runner), this is a no-op.
 */

import { existsSync, copyFileSync } from "fs";
import { resolve } from "path";

const PANEL_DIR = resolve(import.meta.dir, "..");
const TEMPLATE_DB = resolve(PANEL_DIR, "database", "panel-test.db");

if (!process.env.DATABASE_PATH) {
  if (!existsSync(TEMPLATE_DB)) {
    throw new Error(
      `[ensure-test-db] Template test DB not found at ${TEMPLATE_DB}. ` +
        `Run \`bun run test\` once from ${PANEL_DIR} to generate it, ` +
        `or set DATABASE_PATH explicitly before running this script.`,
    );
  }

  const isolatedPath = resolve(
    PANEL_DIR,
    "database",
    `panel-test-script-${process.pid}.db`,
  );

  copyFileSync(TEMPLATE_DB, isolatedPath);
  process.env.DATABASE_PATH = isolatedPath;
  process.env.NODE_ENV = process.env.NODE_ENV ?? "test";

  console.log(
    `[ensure-test-db] DATABASE_PATH was not set — redirecting writes to ${isolatedPath} ` +
      `(cloned from panel-test.db). Set DATABASE_PATH to override.`,
  );
} else {
  console.log(
    `[ensure-test-db] DATABASE_PATH already set (${process.env.DATABASE_PATH}) — leaving it untouched.`,
  );
}
