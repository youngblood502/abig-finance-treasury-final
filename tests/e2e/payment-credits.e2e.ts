import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { hashPassword } from "../../ops/hash.mjs";
import { actAs, authorized, AWASH, enterFigure, fn, rows, user } from "../helpers";
import { signIn, startApp, type App } from "./app";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 300_000 });
let app: App;
beforeAll(async () => { app = await startApp("abig_test_e2e_payment_credits"); });
afterAll(async () => { await app?.stop(); });

it("posts an unsent debit reversal and a separate return from the payment detail page", async () => {
  const db = app.owner;
  const password = randomBytes(24).toString("base64url");
  const [manager] = await rows(db, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.dawit, await hashPassword(password)]);
  const [accountant] = await rows(db, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.meron, await hashPassword(password)]);
  await db.query("BEGIN");
  await actAs(db, user.meron);
  await enterFigure(db, AWASH, 1000000);
  const paid = await authorized(db, { account: AWASH, amounts: [100] });
  await actAs(db, user.meron);
  const [dates] = await rows(db, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday");
  const week = await fn(db, "start_reconciliation", AWASH, dates.monday, 999900, 0);
  await fn(db, "match_payment", week, paid.id, dates.today, "Payment on statement");
  await db.query("SELECT submit_reconciliation(id,revision) FROM treasury_weeks WHERE id=$1", [week]);
  await actAs(db, user.dawit);
  await db.query("SELECT lock_week(id,revision) FROM treasury_weeks WHERE id=$1", [week]);
  const unsent = await authorized(db, { account: AWASH, amounts: [50] });
  await db.query("COMMIT");

  const page = await app.browser.person(app.base);
  await signIn(page, manager.email, password);
  await page.go(`/requests/${unsent.id}`);
  await page.click("Reverse debit");
  await page.fill("amount", "49.99");
  await page.fill("reason", "Bank confirmed transfer never left");
  await page.click("Reverse debit", { sel: "button[type=submit]" });
  await page.sees("Confirm the amount");
  expect((await rows(db, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [unsent.id]))[0].s).toBe("AUTHENTICATED");
  await page.click("Reverse debit");
  await page.fill("amount", "50");
  await page.fill("reason", "Bank confirmed transfer never left");
  await page.click("Reverse debit", { sel: "button[type=submit]" });
  await page.sees("Payment credits");
  const reversed = await page.text();
  expect(reversed).toContain("Bank confirmed transfer never left");
  expect(reversed).toContain("Debit reversed, account credited");
  expect(reversed).toContain("ETB 50.00 credited back to the debit account");

  await page.go(`/requests/${paid.id}`);
  await page.click("Record returned funds");
  await page.fill("amount", "25.50");
  await page.setDate("date", dates.today);
  await page.fill("reference", "RETURN-025");
  await page.fill("reason", "Supplier returned excess payment");
  await page.click("Record returned funds", { sel: "button[type=submit]" });
  await page.sees("RETURN-025");
  const returned = await page.text();
  expect(returned).toContain("ETB 25.50");
  expect(returned).toMatch(/Returned so far\s*ETB 25\.50/);
  expect(returned).toMatch(/Net payment\s*ETB 74\.50/);
  expect(returned).toContain("Returned funds recorded");
  // A second, partial return with its own reference adds up.
  await page.click("Record returned funds");
  await page.fill("amount", "4.50");
  await page.setDate("date", dates.today);
  await page.fill("reference", "RETURN-026");
  await page.fill("reason", "Rest of the excess");
  await page.click("Record returned funds", { sel: "button[type=submit]" });
  await page.sees("RETURN-026");
  const both = await page.text();
  expect(both).toMatch(/Returned so far\s*ETB 30\.00/);
  expect(both).toMatch(/Net payment\s*ETB 70\.00/);
  expect((await rows(db, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [paid.id]))[0].s).toBe("PAID");
  expect(Number((await rows(db, "SELECT current_balance FROM company_bank_accounts WHERE id=$1", [AWASH]))[0].current_balance)).toBe(999930);

  // An Accountant is offered neither action, on either payment.
  const other = await app.browser.person(app.base);
  await signIn(other, accountant.email, password);
  for (const id of [paid.id, unsent.id]) {
    await other.go(`/requests/${id}`);
    const seen = await other.text();
    expect(seen).not.toContain("Record returned funds");
    expect(seen).not.toContain("Reverse debit");
  }
});
