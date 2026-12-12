import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formResult, isSensitive, validationMessage, type Validity } from "../src/lib/form-validation";
import { FieldError, fieldOf, WorkflowError } from "../src/lib/errors";

// The inline form messages (src/lib/form-validation.ts, src/components/ui/form.tsx) and the rules that keep every form on them.
// The browser tests (tests/e2e/form-validation.e2e.ts) check the same forms on the real pages.

const ok: Validity = { valueMissing: false, typeMismatch: false, patternMismatch: false, tooLong: false, tooShort: false, rangeUnderflow: false, rangeOverflow: false, stepMismatch: false, badInput: false, customError: false };
const bad = (k: keyof Validity) => ({ ...ok, [k]: true });

describe("what a field says when it is not filled in correctly", () => {
  it("a missing value, in words that fit the control", () => {
    expect(validationMessage(bad("valueMissing"), { tag: "INPUT", type: "text" })).toBe("This field is required.");
    expect(validationMessage(bad("valueMissing"), { tag: "TEXTAREA" })).toBe("This field is required.");
    expect(validationMessage(bad("valueMissing"), { tag: "SELECT" })).toBe("Choose an option.");
    expect(validationMessage(bad("valueMissing"), { tag: "INPUT", type: "checkbox" })).toBe("Tick this box to continue.");
    expect(validationMessage(bad("valueMissing"), { tag: "INPUT", type: "radio" })).toBe("Choose one of the options.");
    expect(validationMessage(bad("valueMissing"), { tag: "INPUT", type: "file" })).toBe("Choose a file.");
    expect(validationMessage(bad("valueMissing"), { tag: "INPUT", type: "date" })).toBe("Enter a date.");
  });
  it("the wrong kind of value, too short or too long", () => {
    expect(validationMessage(bad("typeMismatch"), { tag: "INPUT", type: "email" })).toBe("Enter a valid email address, like name@example.com.");
    expect(validationMessage(bad("typeMismatch"), { tag: "INPUT", type: "url" })).toBe("Enter a full web address, starting with https://.");
    expect(validationMessage(bad("badInput"), { tag: "INPUT", type: "number" })).toBe("Enter a number.");
    expect(validationMessage(bad("tooShort"), { tag: "INPUT", type: "password", minLength: 12 })).toBe("Use at least 12 characters.");
    expect(validationMessage(bad("tooLong"), { tag: "TEXTAREA", maxLength: 1000 })).toBe("Use no more than 1000 characters.");
  });
  it("out of range: amounts as amounts, dates as dates; steps as decimals or whole numbers", () => {
    expect(validationMessage(bad("rangeUnderflow"), { tag: "INPUT", type: "number", min: "0.01" })).toBe("Enter 0.01 or more.");
    expect(validationMessage(bad("rangeOverflow"), { tag: "INPUT", type: "number", max: "1500000" })).toBe("Enter 1,500,000 or less.");
    expect(validationMessage(bad("rangeUnderflow"), { tag: "INPUT", type: "date", min: "2026-12-01" })).toBe("Choose 2026-12-01 or later.");
    expect(validationMessage(bad("rangeOverflow"), { tag: "INPUT", type: "date", max: "2026-12-11" })).toBe("Choose 2026-12-11 or earlier.");
    expect(validationMessage(bad("stepMismatch"), { tag: "INPUT", type: "number", step: "0.01" })).toBe("Use no more than two decimal places.");
    expect(validationMessage(bad("stepMismatch"), { tag: "INPUT", type: "number", step: "1" })).toBe("Enter a whole number.");
  });
  it("a pattern says what the page says it wants; a message the page set is used as it is", () => {
    expect(validationMessage(bad("patternMismatch"), { tag: "INPUT", title: "Six digits" })).toBe("Six digits");
    expect(validationMessage(bad("patternMismatch"), { tag: "INPUT" })).toBe("Check the format.");
    expect(validationMessage(bad("customError"), { tag: "INPUT", custom: "Choose a bank account." })).toBe("Choose a bank account.");
  });
  it("a field that passes says nothing", () => {
    expect(validationMessage(ok, { tag: "INPUT", type: "text" })).toBeNull();
  });
});

describe("what is kept after the server refuses a form", () => {
  it("everything typed, except passwords and one-time codes", () => {
    expect(isSensitive({ type: "password" })).toBe(true);
    expect(isSensitive({ type: "text", autocomplete: "one-time-code" })).toBe(true);
    expect(isSensitive({ type: "text", autocomplete: "username" })).toBe(false);
    expect(isSensitive({ type: "number" })).toBe(false);
  });
});

describe("what an action gives back to its form", () => {
  it("an error, with the field it is about when it names one; a success message; nothing else counts", () => {
    expect(formResult({ err: "The current password is not right.", field: "current" })).toEqual({ err: "The current password is not right.", field: "current" });
    expect(formResult({ err: "Not allowed." })).toEqual({ err: "Not allowed.", field: undefined });
    expect(formResult({ msg: "Saved." })).toEqual({ msg: "Saved." });
    expect(formResult(undefined)).toBeNull();
    expect(formResult("text")).toBeNull();
    expect(formResult({ err: 42 })).toBeNull();
  });
  it("a rule about one field names it; every other refusal names none", () => {
    expect(fieldOf(new FieldError("amount", "Confirm the amount."))).toBe("amount");
    expect(new FieldError("amount", "Confirm the amount.")).toBeInstanceOf(WorkflowError);   // shown exactly like every other refusal
    expect(fieldOf(new WorkflowError(403, "You are not allowed to do that."))).toBeUndefined();
    expect(fieldOf(new Error("database down"))).toBeUndefined();
  });
});

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : []; });
const src = files(join(__dirname, "../src")).map((f) => ({ f: f.replace(/\\/g, "/").replace(/^.*\/src\//, "src/"), text: readFileSync(f, "utf8") }));

describe("every form and password field uses the shared components", () => {
  it("no plain <form>: every form shows its errors inline", () => {
    expect(src.filter((s) => s.f !== "src/components/ui/form.tsx" && /<form\b/.test(s.text)).map((s) => s.f)).toEqual([]);
  });
  it("no plain password box: every one has its own show/hide button", () => {
    expect(src.filter((s) => s.f !== "src/components/ui/password-input.tsx" && /type=["{]?["']?password/.test(s.text)).map((s) => s.f)).toEqual([]);
  });
  it("sign-in, password change, two-step verification and the administrator's email password all use it", () => {
    const uses = src.filter((s) => /<PasswordField\b/.test(s.text)).map((s) => s.f).sort();
    expect(uses).toEqual(["src/app/account/password/page.tsx", "src/app/account/security/page.tsx", "src/app/admin/page.tsx", "src/app/login/page.tsx"]);
    expect(src.find((s) => s.f === "src/app/account/password/page.tsx")!.text.match(/<PasswordField\b/g)).toHaveLength(3);
  });
  it("the show/hide button never sends the form, and says what it does", () => {
    const pw = src.find((s) => s.f === "src/components/ui/password-input.tsx")!.text;
    expect(pw).toMatch(/<button type="button"/);
    expect(pw).toMatch(/aria-pressed=\{shown\}/);
    expect(pw).toMatch(/"Hide password" : "Show password"/);
    expect(pw).toMatch(/import \{ Eye, EyeOff \} from "lucide-react"/);
    expect(pw).toMatch(/useState\(false\)/);   // hidden by default
  });

  it("a refusal whose form leaves the page is shown above every page, signed in or not, and cleared by the next submission", () => {
    const frame = src.find((x) => x.f === "src/components/layout/signed-in-frame.tsx")!.text;
    expect(frame.match(/<FormMessageFallback \/>/g)).toHaveLength(2);       // both frames
    const form = src.find((x) => x.f === "src/components/ui/form.tsx")!.text;
    expect(form).toMatch(/for \(const l of orphanListeners\) l\(null\)/);   // a new submission clears it
    expect(form).toMatch(/path !== message\.path\) return null/);          // another page: gone
    expect(form).toMatch(/addEventListener\("pointerdown", seen, true\)/);  // closed by the person after seeing it: not repeated
  });
});
