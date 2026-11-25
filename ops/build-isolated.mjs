#!/usr/bin/env node
// Builds the application without any value of .env: for tests and checks on a developer's machine. `npm run build` is what a release uses.
//
//   npm run build:isolated        the production build in .next (and dist/worker.js), starting from an empty .next
//
// Next.js loads .env by itself. Here it does not apply it (__NEXT_PROCESSED_ENV), and every database variable is pinned to an address nothing answers, so even
// a change of that behaviour could not reach a database. Two more things it takes care of:
//   - .next is emptied first. On Windows, a .next left by the development server makes the build stop with "kill EPERM".
//   - `output: "standalone"` copies .env files into .next/standalone. They are removed, so the build folder holds no secrets.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { previewEnv } from "./test-db-safety.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** An environment for Next.js in which no value of .env is applied and no database variable reaches a database. `urls` names test databases only (checked). */
export const isolatedNextEnv = (base, urls = {}) => ({ ...previewEnv(base, urls), __NEXT_PROCESSED_ENV: "true", NEXT_TELEMETRY_DISABLED: "1" });
/** .env files of the standalone output, if any. */
export const standaloneEnvFiles = (dir = root) => { const d = join(dir, ".next", "standalone"); return existsSync(d) ? readdirSync(d).filter((f) => f === ".env" || f.startsWith(".env.")).map((f) => join(d, f)) : []; };

export function buildIsolated({ worker = true } = {}) {
  rmSync(join(root, ".next"), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  const env = { ...isolatedNextEnv(process.env), NODE_ENV: "production" }, run = (args) => spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 26 });
  const next = run([join(root, "node_modules/next/dist/bin/next"), "build"]);
  for (const f of standaloneEnvFiles()) rmSync(f, { force: true });
  if (next.status !== 0) return { status: next.status ?? 1, output: next.stdout + next.stderr };
  if (!worker) return { status: 0, output: next.stdout };
  const w = run([join(root, "node_modules/esbuild/bin/esbuild"), "src/worker/outbox.ts", "--bundle", "--platform=node", "--target=node20", "--packages=external", "--outfile=dist/worker.js"]);
  return { status: w.status ?? 1, output: next.stdout + w.stdout + w.stderr };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { const r = buildIsolated(); process.stdout.write(r.output); process.exit(r.status); }
