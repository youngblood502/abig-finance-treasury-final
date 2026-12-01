import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedNextEnv, standaloneEnvFiles } from "../ops/build-isolated.mjs";
import { FORBIDDEN_TEST_ENV } from "../ops/test-db-safety.mjs";

// Next.js loads .env by itself. The isolated build and the browser test must not use a value of it: shown here with Next's own loader and an .env of the test's own.
const root = join(__dirname, "..");
const load = (dir: string, env: Record<string, string>) => {
  const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|TEMP|TMP)$/i.test(k))) as Record<string, string>;
  const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(join(root, "node_modules/@next/env"))}).loadEnvConfig(${JSON.stringify(dir)}, false, { info() {}, error() {} }); console.log(JSON.stringify({ a: process.env.SENTINEL ?? null, db: process.env.DATABASE_URL ?? null, key: process.env.APP_ENCRYPTION_KEY ?? null }))`], { env: { ...keep, ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  return JSON.parse(r.stdout);
};

describe("the isolated build", () => {
  it("applies no value of .env, although Next.js would", () => {
    const dir = mkdtempSync(join(tmpdir(), "abig-env-"));
    try {
      writeFileSync(join(dir, ".env"), "SENTINEL=from-dotenv\nDATABASE_URL=postgresql://x:x@db.invalid/real\nAPP_ENCRYPTION_KEY=real\n");
      expect(load(dir, {})).toEqual({ a: "from-dotenv", db: "postgresql://x:x@db.invalid/real", key: "real" });             // what Next.js does by itself
      const iso = isolatedNextEnv({}), got = load(dir, iso as Record<string, string>);
      expect(got).toEqual({ a: null, db: iso.DATABASE_URL, key: null }); expect(iso.DATABASE_URL).not.toContain("db.invalid");
      // Without the flag, the pinned database variables would still win: two independent safeguards.
      const { __NEXT_PROCESSED_ENV: _f, ...pinned } = iso; expect(load(dir, pinned as Record<string, string>).db).toBe(iso.DATABASE_URL);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("pins every database variable, whatever it is started with, and refuses a database that is not a test database", () => {
    const iso = isolatedNextEnv(Object.fromEntries(FORBIDDEN_TEST_ENV.map((k: string) => [k, "postgresql://x:x@localhost:5433/abig_treasury"]))) as Record<string, string>;
    for (const k of FORBIDDEN_TEST_ENV) expect(iso[k]).not.toContain("5433");
    expect(() => isolatedNextEnv({}, { DATABASE_URL: "postgresql://x:x@localhost:5433/abig_treasury" })).toThrow(/safety check failed/i);
  });
  it("finds the .env files Next.js copies into the standalone output, and nothing else", () => {
    const dir = mkdtempSync(join(tmpdir(), "abig-sa-"));
    try {
      expect(standaloneEnvFiles(dir)).toEqual([]);
      const s = join(dir, ".next", "standalone"); mkdirSync(s, { recursive: true }); for (const f of [".env", ".env.production", "server.js", ".environment"]) writeFileSync(join(s, f), "x");
      expect(standaloneEnvFiles(dir).sort()).toEqual([join(s, ".env"), join(s, ".env.production")]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
