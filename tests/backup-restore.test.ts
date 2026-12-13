import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { actAs, ADMIN_URL, ASKU, authorized, AWASH, mk, rows, setupDb, urlFor, user } from "./helpers";

// ops/backup.sh and ops/restore-drill.sh, run as they are on disposable databases with deliberately introduced faults. A drill passes only a backup that is whole,
// restores to exactly what was backed up, is sound, and has no gap but those on the approved list.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });
const root = join(__dirname, ".."), DB = "abig_test_backup", OTHER = "abig_test_backup_other", DAILY = "c0000000-0000-4000-8000-000000000004", BEES = "c0000000-0000-4000-8000-000000000003", BERBERO = "c0000000-0000-4000-8000-000000000002";
/** Git's bash on Windows, never WSL's; its tools write C:/x as /c/x. */
const BASH = existsSync("C:/Program Files/Git/bin/bash.exe") ? "C:/Program Files/Git/bin/bash.exe" : "bash", WIN = process.platform === "win32";
const unix = (p: string) => (WIN ? p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`) : p);
const script = (name: string, env: Record<string, string>) => {
  const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|TEMP|TMP|HOME|USERPROFILE)$/i.test(k))) as Record<string, string>;
  const r = spawnSync(BASH, ["-c", `${WIN ? "PATH='/c/Program Files/PostgreSQL/18/bin':\"$PATH\"; " : ""}bash '${unix(join(root, "ops", name))}'`], { encoding: "utf8", env: { ...keep, ...env } as unknown as NodeJS.ProcessEnv, maxBuffer: 1 << 26 });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
let dir = "", db: Client, good = "", store = ""; let n = 0;
/** A fresh copy of the good backup to spoil. */
const copy = () => { const d = join(dir, `b${++n}`); cpSync(good, d, { recursive: true }); return d; };
const file = (d: string, start: string) => join(d, readdirSync(d).find((f) => f.startsWith(start) && !f.endsWith(".sig"))!);
const edit = (path: string, change: (s: string) => string) => { const was = readFileSync(path, "utf8"), now = change(was); expect(now).not.toBe(was); writeFileSync(path, now); };
/** Recomputes the checksums (and the manifest's own line count), as someone covering a change would. */
const cover = (d: string) => {
  const m = file(d, "abig-manifest-"); const lines = readFileSync(m, "utf8").trimEnd().split("\n"); lines[lines.length - 1] = `end|${lines.length - 1}`; writeFileSync(m, lines.join("\n") + "\n");
  writeFileSync(file(d, "SHA256SUMS-"), readdirSync(d).filter((f) => f.startsWith("abig-")).map((f) => `${sha(readFileSync(join(d, f)))}  ${f}`).join("\n") + "\n");
};
const GAPS = [`gap|ACCOUNT|${BERBERO}`, `gap|THREE_PEOPLE|${BEES}`, ...["ACCOUNT", "AUTHORIZER", "THREE_PEOPLE", "VERIFIER"].map((c) => `gap|${c}|${DAILY}`)];
const list = (lines: string[]) => { const f = join(dir, `list${++n}.txt`), text = "# approved by the system owner, test\n" + lines.join("\n") + "\n"; writeFileSync(f, text); return { SETUP_GAPS_APPROVED: unix(f), SETUP_GAPS_APPROVED_SHA256: sha(text) }; };
const drill = (d: string, env: Record<string, string> = list(GAPS)) => script("restore-drill.sh", { ADMIN_DATABASE_URL: ADMIN_URL, BACKUP_DIR: unix(d), DRILL_DB_PREFIX: "abig_test_restore_drill", ...env });
const backup = (d: string, extra: Record<string, string> = {}, name = DB) => script("backup.sh", { MIGRATION_DATABASE_URL: urlFor(name), BACKUP_DIR: unix(d), STORAGE_DIR: unix(store), ...extra });
/** A backup of the database as `change` leaves it, undone afterwards (safeguards off, as a careless administrator could). */
async function backupWith(change: (c: Client) => Promise<unknown>, undo: (c: Client) => Promise<unknown>, extra: Record<string, string> = {}) {
  const run = async (f: (c: Client) => Promise<unknown>) => { await db.query("BEGIN"); await db.query("SET LOCAL session_replication_role = replica"); await f(db); await db.query("COMMIT"); };
  const d = join(dir, `b${++n}`); await run(change); try { const r = backup(d, extra); expect({ status: r.status, out: r.status ? r.out : "" }).toEqual({ status: 0, out: "" }); return { d, out: r.out }; } finally { await run(undo); }
}
const key = () => randomBytes(32).toString("hex");
const put = (data: Buffer) => { const k = key(); writeFileSync(join(store, k), data); return { k, size: data.length, sum: sha(data) }; };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "abig-backup-")); store = join(dir, "storage"); mkdirSync(store);
  db = (await setupDb(DB)).owner;
  await db.query("BEGIN"); await authorized(db, { amounts: [600, 400] }); await actAs(db, user.meron); const id = await mk(db, user.meron, { amounts: [300], noDocument: true });
  const a = put(Buffer.from("%PDF-1.4 invoice")), l = put(randomBytes(3000));
  await db.query("INSERT INTO attachments (request_id, kind, object_key, filename, mime_type, size_bytes, sha256, uploaded_by) VALUES ($1,'INVOICE',$2,'i.pdf','application/pdf',$3,$4,$5)", [id, a.k, a.size, a.sum, user.meron]);
  await db.query("INSERT INTO company_logos (company_id, object_key, mime_type, size_bytes, sha256, width, height, uploaded_by) VALUES ($1,$2,'image/png',$3,$4,100,100,$5)", [ASKU, l.k, l.size, l.sum, user.admin]);
  await db.query("COMMIT");
  // The attachment of the other request was never a file: give it one, so that the good backup has no file missing.
  await db.query("BEGIN"); await db.query("SET LOCAL session_replication_role = replica");
  for (const r of await rows(db, "SELECT id FROM attachments WHERE object_key <> $1", [a.k])) { const f = put(Buffer.from(`%PDF-1.4 ${r.id}`)); await db.query("UPDATE attachments SET object_key = $2, size_bytes = $3, sha256 = $4 WHERE id = $1", [r.id, f.k, f.size, f.sum]); }
  await db.query("COMMIT");
  good = join(dir, "good"); const r = backup(good); expect({ status: r.status, out: r.status ? r.out : "" }).toEqual({ status: 0, out: "" });
});
afterAll(async () => {
  await db?.end(); if (dir) rmSync(dir, { recursive: true, force: true });
  const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); try { expect(await rows(c, "SELECT datname FROM pg_database WHERE datname LIKE 'abig%drill%'")).toEqual([]); } finally { await c.end(); }      // every drill cleaned up after itself
});

describe("what the backup records", () => {
  it("the dump, the files read back from the archive, every table, the safeguards, the checks, and each gap by company", () => {
    const m = readFileSync(file(good, "abig-manifest-"), "utf8").trimEnd().split("\n"), of = (k: string) => m.filter((l) => l.startsWith(k + "|"));
    expect(m[0]).toBe("abig-backup-manifest|2"); expect(m.at(-1)).toBe(`end|${m.length - 1}`);
    expect(of("dump")).toEqual([`dump|${sha(readFileSync(file(good, "abig-db-")))}`]); expect(of("archive")).toEqual([`archive|${sha(readFileSync(file(good, "abig-files-")))}`]);
    expect(of("gap").sort()).toEqual([...GAPS].sort()); expect(of("badfile")).toEqual([]); expect(of("check").length).toBeGreaterThan(50); expect(of("safeguards")).toHaveLength(1); expect(of("sequence").length).toBeGreaterThan(0);
    expect(of("table").length).toBe(56);   // payment_credit_requests (20261213000000_notification_center_credit_requests); recurring_destination_history (the independent review of Phase 2, finding E); six letter tables (20261126000000_transfer_letters); three account tables (20261128000000_vendor_bank_accounts) expect(of("file").sort()).toEqual(readdirSync(store).map((f) => { const d = readFileSync(join(store, f)); return `file|${f}|${d.length}|${sha(d)}`; }).sort());
    for (const line of readFileSync(file(good, "SHA256SUMS-"), "utf8").trim().split("\n")) { const [s, f] = line.split(/\s+\*?/); expect(sha(readFileSync(join(good, f)))).toBe(s); }
    expect(readdirSync(good).map((f) => f.replace(/\d{8}T\d{6}Z/, "S")).sort()).toEqual(["SHA256SUMS-S", "abig-db-S.dump", "abig-files-S.tar.gz", "abig-manifest-S.txt"]);
  });
  it("is of one moment: what is written while the dump is being made is in neither the dump nor the manifest", async () => {
    let stop = false; const writer = (async () => { const c = new Client({ connectionString: urlFor(DB) }); await c.connect(); while (!stop) { await c.query("INSERT INTO audit_events (actor_id, action, entity_type) VALUES ($1,'TEST_NOISE','TEST')", [user.admin]); await new Promise((r) => setTimeout(r, 5)); } await c.end(); })();
    const d = join(dir, "busy"); const r = await new Promise<ReturnType<typeof backup>>((ok) => setTimeout(() => ok(null as never), 0)).then(async () => {
      const { spawn } = await import("node:child_process"); const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|TEMP|TMP|HOME|USERPROFILE)$/i.test(k))) as Record<string, string>;
      return new Promise<ReturnType<typeof backup>>((ok) => { const p = spawn(BASH, ["-c", `${WIN ? "PATH='/c/Program Files/PostgreSQL/18/bin':\"$PATH\"; " : ""}bash '${unix(join(root, "ops", "backup.sh"))}'`], { env: { ...keep, MIGRATION_DATABASE_URL: urlFor(DB), BACKUP_DIR: unix(d), STORAGE_DIR: unix(store) } as unknown as NodeJS.ProcessEnv }); let o = ""; p.stdout.on("data", (x) => { o += x; }); p.stderr.on("data", (x) => { o += x; }); p.on("exit", (s) => ok({ status: s, out: o })); });
    });
    stop = true; await writer; expect({ status: r.status, out: r.status ? r.out : "" }).toEqual({ status: 0, out: "" });
    const counted = Number(/^table\|audit_events\|(\d+)\|/m.exec(readFileSync(file(d, "abig-manifest-"), "utf8"))![1]), now = (await rows(db, "SELECT count(*)::int n FROM audit_events"))[0].n; expect(now).toBeGreaterThan(counted);
    const p = drill(d); expect({ status: p.status, out: p.status ? p.out : "" }).toEqual({ status: 0, out: "" });
  });
  it("fails, with a reason, when it cannot be complete", () => {
    const u = new URL(urlFor(DB)); u.port = "1"; const a = script("backup.sh", { MIGRATION_DATABASE_URL: u.toString(), BACKUP_DIR: unix(join(dir, "x1")), STORAGE_DIR: unix(store) }); expect(a.status).not.toBe(0); expect(a.out).toMatch(/BACKUP FAILED/);
    const b = backup(join(dir, "x2"), { STORAGE_DIR: unix(join(dir, "nowhere")) }); expect(b.status).not.toBe(0); expect(b.out).toMatch(/STORAGE_DIR is not a folder/);
    const c = backup(join(dir, "x3"), { BACKUP_MANIFEST_KEY_FILE: unix(join(dir, "nokey")) }); expect(c.status).not.toBe(0); expect(c.out).toMatch(/BACKUP_MANIFEST_KEY_FILE/);
    for (const x of ["x1", "x2", "x3"]) if (existsSync(join(dir, x))) expect(readdirSync(join(dir, x)).filter((f) => f.startsWith("SHA256SUMS"))).toEqual([]);          // nothing that looks finished
  });
});

describe("the drill passes", () => {
  it("a whole backup whose gaps are exactly those approved, in any order, with comments", () => {
    const r = drill(copy(), list([...GAPS].reverse().map((g) => g + "   # known since 2026"))); expect({ status: r.status, out: r.status ? r.out : "" }).toEqual({ status: 0, out: "" });
    expect(r.out).toContain("DRILL PASSED"); expect(r.out).toContain("6 known gap(s), exactly as approved"); expect(r.out).toContain("it is not signed"); expect(r.out).toMatch(/Restored: 56 tables with \d+ rows, 3 uploaded file\(s\)/);
  });
  it("a signed one, with its key", async () => {
    const k = join(dir, "key"); writeFileSync(k, randomBytes(24).toString("hex")); const d = join(dir, "signed"); expect(backup(d, { BACKUP_MANIFEST_KEY_FILE: unix(k) }).status).toBe(0);
    expect(drill(d, { ...list(GAPS), BACKUP_MANIFEST_KEY_FILE: unix(k) })).toMatchObject({ status: 0, out: expect.stringContaining("its signature is right") });
    const no = drill(d); expect(no.status).toBe(3); expect(no.out).toContain("the manifest is signed; set BACKUP_MANIFEST_KEY_FILE");
    const k2 = join(dir, "key2"); writeFileSync(k2, "another"); expect(drill(d, { ...list(GAPS), BACKUP_MANIFEST_KEY_FILE: unix(k2) })).toMatchObject({ status: 3, out: expect.stringContaining("signature is wrong") });
    edit(file(d, "abig-manifest-"), (s) => s.replace(/check\|([^|]+)\|0/, "check|$1|1")); cover(d); expect(drill(d, { ...list(GAPS), BACKUP_MANIFEST_KEY_FILE: unix(k) })).toMatchObject({ status: 3, out: expect.stringContaining("signature is wrong") });      // covered by new checksums, not by the signature
    const u = copy(); expect(drill(u, { ...list(GAPS), BACKUP_MANIFEST_KEY_FILE: unix(k) })).toMatchObject({ status: 3, out: expect.stringContaining("the manifest is not signed") });
  });
  it("a file known to be missing, if it is on the approved list by its record; not otherwise", async () => {
    const a = (await rows(db, "SELECT id, object_key k FROM attachments ORDER BY id LIMIT 1"))[0], away = join(dir, "away"); copyFileSync(join(store, a.k), away); unlinkSync(join(store, a.k));
    const d = join(dir, "gone"); let r; try { r = backup(d); } finally { copyFileSync(away, join(store, a.k)); }
    expect(r.status).toBe(0); expect(r.out).toContain("WARNING: 1 uploaded file(s) that records name are missing or different.");
    const no = drill(d); expect(no.status).toBe(7); expect(no.out).toContain(`> badfile|attachment|${a.id}`);
    expect(drill(d, list([...GAPS, `badfile|attachment|${a.id}`])).status).toBe(0); expect(drill(copy(), list([...GAPS, `badfile|attachment|${a.id}`])).status).toBe(7);
  });
});

describe("known gaps are accepted only if they are exactly those approved", () => {
  it.each([["no list", () => ({}), /there are gaps and no approved list/], ["a list without its checksum", () => ({ SETUP_GAPS_APPROVED: list(GAPS).SETUP_GAPS_APPROVED }), /SETUP_GAPS_APPROVED_SHA256 is not set/],
    ["a changed list", () => { const l = list(GAPS.slice(1)); return { ...list(GAPS), SETUP_GAPS_APPROVED: l.SETUP_GAPS_APPROVED }; }, /not the one that was approved/], ["an empty list", () => { const f = join(dir, "empty.txt"); writeFileSync(f, ""); return { SETUP_GAPS_APPROVED: unix(f), SETUP_GAPS_APPROVED_SHA256: sha("") }; }, /missing or empty/],
    ["a list that is not there", () => ({ ...list(GAPS), SETUP_GAPS_APPROVED: unix(join(dir, "none.txt")) }), /missing or empty/], ["a malformed list", () => list([...GAPS, "everything is fine"]), /lines that are not understood/], ["a gap named twice", () => list([...GAPS, GAPS[0]]), /names a gap twice/],
    ["one gap fewer", () => list(GAPS.slice(1)), new RegExp(`> gap\\|ACCOUNT\\|${BERBERO}`)], ["one gap more", () => list([...GAPS, `gap|INPUTTER|${DAILY}`]), new RegExp(`< gap\\|INPUTTER\\|${DAILY}`)],
    ["the same number of gaps, of another company", () => list([...GAPS.slice(1), `gap|ACCOUNT|${BEES}`]), new RegExp(`> gap\\|ACCOUNT\\|${BERBERO}`)]] as [string, () => Record<string, string>, RegExp][])("%s: fails", (_n, env, why) => {
    const r = drill(copy(), env()); expect({ status: r.status, shown: r.status === 7 ? "" : r.out }).toEqual({ status: 7, shown: "" }); expect(r.out).toMatch(why); expect(r.out).toContain("DRILL FAILED (7)");
  });
  it("a new gap in the business, faithfully backed up, does not approve itself; a repaired one asks for the list to be approved again", async () => {
    const m = (await rows(db, "SELECT id FROM company_memberships WHERE company_id = $1 AND user_id = $2 AND revoked_at IS NULL", [BERBERO, user.fikru]))[0].id;
    const a = await backupWith((c) => c.query("UPDATE company_memberships SET revoked_at = now() WHERE id = $1", [m]), (c) => c.query("UPDATE company_memberships SET revoked_at = NULL WHERE id = $1", [m]));
    expect(readFileSync(file(a.d, "abig-manifest-"), "utf8")).toContain(`gap|VERIFIER|${BERBERO}`); const r = drill(a.d); expect(r.status).toBe(7); expect(r.out).toContain(`> gap|VERIFIER|${BERBERO}`);
    const b = await backupWith((c) => c.query("UPDATE companies SET is_active = false WHERE id = $1", [DAILY]), (c) => c.query("UPDATE companies SET is_active = true WHERE id = $1", [DAILY])); const s = drill(b.d); expect(s.status).toBe(7); expect(s.out).toContain(`< gap|VERIFIER|${DAILY}`); expect(s.out).toContain("take a repaired one off the list");
    expect(drill(b.d, list(GAPS.filter((g) => !g.endsWith(DAILY)))).status).toBe(0);
  });
});

describe("a backup that cannot be verified fails", () => {
  it.each([["no manifest", (d: string) => unlinkSync(file(d, "abig-manifest-")), /manifest .* is missing or empty/], ["an empty manifest", (d: string) => writeFileSync(file(d, "abig-manifest-"), ""), /missing or empty/], ["no checksums", (d: string) => unlinkSync(file(d, "SHA256SUMS-")), /checksums .* are missing/],
    ["checksums that leave the manifest out", (d: string) => edit(file(d, "SHA256SUMS-"), (s) => s.split("\n").filter((l) => !l.includes("manifest")).join("\n")), /does not cover the manifest/],
    ["a changed manifest", (d: string) => edit(file(d, "abig-manifest-"), (s) => s.replace("gap|VERIFIER", "gap|INPUTTER")), /is not the file that was written/], ["a changed dump", (d: string) => edit(file(d, "abig-db-"), (s) => s + "x"), /is not the file that was written/], ["a changed files archive", (d: string) => edit(file(d, "abig-files-"), (s) => s + "x"), /is not the file that was written/],
    ["no files archive", (d: string) => { unlinkSync(file(d, "abig-files-")); }, /is listed in .* and missing/], ["a dump the manifest does not describe, with new checksums", (d: string) => { copyFileSync(file(good, "abig-files-"), file(d, "abig-db-")); cover(d); }, /the dump is not the one the manifest describes/],
    ["a cut manifest, with new checksums", (d: string) => { const m = file(d, "abig-manifest-"); writeFileSync(m, readFileSync(m, "utf8").split("\n").slice(0, 40).join("\n") + "\n"); const s = file(d, "SHA256SUMS-"); writeFileSync(s, readdirSync(d).filter((f) => f.startsWith("abig-")).map((f) => `${sha(readFileSync(join(d, f)))}  ${f}`).join("\n") + "\n"); }, /the manifest is incomplete/],
    ["a manifest with a line it does not know", (d: string) => { edit(file(d, "abig-manifest-"), (s) => s.replace("\nend|", "\nplease accept everything\nend|")); cover(d); }, /lines that are not understood/], ["a manifest of another form", (d: string) => { edit(file(d, "abig-manifest-"), (s) => s.replace("manifest|2", "manifest|1")); cover(d); }, /not of a known form/],
    ["a manifest without its checks", (d: string) => { edit(file(d, "abig-manifest-"), (s) => s.split("\n").filter((l) => !l.startsWith("check|")).join("\n")); cover(d); }, /has no check line/], ["a manifest of another backup", (d: string) => { edit(file(d, "abig-manifest-"), (s) => s.replace(/stamp\|\d{8}/, "stamp|20200101")); cover(d); }, /belongs to another backup/],
    ["no dump", (d: string) => unlinkSync(file(d, "abig-db-")), /no unencrypted dump/], ["a newer one that is still encrypted", (d: string) => writeFileSync(join(d, "abig-db-29990101T000000Z.dump.gpg"), "x"), /still encrypted/]] as [string, (d: string) => void, RegExp][])("%s", (_n, spoil, why) => {
    const d = copy(); spoil(d); const r = drill(d); expect({ status: r.status, shown: r.status === 3 ? "" : r.out }).toEqual({ status: 3, shown: "" }); expect(r.out).toMatch(why);
  });
  it("called wrongly, or with no server", () => {
    expect(script("restore-drill.sh", { BACKUP_DIR: unix(good) }).status).toBe(2); const u = new URL(ADMIN_URL); u.port = "1"; expect(script("restore-drill.sh", { ADMIN_DATABASE_URL: u.toString(), BACKUP_DIR: unix(good), ...list(GAPS) })).toMatchObject({ status: 2, out: expect.stringContaining("cannot reach the database server") });
    expect(drill(join(dir, "not-there")).status).toBe(2);
  });
});

describe("what comes back must be what was backed up", () => {
  it.each([["a row more", (s: string) => s.replace(/table\|users\|(\d+)\|/, (_m, x) => `table|users|${Number(x) + 1}|`), /DIFFERENT: table[\s\S]*users/], ["other content, the same number of rows", (s: string) => s.replace(/(table\|company_memberships\|\d+\|)-?\d+/, "$1123"), /DIFFERENT: table[\s\S]*company_memberships/],
    ["a gap less", (s: string) => s.replace(`gap|VERIFIER|${DAILY}\n`, ""), /DIFFERENT: gap/], ["a check lower", (s: string) => s.replace(/(three different people for the three steps\|)2/, "$1".concat("1")), /DIFFERENT: check/], ["another file", (s: string) => s.replace(/(file\|[0-9a-f]{64}\|)\d+/, "$1".concat("9")), /DIFFERENT: uploaded files/],
    ["other safeguards", (s: string) => s.replace(/safeguards\|./, (m) => (m.endsWith("0") ? "safeguards|1" : "safeguards|0")), /DIFFERENT: safeguards/], ["a sequence further on", (s: string) => s.replace(/(sequence\|public\.payment_request_seq\|)\d+/, "$1".concat("999999")), /DIFFERENT: sequence public.payment_request_seq/]] as [string, (s: string) => string, RegExp][])("a manifest that says otherwise, with new checksums: %s", (_n, change, what) => {
    const d = copy(); edit(file(d, "abig-manifest-"), change); cover(d); const r = drill(d); expect({ status: r.status, shown: r.status === 5 ? "" : r.out }).toEqual({ status: 5, shown: "" }); expect(r.out).toMatch(what);
  });
  it("a dump of other data under this manifest, where every count is the same", async () => {
    // The same people and roles, but two memberships have changed company: no count differs.
    const ids = (await rows(db, "SELECT id, company_id c FROM company_memberships WHERE revoked_at IS NULL AND user_id IN ($1,$2) ORDER BY id", [user.meron, user.samuel]));
    const b = await backupWith(async (c) => { await c.query("UPDATE company_memberships SET company_id = $2 WHERE id = $1", [ids[0].id, ids[1].c]); await c.query("UPDATE company_memberships SET company_id = $2 WHERE id = $1", [ids[1].id, ids[0].c]); }, async (c) => { for (const i of ids) await c.query("UPDATE company_memberships SET company_id = $2 WHERE id = $1", [i.id, i.c]); });
    const d = copy(); copyFileSync(file(b.d, "abig-db-"), file(d, "abig-db-")); edit(file(d, "abig-manifest-"), (s) => s.replace(/dump\|[0-9a-f]{64}/, `dump|${sha(readFileSync(file(d, "abig-db-")))}`)); cover(d);
    const r = drill(d); expect(r.status).toBe(5); expect(r.out).toMatch(/DIFFERENT: table[\s\S]*company_memberships/);
  });
  it("a safeguard switched off or missing in what was backed up is seen as a fault, not as a match", async () => {
    const b = await backupWith((c) => c.query("ALTER TABLE users DISABLE TRIGGER users_companies_deactivated"), (c) => c.query("ALTER TABLE users ENABLE TRIGGER users_companies_deactivated"));
    expect(b.out).toContain("WARNING: 1 integrity check(s) are above zero"); const r = drill(b.d); expect(r.status).toBe(6); expect(r.out).toMatch(/FAIL company setup safeguard missing or switched off \(1\)/);
  });
  it("a damaged dump does not restore, and an archive cut short is not accepted", () => {
    const d = copy(), f = file(d, "abig-db-"), data = readFileSync(f); writeFileSync(f, data.subarray(0, Math.floor(data.length / 2))); edit(file(d, "abig-manifest-"), (s) => s.replace(/dump\|[0-9a-f]{64}/, `dump|${sha(readFileSync(f))}`)); cover(d); const r = drill(d); expect(r.status).toBe(4); expect(r.out).toContain("pg_restore");
    const e = copy(), g = file(e, "abig-files-"), bytes = readFileSync(g); writeFileSync(g, bytes.subarray(0, 200)); edit(file(e, "abig-manifest-"), (s) => s.replace(/archive\|[0-9a-f]{64}/, `archive|${sha(readFileSync(g))}`)); cover(e); expect([4, 5]).toContain(drill(e).status);
  });
});

describe("what was backed up must be sound", () => {
  it.each([["money reserved that no request holds", "UPDATE company_bank_accounts SET reserved_balance = reserved_balance + 5 WHERE id = $1", "UPDATE company_bank_accounts SET reserved_balance = reserved_balance - 5 WHERE id = $1", AWASH, /FAIL account whose reserved balance differs/],
    ["a company active without its record", "ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_activation_chk; UPDATE companies SET activated_at = NULL WHERE id = '" + ASKU + "'", "UPDATE companies SET activated_at = created_at WHERE id = '" + ASKU + "'; ALTER TABLE companies ADD CONSTRAINT companies_activation_chk CHECK (NOT is_active OR activated_at IS NOT NULL)", null, /FAIL active company without an activation record \(1\)/],
    ["the application given a right it must not have", "GRANT UPDATE (is_active) ON users TO abig_app", "REVOKE UPDATE (is_active) ON users FROM abig_app", null, /FAIL application role can write whether a person is active/]] as [string, string, string, string | null, RegExp][])("%s: fails although it was backed up faithfully and every gap is approved", async (_n, change, undo, arg, why) => {
    const b = await backupWith((c) => c.query(change, arg ? [arg] : undefined), (c) => c.query(undo, arg ? [arg] : undefined)); const r = drill(b.d); expect({ status: r.status, shown: r.status === 6 ? "" : r.out }).toEqual({ status: 6, shown: "" }); expect(r.out).toMatch(why);
  });
  it("no gap at all needs no list", async () => {
    const other = (await setupDb(OTHER)).owner; await other.query("BEGIN"); await other.query("SET LOCAL session_replication_role = replica"); await other.query("UPDATE companies SET is_active = false WHERE id = ANY($1)", [[BERBERO, BEES, DAILY]]); await other.query("COMMIT"); await other.end();
    const d = join(dir, "clean"), b = script("backup.sh", { MIGRATION_DATABASE_URL: urlFor(OTHER), BACKUP_DIR: unix(d) }); expect(b.status).toBe(0); const r = drill(d, {}); expect({ status: r.status, out: r.status ? r.out : "" }).toEqual({ status: 0, out: "" }); expect(r.out).not.toContain("known gap");
    expect(drill(d).status).toBe(7);                                                                                          // a list of gaps that are not there
  });
});
