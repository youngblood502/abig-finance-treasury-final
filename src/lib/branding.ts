// The branding of this deployment: the application's name and the organization that runs it. One place, read from the environment, so another
// deployment changes it without editing the source (docs/INSTALLATION-AND-DEPLOYMENT-MANUAL.md, "Branding").
//
// Branding is configuration, not data. It is not a company: the Companies module (legal names, abbreviations used in letter numbers, company
// logos on letters and vouchers) is separate and never reads or changes it. Nothing here touches the database.
//
//   BRAND_APP_NAME          application name                 default "Payment Management System"
//   BRAND_SHORT_NAME        short application name           default "PMS"
//   BRAND_ORG_NAME          organization running the system  default "ABIG" (this deployment)
//   BRAND_ORG_ABBREVIATION  optional short organization name default "ABIG" while BRAND_ORG_NAME is not set; none otherwise
//   BRAND_LOGO_FILE         path on the server to a PNG, JPEG, WebP or SVG logo (at most 1 MB), served at /branding/logo.
//                           Unset: this deployment's logo (public/abig-logo.png) while BRAND_ORG_NAME is not set; no logo otherwise.

/** The values used when nothing is configured: this deployment (ABIG). Reusable components take their branding from branding(), never from here. */
export const DEFAULT_BRANDING = { appName: "Payment Management System", shortName: "PMS", orgName: "ABIG", orgAbbreviation: "ABIG", logoUrl: "/abig-logo.png" } as const;
export const BRAND_LOGO_ROUTE = "/branding/logo";

export interface Branding {
  appName: string;
  shortName: string;
  orgName: string;
  orgAbbreviation: string | null;
  /** The abbreviation, or the organization's name when there is none. */
  orgLabel: string;
  /** e.g. "ABIG Payment Management System": browser title, login screen, loading screen. */
  fullName: string;
  /** e.g. "ABIG PMS": tight spaces, email sender, authenticator app entry. */
  shortLabel: string;
  /** Same-origin address of the logo, or null for none (the screens then show the name only). */
  logoUrl: string | null;
}

const MAX = 100;
const val = (v: string | undefined) => { const t = v?.replace(/\s+/g, " ").trim(); return t ? t.slice(0, MAX) : null; };

export function branding(env: Record<string, string | undefined> = process.env): Branding {
  const customOrg = val(env.BRAND_ORG_NAME);
  const appName = val(env.BRAND_APP_NAME) ?? DEFAULT_BRANDING.appName;
  const shortName = val(env.BRAND_SHORT_NAME) ?? DEFAULT_BRANDING.shortName;
  const orgName = customOrg ?? DEFAULT_BRANDING.orgName;
  // Another organization's name never shows this deployment's abbreviation or logo by accident.
  const orgAbbreviation = val(env.BRAND_ORG_ABBREVIATION) ?? (customOrg ? null : DEFAULT_BRANDING.orgAbbreviation);
  const logoUrl = val(env.BRAND_LOGO_FILE) ? BRAND_LOGO_ROUTE : customOrg ? null : DEFAULT_BRANDING.logoUrl;
  const orgLabel = orgAbbreviation ?? orgName;
  return { appName, shortName, orgName, orgAbbreviation, orgLabel, fullName: `${orgLabel} ${appName}`, shortLabel: `${orgLabel} ${shortName}`, logoUrl };
}
