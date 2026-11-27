import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { rows, setupDb, user } from "./helpers";

// R5 (decided 26 November 2026; migration 20261126000100_last_system_admin): the last active system administrator can be neither deactivated nor stripped of
// administrator rights, by any path, also when two administrators act against each other at the same moment.
const DB = "abig_test_last_admin";
vi.setConfig({ testTimeout: 60_000 });
let owner: Client; let appUrl = "";
const admins = async () => (await rows(owner, "SELECT id FROM users WHERE is_system_admin AND is_active ORDER BY id")).map((r) => r.id as string);
/** One connection as the application, acting as `who`, inside a transaction that is left open for the caller. */
async function session(who: string) {
  const c = new Client({ connectionString: appUrl }); await c.connect();
  await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [who]);
  return c;
}
const grant = (id: string, on: boolean) => owner.query("UPDATE users SET is_system_admin = $2 WHERE id = $1", [id, on]);

beforeAll(async () => { ({ owner, appUrl } = await setupDb(DB)); });
afterAll(async () => { await owner?.end(); });

describe("the last active system administrator", () => {
  it("the seed's only administrator: rights cannot be removed, the person cannot be deactivated or deleted", async () => {
    expect(await admins()).toEqual([user.admin]);
    await expect(grant(user.admin, false)).rejects.toThrow(/last active system administrator/);
    await expect(owner.query("UPDATE users SET is_active = false WHERE id = $1", [user.admin])).rejects.toThrow(/last active system administrator/);
    await expect(owner.query("DELETE FROM users WHERE id = $1", [user.admin])).rejects.toThrow(/last active system administrator/);
    expect(await admins()).toEqual([user.admin]);
  });
  it("with a second administrator, either may be removed; then the remaining one is protected, through the application's own paths too", async () => {
    await grant(user.lidya, true);
    const c = await session(user.lidya);
    try { await c.query("UPDATE users SET is_system_admin = false WHERE id = $1", [user.admin]); await c.query("COMMIT"); } finally { await c.end(); }   // as the administration screen does
    expect(await admins()).toEqual([user.lidya]);
    await grant(user.admin, true);
    const d = await session(user.admin);
    try { await d.query("SELECT admin_deactivate_user($1, 'left the company')", [user.lidya]); await d.query("COMMIT"); } finally { await d.end(); }
    expect(await admins()).toEqual([user.admin]);
    // Now the only one again: nobody, not even the owner role, takes it away; a deactivated former administrator is no help.
    await expect(grant(user.admin, false)).rejects.toThrow(/last active system administrator/);
    expect((await rows(owner, "SELECT is_system_admin, is_active FROM users WHERE id = $1", [user.lidya]))[0]).toEqual({ is_system_admin: true, is_active: false });
  });
  it("granting rights, reactivating, and changing other people are unaffected", async () => {
    await owner.query("UPDATE users SET is_active = true WHERE id = $1", [user.lidya]);
    expect(await admins()).toEqual([user.admin, user.lidya].sort());
    await owner.query("UPDATE users SET full_name = 'Meron A.' WHERE id = $1", [user.meron]);
    await owner.query("UPDATE users SET is_active = false WHERE id = $1", [user.meron]);   // not an administrator
    expect(await admins()).toEqual([user.admin, user.lidya].sort());
  });
  it("two administrators remove each other at the same moment: one change goes through, the other is refused, one administrator remains", async () => {
    for (let round = 0; round < 6; round++) {
      expect(await admins()).toEqual([user.admin, user.lidya].sort());
      const a = await session(user.admin), b = await session(user.lidya);
      try {
        // A removes B's rights (the screen's statement); B deactivates A (the function). A holds the lock until it commits.
        await a.query("UPDATE users SET is_system_admin = false WHERE id = $1", [user.lidya]);
        const second = round % 2
          ? b.query("SELECT admin_deactivate_user($1, 'conflict test')", [user.admin]).then(() => "ok", (e: Error) => e.message)
          : b.query("UPDATE users SET is_system_admin = false WHERE id = $1", [user.admin]).then(() => "ok", (e: Error) => e.message);
        await new Promise((r) => setTimeout(r, 300));   // B is now waiting for A
        await a.query("COMMIT");
        expect(await second).toMatch(/last active system administrator/);
        await b.query("ROLLBACK");
      } finally { await a.end(); await b.end(); }
      expect(await admins()).toEqual([user.admin]);
      await grant(user.lidya, true);   // set up the next round
    }
  });
  it("the first change rolled back: the second one then goes through", async () => {
    const a = await session(user.admin), b = await session(user.lidya);
    try {
      await a.query("UPDATE users SET is_system_admin = false WHERE id = $1", [user.lidya]);
      const second = b.query("UPDATE users SET is_system_admin = false WHERE id = $1", [user.admin]).then(() => "ok", (e: Error) => e.message);
      await new Promise((r) => setTimeout(r, 300));
      await a.query("ROLLBACK");
      expect(await second).toBe("ok"); await b.query("COMMIT");
    } finally { await a.end(); await b.end(); }
    expect(await admins()).toEqual([user.lidya]);
  });
});
