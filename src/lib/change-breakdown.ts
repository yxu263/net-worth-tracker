import { parseIso } from "./date";
import { buildNetWorthSeries, sliceSeries, type RangeKey } from "./history";
import type { TrackerData } from "./types";
import { safeNumber } from "./values";

export type ChangeLine = { key: "debt" | "deposits" | "market" | "investments" | "cash" | "property" | "other" | "added" | "saved"; label: string; value: number; note?: string };
export type ChangeBreakdown = { start: string; end: string; total: number; lines: ChangeLine[] };

/**
 * Splits the change in net worth over a chart range into where it came from. History only stores
 * balances, so investment deposits are an estimate from each account's monthly contribution
 * setting and the rest of that change is counted as market movement. Accounts and debts first
 * recorded inside the range are shown separately, since adding one is not growth.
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

  const accounts = new Map((data.accounts ?? []).map(account => [account.id, account]));
  const debts = new Set((data.liabilities ?? []).map(liability => liability.id));
  const months = (parseIso(anchor).getTime() - parseIso(start).getTime()) / 86_400_000 / (365.25 / 12);
  const sums = { debt: 0, investments: 0, cash: 0, property: 0, other: 0, added: 0, deposits: 0 };
  let addedCount = 0;

  for (const [id, list] of byId) {
    const raw = balanceOn(list, start);
    const after = convert(balanceOn(list, anchor) ?? 0, anchor);
    if (raw === null) { sums.added += after; addedCount += 1; continue; }
    const before = convert(raw, start);
    const change = after - before;
    const account = accounts.get(id);
    if (debts.has(id) || (!account && before <= 0 && after <= 0)) sums.debt += change;
    else if (!account) sums.other += change;
    else if (account.type === "investment" || account.type === "retirement") {
      sums.investments += change;
      sums.deposits += convert(Math.max(0, safeNumber(account.monthlyContribution)) * months, anchor);
    }
    else if (account.type === "cash" || account.type === "savings") sums.cash += change;
    else if (account.type === "property") sums.property += change;
    else sums.other += change;
  }

  const lines: ChangeLine[] = [];
  if (sums.deposits > 0) {
    lines.push({ key: "deposits", label: "Investment deposits", value: sums.deposits, note: "estimated from monthly contribution settings" });
    lines.push({ key: "market", label: "Market gains", value: sums.investments - sums.deposits, note: "investment change minus estimated deposits" });
  } else lines.push({ key: "investments", label: "Investments", value: sums.investments, note: "market moves and any deposits" });
  lines.push({ key: "debt", label: "Debt paid down", value: sums.debt });
  lines.push({ key: "cash", label: "Cash & savings", value: sums.cash });
  lines.push({ key: "property", label: "Property value", value: sums.property });
  lines.push({ key: "other", label: "Other", value: sums.other });
  if (addedCount) lines.push({ key: "added", label: "Newly tracked", value: sums.added, note: `${addedCount} account${addedCount === 1 ? "" : "s"} or debt${addedCount === 1 ? "" : "s"} first recorded in this period` });

  const total = convert(points[points.length - 1].value, anchor) - convert(points[0].value, start);
  const gap = total - lines.reduce((sum, line) => sum + line.value, 0);
  if (Math.abs(gap) >= 0.5) lines.push({ key: "saved", label: "Saved totals", value: gap, note: "difference from net worth totals saved without account detail" });
  const shown = lines.filter(line => Math.abs(line.value) >= 0.5 || line.key === "debt" && debts.size > 0);
  return { start, end: anchor, total, lines: shown };
}
