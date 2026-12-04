import { buildNetWorthSeries, sliceSeries, type RangeKey } from "./history";
import type { TrackerData } from "./types";
import { money, safeNumber } from "./values";

export type ChangeLine = { key: string; label: string; value: number; note?: string };
export type ChangeBreakdown = { start: string; end: string; total: number; lines: ChangeLine[] };

/** Most accounts listed by name; the rest are grouped into one "Other accounts" line. */
export const MAX_NAMED = 5;
/** Accounts that moved less than this share of all movement are grouped, even if there is room. */
export const MIN_SHARE = 0.05;

/**
 * Splits the change in net worth over a chart range by account. Each account and debt is
 * compared on the first and last day of the range, then ranked by the size of its change,
 * gains and losses alike, so a large drop is listed just like a large rise. The biggest movers
 * are named and the rest are summed into "Other accounts". Accounts first recorded inside the
 * range count from zero and are marked as newly tracked.
 *
 * The first and last days and the total come from the same series the chart draws, and
 * `convert` (today's dollars, when on) is applied to every balance, so the card always
 * matches the change shown on the chart.
 */
export function changeBreakdown(data: TrackerData, range: RangeKey, convert: (value: number, date: string) => number = value => value): ChangeBreakdown | null {
  const points = sliceSeries(buildNetWorthSeries(data.accountSnapshots ?? [], data.snapshots ?? []), range);
  if (points.length < 2) return null;
  const start = points[0].date;
  const anchor = points[points.length - 1].date;
  if (start >= anchor) return null;
  const rows = (data.accountSnapshots ?? []).filter(row => row && typeof row.date === "string" && row.date <= anchor);

  const byId = new Map<string, { date: string; balance: number }[]>();
  for (const row of rows) byId.set(row.accountId, [...(byId.get(row.accountId) ?? []), { date: row.date, balance: safeNumber(row.balance) }]);
  const balanceOn = (list: { date: string; balance: number }[], date: string) => {
    let found: number | null = null;
    let latest = "";
    for (const row of list) if (row.date <= date && row.date >= latest) { latest = row.date; found = row.balance; }
    return found;
  };

  const names = new Map<string, string>();
  for (const account of data.accounts ?? []) names.set(account.id, account.name || "Unnamed account");
  const debts = new Set<string>();
  for (const liability of data.liabilities ?? []) { names.set(liability.id, liability.name || "Unnamed debt"); debts.add(liability.id); }

  const changes: ChangeLine[] = [];
  for (const [id, list] of byId) {
    const raw = balanceOn(list, start);
    const after = convert(balanceOn(list, anchor) ?? 0, anchor);
    const value = raw === null ? after : after - convert(raw, start);
    if (Math.abs(value) < 0.5) continue;
    const isDebt = debts.has(id) || !names.has(id) && after <= 0 && (raw ?? 0) <= 0;
    const notes = [raw === null ? "newly tracked" : "", isDebt ? value > 0 ? "debt paid down" : "debt grew" : ""].filter(Boolean);
    changes.push({ key: `account:${id}`, label: names.get(id) ?? (isDebt ? "Removed debt" : "Removed account"), value, note: notes.join(" \u00b7 ") || undefined });
  }
  changes.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

  const gross = changes.reduce((sum, line) => sum + Math.abs(line.value), 0);
  let named = changes.filter((line, index) => index < MAX_NAMED && Math.abs(line.value) >= gross * MIN_SHARE);
  let rest = changes.slice(named.length);
  if (rest.length === 1) { named = changes; rest = []; }
  const lines = [...named];
  if (rest.length) {
    const up = rest.filter(line => line.value > 0).reduce((sum, line) => sum + line.value, 0);
    const down = rest.filter(line => line.value < 0).reduce((sum, line) => sum + line.value, 0);
    const parts = [up ? `+${money(up)} up` : "", down ? `\u2212${money(-down)} down` : ""].filter(Boolean);
    lines.push({ key: "others", label: `${rest.length} other accounts`, value: up + down, note: parts.join(", ") });
  }

  const total = convert(points[points.length - 1].value, anchor) - convert(points[0].value, start);
  const gap = total - changes.reduce((sum, line) => sum + line.value, 0);
  if (Math.abs(gap) >= 0.5) lines.push({ key: "saved", label: "Saved totals", value: gap, note: "difference from net worth totals saved without account detail" });
  return { start, end: anchor, total, lines };
}