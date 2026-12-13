import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../../ops/hash.mjs";
import { actAs, authorized, AWASH, enterFigure, fn, mk, rows, S_HAWASSA, user } from "../helpers";
import { signIn, startApp, type App } from "./app";
import type { Page } from "./browser";

// Inline form validation and password visibility (components/ui/form.tsx, components/ui/password-input.tsx) on the real pages, in Chrome or Edge:
// the browser's checks under each field, a server refusal inside its form (under its field when it names one), what was typed kept except
// passwords, the first problem focused, and the show/hide button on every password box, by mouse and keyboard.

vi.setConfig({ testTimeout: 180_000, hookTimeout: 300_000 });
let app: App;
const password = randomBytes(24).toString("base64url");
let manager: { email: string };
beforeAll(async () => {
  app = await startApp("abig_test_e2e_form_validation");
  [manager] = await rows(app.owner, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.dawit, await hashPassword(password)]);
});
afterAll(async () => { await app?.stop(); });

interface FieldState { type: string; value: string; invalid: string | null; error: string | null; focused: boolean; describedBy: string }
/** A field as the person and a screen reader meet it: its value, whether it is marked invalid, the message it points to, whether it has focus. */
const field = (p: Page, name: string) => p.js<FieldState>(`(() => {
  const e = [...document.querySelectorAll('form [name="${name}"]')].find((x) => x.getClientRects().length > 0);
  const ids = (e.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
  const err = ids.map((i) => document.getElementById(i)).find((x) => x && x.dataset.slot === "field-error");
  return { type: e.type, value: e.value, invalid: e.getAttribute("aria-invalid"), error: err ? err.textContent : null, focused: document.activeElement === e,
           describedBy: e.getAttribute("aria-describedby") || "" };
})()`);
/** The message drawn under a field sits inside that field's own box, below its control. */
const errorBelow = (p: Page, name: string) => p.js<boolean>(`(() => {
  const e = [...document.querySelectorAll('form [name="${name}"]')].find((x) => x.getClientRects().length > 0);
  const box = e.closest(".f"), err = box?.querySelector('[data-slot="field-error"]');
  return !!err && err.getBoundingClientRect().top >= e.getBoundingClientRect().bottom - 1 && getComputedStyle(e).borderTopColor === getComputedStyle(err).color;
})()`);
const toggleFor = async (p: Page, name: string) => `[data-slot="password-toggle"][aria-controls="${await p.js<string>(`document.querySelector('form [name="${name}"]').id`)}"]`;
const formError = (p: Page) => p.js<string | null>(`document.querySelector('form [data-slot="form-error"]')?.innerText ?? null`);

describe("inline form validation", () => {
  it("sign-in: each problem under its field, the first focused, updated as it is corrected; nothing is sent", async () => {
    const p = await app.browser.person(app.base);
    await p.go("/login");
    await p.click("Sign in");
    await p.until("the email's message", async () => (await field(p, "email")).error === "This field is required.");
    expect(await field(p, "email")).toMatchObject({ invalid: "true", focused: true });
    expect(await field(p, "password")).toMatchObject({ invalid: "true", error: "This field is required." });
    expect(await errorBelow(p, "email")).toBe(true);           // under the field, in the same red as its border
    expect(await errorBelow(p, "password")).toBe(true);
    expect(await p.url()).toBe("/login");
    expect(await rows(app.owner, "SELECT 1 FROM auth_events WHERE event = 'LOGIN_FAILED'")).toEqual([]);   // nothing reached the server

    await p.fill("email", "not-an-email");
    expect((await field(p, "email")).error).toBe("Enter a valid email address, like name@example.com.");
    await p.fill("email", manager.email);
    expect(await field(p, "email")).toMatchObject({ error: null, invalid: null, describedBy: "" });
    expect((await field(p, "password")).error).toBe("This field is required.");   // the other field is not touched
  });

  it("sign-in refused by the server: the message inside the form, once, focused; the email kept and the password cleared", async () => {
    const p = await app.browser.person(app.base);
    await p.go("/login");
    await p.fill("email", manager.email);
    await p.fill("password", "not-the-password-123");
    await p.click("Sign in");
    await p.until("the refusal in the form", () => formError(p));
    const msg = (await formError(p))!.trim();
    expect(msg.length).toBeGreaterThan(5);
    expect((await p.text()).split(msg).length - 1).toBe(1);   // not repeated in the page's banner
    expect(await p.js<boolean>(`document.activeElement?.dataset.slot === "form-error"`)).toBe(true);
    expect(await field(p, "email")).toMatchObject({ value: manager.email });
    expect((await field(p, "password")).value).toBe("");
    expect(await p.url()).toBe("/login");
    // Correcting it signs in.
    await p.fill("password", password);
    await p.click("Sign in");
    await p.until("signing in", async () => !(await p.url()).startsWith("/login"), 120_000);
  });

  it("changing a password: a too-short password stopped in the browser; the server's refusal under the field it is about, all passwords cleared", async () => {
    const p = await app.browser.person(app.base);
    await signIn(p, manager.email, password);
    const [{ password_hash: before }] = await rows(app.owner, "SELECT password_hash FROM users WHERE id=$1", [user.dawit]);
    await p.go("/account/password");
    await p.fill("current", password);
    await p.fill("next", "short");
    await p.fill("again", "short");
    await p.click("Change password");
    await p.until("the length message", async () => (await field(p, "next")).error === "Use at least 12 characters.");
    expect(await field(p, "next")).toMatchObject({ focused: true, value: "short" });
    expect((await field(p, "current")).error).toBeNull();
    expect(await p.url()).toBe("/account/password");

    await p.fill("next", "a-long-new-password-1");
    expect((await field(p, "next")).error).toBeNull();          // goes as soon as it is corrected
    await p.fill("again", "a-different-password-2");
    await p.click("Change password");
    await p.until("the server's message under 'again'", async () => (await field(p, "again")).error === "The two new passwords are different.");
    expect(await field(p, "again")).toMatchObject({ invalid: "true", focused: true, value: "" });
    expect(await field(p, "current")).toMatchObject({ value: "" });
    expect(await field(p, "next")).toMatchObject({ value: "" });
    expect(await formError(p)).toBeNull();
    expect(await errorBelow(p, "again")).toBe(true);
    await p.fill("again", "x");
    expect(await field(p, "again")).toMatchObject({ error: null, invalid: null });   // a server message goes once the field is changed

    // The wrong current password: under "current".
    await p.fill("current", "not-the-password-123");
    await p.fill("next", "a-long-new-password-1");
    await p.fill("again", "a-long-new-password-1");
    await p.click("Change password");
    await p.until("the server's message under 'current'", async () => (await field(p, "current")).error === "The current password is not right.");
    expect((await rows(app.owner, "SELECT password_hash FROM users WHERE id=$1", [user.dawit]))[0].password_hash).toBe(before);   // unchanged
  });

  it("a business rule on a money form: the refusal under the field it is about, everything else typed kept", async () => {
    const db = app.owner;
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
    await db.query("SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',10,$2::date,'RET-1','First part back',false)", [paid.id, dates.today]);
    await db.query("COMMIT");

    const p = await app.browser.person(app.base);
    await signIn(p, manager.email, password);
    await p.go(`/requests/${paid.id}`);
    await p.click("Record returned funds");
    // The browser's checks first: nothing filled in.
    await p.click("Record returned funds", { sel: "button[type=submit]" });
    await p.until("the amount's message", async () => (await field(p, "amount")).error === "This field is required.");
    expect(await field(p, "amount")).toMatchObject({ focused: true });
    expect((await field(p, "date")).error).toBe("Enter a date.");
    expect((await field(p, "reference")).error).toBe("This field is required.");
    // The same reference again (in other letters): refused by the database, shown under the reference; the rest kept.
    await p.fill("amount", "5");
    await p.setDate("date", dates.today);
    await p.fill("reference", "ret-1");
    await p.fill("reason", "Second part of the excess");
    await p.click("Record returned funds", { sel: "button[type=submit]" });
    await p.until("the server's message under the reference", async () => (await field(p, "reference")).error === "This return reference has already been recorded.");
    expect(await field(p, "reference")).toMatchObject({ focused: true, value: "ret-1", invalid: "true" });
    expect(await field(p, "amount")).toMatchObject({ value: "5", error: null });
    expect(await field(p, "date")).toMatchObject({ value: dates.today });
    expect(await field(p, "reason")).toMatchObject({ value: "Second part of the excess" });
    expect(Number((await rows(db, "SELECT current_balance FROM company_bank_accounts WHERE id=$1", [AWASH]))[0].current_balance)).toBe(999910);
    // Corrected and sent again: recorded, and the form is cleared as before.
    await p.fill("reference", "RET-2");
    await p.click("Record returned funds", { sel: "button[type=submit]" });
    await p.sees("RET-2");
    expect(Number((await rows(db, "SELECT current_balance FROM company_bank_accounts WHERE id=$1", [AWASH]))[0].current_balance)).toBe(999915);
  });
});

/** A field found by the start of its label: for custom controls (the amount box) whose named input is hidden. */
const labelled = (p: Page, label: string) => p.js<{ value: string; invalid: string | null; error: string | null; focused: boolean; below: boolean } | null>(`(() => {
  const l = [...document.querySelectorAll("form label.f")].find((x) => x.innerText.trim().startsWith(${JSON.stringify(label)}) && x.getClientRects().length > 0);
  const e = l?.querySelector("input:not([type=hidden]), select, textarea"); if (!e) return null;
  const ids = (e.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
  const err = ids.map((i) => document.getElementById(i)).find((x) => x && x.dataset.slot === "field-error");
  return { value: e.value, invalid: e.getAttribute("aria-invalid"), error: err ? err.textContent : null, focused: document.activeElement === e,
           below: !!err && l.contains(err) && err.getBoundingClientRect().top >= e.getBoundingClientRect().bottom - 1 };
})()`);

describe("custom and dynamic fields: a new payment request", () => {
  it("fields shown on the fly, the amount box and added installments are checked like any other; a refusal keeps every value", async () => {
    const db = app.owner;
    const [accountant] = await rows(db, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.meron, await hashPassword(password)]);
    const requests = async () => Number((await rows(db, "SELECT count(*) n FROM payment_requests"))[0].n);
    const before = await requests();
    const p = await app.browser.person(app.base);
    await signIn(p, accountant.email, password);
    await p.go("/requests/new");
    // Fields that appear only for a one-time payee.
    await p.click("One-time payee (not registered)", { sel: "label" });
    await p.fill("ot_name", "Tana Office Supplies");
    await p.click("Save as draft");
    await p.until("the payee kind's message", async () => (await labelled(p, "The payee is"))?.error === "Choose an option.");
    expect(await labelled(p, "The payee is")).toMatchObject({ focused: true, invalid: "true", below: true });
    expect(await labelled(p, "Pay from")).toMatchObject({ error: "Choose an option.", below: true });
    // The custom amount box: its value is posted by a hidden input; the message is on the box the person types in.
    expect(await labelled(p, "Amount before VAT")).toMatchObject({ error: "This field is required.", invalid: "true", below: true });
    expect(await requests()).toBe(before);

    // A row added after the first check is checked too, and its message goes with it when the row is removed.
    await p.click("Add installment");
    await p.click("Save as draft");
    await p.until("the new row's message", async () => (await labelled(p, "Due date 2"))?.error === "Enter a date.");
    const shown = () => p.js<number>(`document.querySelectorAll('[data-slot="field-error"]').length`);
    const withRow = await shown();
    await p.click("", { sel: '[aria-label="Remove installment 2"]' });
    await p.until("the row to go", async () => (await labelled(p, "Due date 2")) === null);
    expect(await shown()).toBeLessThan(withRow);
    expect(await p.js<number>(`[...document.querySelectorAll('[data-slot="field-error"]')].filter((e) => !e.closest("form")).length`)).toBe(0);
    expect(await labelled(p, "Amount before VAT")).toMatchObject({ error: "This field is required." });   // the others stay

    // Corrected in the browser; a phone number the database refuses: the message in the form, everything typed kept.
    const [kind] = (await p.options("ot_class")).filter((o) => o !== "Choose");
    await p.choose("ot_class", kind);
    expect((await labelled(p, "The payee is"))?.error).toBeNull();
    const [account] = (await p.options("account")).filter((o) => o !== "Choose an account");
    await p.choose("account", account);
    await p.fillLabel("Amount before VAT", "1250");
    await p.setDate("due", (await rows(db, "SELECT (addis_day(now()) + 7)::text AS d"))[0].d);
    expect((await labelled(p, "Due date 1"))?.error).toBeNull();
    expect((await labelled(p, "Amount before VAT"))?.error).toBeNull();
    if (!(await p.js<string>(`document.querySelector('form [name="vat_rate_id"]')?.value ?? "x"`))) await p.choose("vat_rate_id", (await p.options("vat_rate_id")).filter(Boolean)[1]);
    await p.fill("ot_phone", "12-not-a-phone");
    await p.fill("description", "Toner and paper for December");
    await p.click("Save as draft");
    await new Promise((r) => setTimeout(r, 1500));
    expect(await p.js<string[]>(`[...document.querySelectorAll('[data-slot="field-error"]')].map((e) => (e.closest("label, .f, fieldset")?.innerText ?? "").replace(/\\s+/g, " ").slice(0, 80))`)).toEqual([]);
    await p.until("the refusal in the form", () => formError(p));
    expect(await formError(p)).toMatch(/phone/i);
    expect(await field(p, "ot_name")).toMatchObject({ value: "Tana Office Supplies" });
    expect(await field(p, "ot_phone")).toMatchObject({ value: "12-not-a-phone" });
    expect(await field(p, "description")).toMatchObject({ value: "Toner and paper for December" });
    expect((await labelled(p, "Amount before VAT"))?.value).toMatch(/^1,?250/);
    expect(await labelled(p, "Pay from")).toMatchObject({ value: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(await requests()).toBe(before);
    // Fixed: saved.
    await p.fill("ot_phone", "0911234567");
    await p.click("Save as draft");
    await p.until("the saved draft", async () => /^\/requests\/[0-9a-f-]{36}/.test(await p.url()), 120_000);
    expect(await requests()).toBe(before + 1);
  });
});

describe("confirmation dialogs", () => {
  it("a refusal keeps the dialog open with the message; a refusal that takes the action away shows it above the page; a success closes it", async () => {
    const db = app.owner;
    const [accountant] = await rows(db, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.meron, await hashPassword(password)]);
    const draft = await mk(db, user.meron, { amounts: [700] });
    await db.query("UPDATE payment_requests SET amount_is_estimate = true WHERE id = $1", [draft]);
    const p = await app.browser.person(app.base);
    await signIn(p, accountant.email, password);
    const dialog = () => p.js<{ open: boolean; error: string | null; focused: boolean }>(`(() => { const d = document.querySelector('[data-slot="confirm-dialog"]');
      const e = d?.querySelector('[data-slot="form-error"]'); return { open: !!d, error: e ? e.innerText.trim() : null, focused: !!e && document.activeElement === e }; })()`);
    const above = () => p.js<string | null>(`document.querySelector('[data-slot="form-error-fallback"]')?.innerText.trim() ?? null`);
    const once = async (text: string) => (await p.text()).split(text).length - 1;
    const REFUSAL = "The bank's records are being updated. Try again in a minute.";

    // 1. Refused while the page still offers it (the database refuses for the moment): the dialog stays open with the message in it.
    await p.go(`/requests/${draft}`);
    await p.click("Confirm the amount");
    await p.until("the dialog", async () => (await dialog()).open);
    await db.query(`CREATE FUNCTION pg_temp_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '${REFUSAL.replace(/'/g, "''")}'; END $$`);
    await db.query("CREATE TRIGGER e2e_refuse BEFORE UPDATE OF amount_confirmed_at ON payment_requests FOR EACH ROW EXECUTE FUNCTION pg_temp_refuse()");
    try {
      await p.click("Confirm the amount", { sel: "button[type=submit]" });
      await p.until("the refusal in the dialog", async () => (await dialog()).error);
      expect(await dialog()).toEqual({ open: true, error: REFUSAL, focused: true });
      expect(await once(REFUSAL)).toBe(1);   // in the dialog only
      expect(await above()).toBeNull();
      expect(await p.js<string[]>(`[...document.querySelectorAll('[data-slot="form-error"], [data-slot="field-error"], [data-slot="form-error-fallback"]')].map((e) => e.closest('[data-slot="confirm-dialog"]') ? "dialog" : "elsewhere")`)).toEqual(["dialog"]);
    } finally {
      await db.query("DROP TRIGGER e2e_refuse ON payment_requests"); await db.query("DROP FUNCTION pg_temp_refuse()");
    }
    await p.click("Not yet");
    await p.until("the dialog to close", async () => !(await dialog()).open);
    expect(await above()).toBeNull();                                         // closed by the person: not repeated above the page
    expect((await rows(db, "SELECT amount_confirmed_at FROM payment_requests WHERE id=$1", [draft]))[0].amount_confirmed_at).toBeNull();

    // 2. Refused because it was done meanwhile: the page no longer offers it, so the dialog goes, and the message is shown above the page.
    await db.query("INSERT INTO user_notifications (user_id, event_type, payload) VALUES ($1, 'REQUEST_SUBMITTED', '{}')", [user.meron]);
    await p.go(`/requests/${draft}`);
    await p.click("Confirm the amount");
    await p.until("the dialog", async () => (await dialog()).open);
    await db.query("UPDATE payment_requests SET amount_confirmed_at = now(), amount_confirmed_by = $2 WHERE id = $1", [draft, user.meron]);
    await p.click("Confirm the amount", { sel: "button[type=submit]" });
    await p.until("the message above the page", above);
    expect(await above()).toBe("the amount is already confirmed");
    expect((await dialog()).open).toBe(false);
    expect(await once("the amount is already confirmed")).toBe(1);
    // Another form sent on the same page (the notification bell's "Mark all read") is a new submission: the old message goes.
    const BELL = 'button[aria-label^="Notifications"]';
    await p.click(await p.js<string>(`document.querySelector('${BELL}').innerText.replace(/\\s+/g, " ").trim()`), { sel: BELL });
    await p.click("Mark all as read");
    await p.until("the old message to go", async () => (await above()) === null);
    expect((await rows(db, "SELECT count(*)::int n FROM user_notifications WHERE user_id=$1 AND read_at IS NULL", [user.meron]))[0].n).toBe(0);
    // Moving to another page in the app (a link, no reload) leaves it behind too.
    await p.go(`/requests/${draft}`);
    await db.query("UPDATE payment_requests SET amount_confirmed_at = NULL, amount_confirmed_by = NULL WHERE id = $1", [draft]);
    await p.go(`/requests/${draft}`);
    await p.click("Confirm the amount");
    await p.until("the dialog", async () => (await dialog()).open);
    await db.query("UPDATE payment_requests SET amount_confirmed_at = now(), amount_confirmed_by = $2 WHERE id = $1", [draft, user.meron]);
    await p.click("Confirm the amount", { sel: "button[type=submit]" });
    await p.until("the message above the page", above);
    await p.click("Payment requests", { sel: "nav a" });
    await p.until("the requests list", async () => (await p.url()) === "/requests");
    expect(await above()).toBeNull();

    // 3. A success closes the dialog and the page says so, as before.
    await db.query("UPDATE payment_requests SET amount_confirmed_at = NULL, amount_confirmed_by = NULL WHERE id = $1", [draft]);
    await p.go(`/requests/${draft}`);
    expect(await above()).toBeNull();                                         // a new page: the old message is gone
    await p.click("Confirm the amount");
    await p.until("the dialog", async () => (await dialog()).open);
    await p.click("Confirm the amount", { sel: "button[type=submit]" });
    await p.until("the dialog to close", async () => !(await dialog()).open);
    await p.sees("Amount confirmed.");
    expect((await rows(db, "SELECT amount_confirmed_by FROM payment_requests WHERE id=$1", [draft]))[0].amount_confirmed_by).toBe(user.meron);
  });
});

describe("several forms on one page", () => {
  it("a refusal stays with the form that was sent; another form's own problems stay with it; a success clears the message", async () => {
    const db = app.owner;
    const [accountant] = await rows(db, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.meron, await hashPassword(password)]);
    const p = await app.browser.person(app.base);
    await signIn(p, accountant.email, password);
    await p.go("/suppliers"); await p.click("Details", { within: "Hawassa Packaging PLC" }); await p.sees("Bank accounts"); await p.ready();
    // The supplier panel holds several forms; two of them: correcting the supplier (it has the phone box) and adding payment details.
    const EDIT = `[...document.querySelectorAll("[role=dialog] form")].find((f) => f.querySelector('[name="phone"]'))`;
    const DETAILS = `[...document.querySelectorAll("[role=dialog] form")].find((f) => [...f.querySelectorAll("button")].some((b) => b.innerText.trim() === "Save payment details"))`;
    expect(await p.js<number>(`document.querySelectorAll("[role=dialog] form").length`)).toBeGreaterThan(2);
    const where = () => p.js<string[]>(`(() => { const edit = ${EDIT}, details = ${DETAILS};
      return [...document.querySelectorAll('[data-slot="form-error"], [data-slot="field-error"], [data-slot="form-error-fallback"]')]
        .map((e) => (edit.contains(e) ? "edit" : details.contains(e) ? "details" : "elsewhere") + ":" + e.getAttribute("data-slot")); })()`);
    const submit = (form: string, label: string) => p.js(`[...(${form}).querySelectorAll("button")].find((b) => b.innerText.trim() === ${JSON.stringify(label)}).click()`);
    const phone = "+251911222333";
    await p.js(`(() => { const e = (${EDIT}).querySelector('[name="phone"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(phone)});
      e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    const REFUSAL = "Supplier records are being checked. Try again in a minute.";
    await db.query(`CREATE FUNCTION e2e_refuse_supplier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '${REFUSAL}'; END $$`);
    await db.query("CREATE TRIGGER e2e_refuse BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION e2e_refuse_supplier()");
    try {
      await submit(EDIT, "Save");
      await p.until("the refusal in the edit form", async () => (await where()).length > 0);
      expect(await where()).toEqual(["edit:form-error"]);                          // in the form that was sent, once
      expect((await p.text()).split(REFUSAL).length - 1).toBe(1);
      expect(await p.js<string>(`(${EDIT}).querySelector('[name="phone"]').value`)).toBe(phone);   // what was typed is kept
      // The other form, sent empty: its own problems, in it; the first form's refusal is left where it is.
      await submit(DETAILS, "Save payment details");
      await p.until("the details form's own problems", async () => (await where()).some((w) => w.startsWith("details:")));
      const w = await where();
      expect(w.filter((x) => !x.startsWith("details:field-error"))).toEqual(["edit:form-error"]);
      expect(w.some((x) => x.startsWith("elsewhere"))).toBe(false);
    } finally {
      await db.query("DROP TRIGGER e2e_refuse ON suppliers"); await db.query("DROP FUNCTION e2e_refuse_supplier()");
    }
    expect((await rows(db, "SELECT phone FROM suppliers WHERE id=$1", [S_HAWASSA]))[0].phone).not.toBe(phone);
    // Sent again, accepted: the refusal goes and the page says so.
    await submit(EDIT, "Save");
    await p.sees("Supplier updated.");
    await p.until("the refusal to go", async () => !(await where()).includes("edit:form-error"));
    expect((await rows(db, "SELECT phone FROM suppliers WHERE id=$1", [S_HAWASSA]))[0].phone).toBe(phone);
  });
});

describe("password visibility", () => {
  it("hidden by default; the eye button shows and hides it, by mouse and by keyboard, without sending the form or changing what was typed", async () => {
    const p = await app.browser.person(app.base);
    await p.go("/login");
    await p.fill("email", manager.email);
    await p.fill("password", "typed-secret-1");
    const toggle = await toggleFor(p, "password");
    const button = () => p.js<{ label: string; pressed: string; type: string }>(`(() => { const b = document.querySelector('${toggle}'); return { label: b.getAttribute("aria-label"), pressed: b.getAttribute("aria-pressed"), type: b.type }; })()`);
    expect(await field(p, "password")).toMatchObject({ type: "password", value: "typed-secret-1" });
    expect(await button()).toEqual({ label: "Show password", pressed: "false", type: "button" });
    await p.click("", { sel: toggle });
    expect(await field(p, "password")).toMatchObject({ type: "text", value: "typed-secret-1" });
    expect(await button()).toMatchObject({ label: "Hide password", pressed: "true" });
    await p.click("", { sel: toggle });
    expect(await field(p, "password")).toMatchObject({ type: "password", value: "typed-secret-1" });
    // Keyboard: Tab from the password reaches the button; Enter and Space work it.
    await p.js(`document.querySelector('form [name="password"]').focus()`);
    await p.press("Tab");
    expect(await p.js<boolean>(`document.activeElement === document.querySelector('${toggle}')`)).toBe(true);
    await p.press("Enter");
    expect((await field(p, "password")).type).toBe("text");
    await p.press(" ");
    expect((await field(p, "password")).type).toBe("password");
    expect(await p.url()).toBe("/login");                       // never sent the form
    expect(await rows(app.owner, "SELECT 1 FROM auth_events WHERE event = 'LOGIN_FAILED' AND occurred_at > now() - interval '5 seconds'")).toEqual([]);
    // Its name is the label's words only.
    expect(await p.js<string>(`document.querySelector('label[for="' + document.querySelector('form [name="password"]').id + '"]').innerText.trim()`)).toBe("Password");
  });

  it("each password box has its own button: showing one leaves the others hidden", async () => {
    const p = await app.browser.person(app.base);
    await signIn(p, manager.email, password);
    await p.go("/account/password");
    expect(await p.count('[data-slot="password-toggle"]')).toBe(3);
    for (const n of ["current", "next", "again"]) await p.fill(n, `value-of-${n}-123`);
    await p.click("", { sel: await toggleFor(p, "next") });
    expect((await field(p, "current")).type).toBe("password");
    expect(await field(p, "next")).toMatchObject({ type: "text", value: "value-of-next-123" });
    expect((await field(p, "again")).type).toBe("password");
    await p.click("", { sel: await toggleFor(p, "again") });
    expect((await field(p, "again")).type).toBe("text");
    expect((await field(p, "next")).type).toBe("text");
    await p.click("", { sel: await toggleFor(p, "next") });
    expect((await field(p, "next")).type).toBe("password");
    expect((await field(p, "again")).type).toBe("text");
  });

  it("works the same in the dark theme: the message in its red, the button inside the box", async () => {
    const p = await app.browser.person(app.base);
    await p.go("/login");
    await p.js(`document.documentElement.dataset.theme = "dark"`);
    await p.click("Sign in");
    await p.until("the email's message", async () => (await field(p, "email")).error === "This field is required.");
    expect(await errorBelow(p, "email")).toBe(true);
    expect(await p.js<string>(`getComputedStyle(document.querySelector('[data-slot="field-error"]')).color`)).toBe("rgb(242, 139, 130)");          // the dark theme's destructive colour
    const toggle = await toggleFor(p, "password");
    const fits = () => p.js<boolean>(`(() => { const i = document.querySelector('form [name="password"]').getBoundingClientRect(), b = document.querySelector('${toggle}').getBoundingClientRect();
      return b.left >= i.left && b.right <= i.right + 0.5 && b.top >= i.top - 0.5 && b.bottom <= i.bottom + 0.5 && b.width >= 32; })()`);
    expect(await fits()).toBe(true);                           // the button sits inside the box
    await p.js(`document.documentElement.dataset.theme = ""`);
  });

  it("the pages raised no error in the browser", () => {
    expect(app.browser.problems.filter((x) => !/React DevTools|favicon|Failed to load resource/.test(x))).toEqual([]);
  });
});
