/** Small helpers for the dashboard's charts. Pure functions, so they are tested without a browser. */

/** A compact ETB figure for axes and tight labels: ETB 1.2M, ETB 950K, ETB 12. Full figures stay in tooltips and tables. */
export function compactEtb(v: number): string {
  const n = Number.isFinite(v) ? v : 0;
  return "ETB " + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: n !== 0 && Math.abs(n) < 1000 ? 0 : 1 }).format(n);
}

/** A round top for an axis: 1, 2, 2.5 or 5 times a power of ten, at or above the largest value. Zero data gives an axis of 1. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(max)), f = max / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/**
 * Axis ticks from 0 to `top`, inclusive, at a round step: a top of 1, 2 or 10 (times a power of ten) is cut in four or five, so every
 * tick is a clean number (0, 0.5M, 1M ... never 1.25M).
 */
export function ticks(top: number): number[] {
  if (!(top > 0)) return [0];
  const f = top / 10 ** Math.floor(Math.log10(top));
  const count = f === 1 || f === 2 ? 4 : 5;
  return Array.from({ length: count + 1 }, (_, i) => (top / count) * i);
}

/** A share of `of` as a CSS percentage, held to 0..100 so a bar never overflows its track. */
export const pct = (v: number, of: number) => `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0}%`;

/** "2026-11" as "Nov 2026" (or "Nov" when short), in English month names. */
export function monthLabel(ym: string, short = false): string {
  const [y, m] = ym.split("-").map(Number);
  const name = new Date(Date.UTC(y, (m || 1) - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return short ? name : `${name} ${y}`;
}
