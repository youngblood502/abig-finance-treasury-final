import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { branding, DEFAULT_BRANDING } from "../src/lib/branding";
import { resolveMail } from "../src/lib/mail-settings";
import { systemSettings } from "../src/lib/admin";

// The deployment's branding: one place (lib/branding.ts), configured by environment variables, separate from company records.
describe("branding", () => {
  it("defaults to the Payment Management System run by ABIG, with its logo", () => {
    expect(branding({})).toEqual({ appName: "Payment Management System", shortName: "PMS", orgName: "ABIG", orgAbbreviation: "ABIG", orgLabel: "ABIG",
      fullName: "ABIG Payment Management System", shortLabel: "ABIG PMS", logoUrl: "/abig-logo.png" });
  });

  it("blank values fall back to the defaults", () => {
    expect(branding({ BRAND_APP_NAME: "  ", BRAND_SHORT_NAME: "", BRAND_ORG_NAME: " ", BRAND_LOGO_FILE: "" })).toEqual(branding({}));
  });

  it("another organization configures everything without editing the source, and never inherits ABIG's abbreviation or logo", () => {
    expect(branding({ BRAND_ORG_NAME: "Kechen Amba Trading" })).toMatchObject({ orgName: "Kechen Amba Trading", orgAbbreviation: null, orgLabel: "Kechen Amba Trading", logoUrl: null });
    expect(branding({ BRAND_APP_NAME: "Payments", BRAND_SHORT_NAME: "PAY", BRAND_ORG_NAME: "Yehule Group", BRAND_ORG_ABBREVIATION: "YG", BRAND_LOGO_FILE: "/data/branding/logo.svg" }))
      .toEqual({ appName: "Payments", shortName: "PAY", orgName: "Yehule Group", orgAbbreviation: "YG", orgLabel: "YG", fullName: "YG Payments", shortLabel: "YG PAY", logoUrl: "/branding/logo" });
  });

  it("feeds the email defaults and the administration overview", () => {
    expect(resolveMail(null, {}).from).toBe("ABIG PMS <no-reply@localhost>");
    expect(resolveMail(null, { BRAND_ORG_ABBREVIATION: "YG", BRAND_ORG_NAME: "Yehule Group" }).from).toBe("YG PMS <no-reply@localhost>");
    expect(resolveMail(null, { MAIL_FROM: "Ops <ops@example.com>" }).from).toBe("Ops <ops@example.com>");
    const s = systemSettings({ NODE_ENV: "production", REQUIRE_MFA: "true" });
    expect(s).toContainEqual({ label: "Application", value: "ABIG Payment Management System" });
    expect(JSON.stringify(s)).not.toMatch(/required/i);
  });

  it("is independent of the Companies module: it reads no database and company code does not read it", () => {
    const src = readFileSync("src/lib/branding.ts", "utf8");
    expect(src).not.toMatch(/from "\.\/db"|withUser|\bpg\b/);
    for (const f of ["src/lib/company.ts", "src/lib/company-logo.ts", "src/lib/transfer-letter.ts", "src/lib/voucher.ts", "src/lib/voucher-pdf.ts"]) expect(readFileSync(f, "utf8")).not.toContain("branding");
  });

  it("reusable screens take the name and logo from the branding, not a hard-coded ABIG", () => {
    for (const f of ["src/app/login/page.tsx", "src/components/layout/brand.tsx", "src/components/layout/header.tsx", "src/components/layout/mobile-nav.tsx", "src/components/layout/page-loading.tsx", "src/app/global-error.tsx", "src/app/not-found.tsx", "src/app/layout.tsx", "src/lib/notification-text.ts", "src/lib/mail-settings.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/ABIG|abig-logo|Finance Management/);
    }
    expect(DEFAULT_BRANDING.orgName).toBe("ABIG");
  });
});
