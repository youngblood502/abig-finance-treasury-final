#!/usr/bin/env node
// Compares the uploaded files with the database that names them. Reads both and changes neither. Part of a restore (docs/RECOVERY.md), and safe to run any time.
//   MIGRATION_DATABASE_URL=... STORAGE_DIR=... node ops/verify-files.mjs
// Exit 0: every file the database names is there, with its size and content. Exit 1: some are missing or different; each is listed by its id, never by name.
// Files nothing names (an interrupted upload) are counted, not treated as a fault.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const url = process.env.MIGRATION_DATABASE_URL, dir = process.env.STORAGE_DIR;
if (!url || !dir) { console.error("Set MIGRATION_DATABASE_URL (the owner role) and STORAGE_DIR."); process.exit(2); }
const c = new pg.Client({ connectionString: url }); await c.connect();
let named;
try {
  await c.query("BEGIN READ ONLY");
  named = (await c.query("SELECT 'attachment' AS kind, id, object_key, size_bytes::int AS size, sha256 FROM attachments UNION ALL SELECT 'company logo', id, object_key, size_bytes, sha256 FROM company_logos UNION ALL SELECT 'transfer letter', id, object_key, size_bytes, sha256 FROM transfer_letters WHERE object_key IS NOT NULL UNION ALL SELECT 'letterhead image', id, object_key, size_bytes, sha256 FROM letter_assets ORDER BY 1, 2")).rows;
} finally { await c.end(); }
let present; try { present = new Set(readdirSync(dir)); } catch (e) { console.error(`cannot read STORAGE_DIR: ${e.code}`); process.exit(1); }
const bad = [];
for (const f of named) {
  if (!present.has(f.object_key)) { bad.push(`missing    ${f.kind} ${f.id}`); continue; }
  const data = readFileSync(join(dir, f.object_key));
  if (data.length !== f.size || createHash("sha256").update(data).digest("hex") !== f.sha256.trim()) bad.push(`different  ${f.kind} ${f.id}`);
}
const keys = new Set(named.map((f) => f.object_key)), extra = [...present].filter((f) => !keys.has(f)).length;
for (const b of bad) console.log(b);
console.log(`${named.length} files named by the database: ${named.length - bad.length} as recorded, ${bad.length} not. ${extra} file(s) nothing names.`);
process.exit(bad.length ? 1 : 0);
