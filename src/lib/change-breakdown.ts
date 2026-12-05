import { parseIso } from "./date";
import { buildNetWorthSeries, rangeWindow, sliceWindow, type DateWindow, type RangeKey } from "./history";
import type { TrackerData } from "./types";
import { money, safeNumber } from "./values";

export type ChangeLine = { key: string; label: string; value: number; note?: string };
/** A fall and a same-day rise that are close but not close enough to count without asking. Amounts are nominal. */
export type PendingTransfer = { fromId: string; toId: string; fromName: string; toName: string; date: string; out: number; in: number };
export type ChangeBreakdown = { start: string; end: string; total: number; lines: ChangeLine[]; moved: number; recorded: number; detected: number; pending: PendingTransfer[] };
/** One account in a two-period comparison; null means the account had no balance in that period. */
export type CompareLine = { key: string; label: string; note?: string; value: number | null; previous: number | null };
export type PeriodSummary = { start: string; end: string; total: number; moved: number };
export type ChangeComparison = { current: PeriodSummary; previous: PeriodSummary; lines: CompareLine[]; pending: PendingTransfer[] };
type PeriodChanges = PeriodSummary & { changes: ChangeLine[]; gap: number; recorded: number; detected: number; pending: PendingTransfer[]; present: Set<string> };

/** The biggest movers always listed by name. */
export const MIN_NAMED = 5;
/** Beyond those, the next-biggest movers are named until the accounts grouped into "Other accounts" add up to less than this share of all movement. */
export const MAX_OTHERS_SHARE = 0.1;
/** An unrecorded transfer is a fall in one account matched by a rise in another of at least this
 * size, within this share of each other, recorded no more than this many days apart. */
export const TRANSFER_MIN = 500;
export const TRANSFER_TOLERANCE = 0.01;
export const TRANSFER_DAYS = 3;
/** A same-day fall and rise that differ by more than TRANSFER_TOLERANCE but no more than this share are offered for the user to confirm. */
export const TRANSFER_ASK = 0.03;

/**
 * Splits the change in net worth over a chart range by account. Each account and debt is
 * compared on the first and last day of the range, then ranked by the size of its change,
 * gains and losses alike, so a large drop is listed just like a large rise. The biggest movers
 * are named and the rest are summed into "Other accounts". Accounts first recorded inside the
 * range count from zero and are marked as newly tracked.
 *
 * Money moved between your own accounts is not a gain or a loss, so it is left out of each
 * account's change: transfers recorded with Move funds exactly, plus any fall in one account
 * matched by an equal rise in another a few days apart (for balances edited by hand). A same-day
 * pair that is close but outside that margin is returned as `pending` for the user to decide;
 * the answer is saved as a transfer, or as an ignored one so it is not asked again.
 *
 * The first and last days and the total come from the same series the chart draws, and
 * `convert` (today's dollars, when on) is applied to every balance, so the card always
 * matches the change shown on the chart.
 */
export function changeBreakdown(data: TrackerData, range: RangeKey | DateWindow, convert: Convert = value => value): ChangeBreakdown | null {
  const period = periodChanges(data, range, convert);
  if (!period) return null;
  const { changes } = period;
  const count = namedCount(changes.map(line => Math.abs(line.value)));
  const named = changes.slice(0, count);
  const rest = changes.slice(count);
  const lines = [...named];
  if (rest.length) {
    const up = rest.filter(line => line.value > 0).reduce((sum, line) => sum + line.value, 0);
    const down = rest.filter(line => line.value < 0).reduce((sum, line) => sum + line.value, 0);
    lines.push({ key: "others", label: `${rest.length} other accounts`, value: up + down, note: upDown(up, down) });
  }
  if (Math.abs(period.gap) >= 0.5) lines.push(savedLine(period.gap));
  return { start: period.start, end: period.end, total: period.total, lines, moved: period.moved, recorded: period.recorded, detected: period.detected, pending: period.pending };
}

/**
 * The same per-account split for two periods side by side, e.g. this year to date and the same
 * days last year. Accounts are ranked by the bigger of their two changes and grouped with the
 * same rule as a single period, so an account that moved a lot in either period is named.
 * Each period leaves out its own transfers.
 */
export function compareBreakdown(data: TrackerData, current: DateWindow, previous: DateWindow, convert: Convert = value => value): ChangeComparison | null {
  const now = periodChanges(data, current, convert);
  const before = periodChanges(data, previous, convert);
  if (!now || !before) return null;
  const valueOf = (period: PeriodChanges, key: string) => {
    const line = period.changes.find(item => item.key === key);
    return line ? line.value : period.present.has(key.slice("account:".length)) ? 0 : null;
  };
  const keys = [...new Set([...now.changes, ...before.changes].map(line => line.key))];
  const rows: CompareLine[] = keys.map(key => {
    const line = now.changes.find(item => item.key === key) ?? before.changes.find(item => item.key === key)!;
    return { key, label: line.label, note: now.changes.find(item => item.key === key)?.note, value: valueOf(now, key), previous: valueOf(before, key) };
  });
  const weight = (row: CompareLine) => Math.max(Math.abs(row.value ?? 0), Math.abs(row.previous ?? 0));
  rows.sort((a, b) => weight(b) - weight(a));
  const count = namedCount(rows.map(weight));
  const lines = rows.slice(0, count);
  const rest = rows.slice(count);
  if (rest.length) {
    const up = rest.reduce((sum, row) => sum + Math.max(0, row.value ?? 0), 0);
    const down = rest.reduce((sum, row) => sum + Math.min(0, row.value ?? 0), 0);
    lines.push({ key: "others", label: `${rest.length} other accounts`, note: upDown(up, down) || undefined, value: up + down, previous: rest.reduce((sum, row) => sum + (row.previous ?? 0), 0) });
  }
  if (Math.abs(now.gap) >= 0.5 || Math.abs(before.gap) >= 0.5) {
    const saved = savedLine(now.gap);
    lines.push({ key: saved.key, label: saved.label, note: saved.note, value: now.gap, previous: before.gap });
  }
  const summary = (period: PeriodChanges): PeriodSummary => ({ start: period.start, end: period.end, total: period.total, moved: period.moved });
  const seen = new Set<string>();
  const pending = [...now.pending, ...before.pending].filter(item => { const key = `${item.fromId}|${item.toId}|${item.date}`; if (seen.has(key)) return false; seen.add(key); return true; });
  return { current: summary(now), previous: summary(before), lines, pending };
}

type Convert = (value: number, date: string) => number;
const upDown = (up: number, down: number) => [up ? `+${money(up)} up` : "", down ? `\u2212${money(-down)} down` : ""].filter(Boolean).join(", ");
const savedLine = (gap: number): ChangeLine => ({ key: "saved", label: "Saved totals", value: gap, note: "difference from net worth totals saved without account detail" });

/** How many of the movers (sorted biggest first) to name: at least MIN_NAMED, then more until the rest are under MAX_OTHERS_SHARE of all movement. A lone leftover is named too. */
function namedCount(weights: number[]) {
  const gross = weights.reduce((sum, value) => sum + value, 0);
  let count = Math.min(MIN_NAMED, weights.length);
  let others = weights.slice(count).reduce((sum, value) => sum + value, 0);
  while (count < weights.length && others >= gross * MAX_OTHERS_SHARE) others -= weights[count++];
  return weights.length - count === 1 ? weights.length : count;
}

/** Every account's change over one window, transfers left out, sorted biggest first and not yet grouped. */
function periodChanges(data: TrackerData, range: RangeKey | DateWindow, convert: Convert): PeriodChanges | null {
  const series = buildNetWorthSeries(data.accountSnapshots ?? [], data.snapshots ?? []);
  if (!series.length) return null;
  const window = typeof range === "string" ? rangeWindow(range, series[series.length - 1].date) : range;
  const points = sliceWindow(series, window);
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

  const days = (a: string, b: string) => Math.abs(parseIso(a).getTime() - parseIso(b).getTime()) / 86_400_000;
  const steps: { id: string; date: string; value: number; used?: boolean }[] = [];
  for (const [id, list] of byId) {
    let previous = 0;
    for (const row of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
      if (row.date > start) steps.push({ id, date: row.date, value: row.balance - previous });
      previous = row.balance;
    }
  }
  const moved = new Map<string, number>();
  const move = (fromId: string, toId: string, amount: number, date: string) => {
    const value = convert(amount, date);
    moved.set(fromId, (moved.get(fromId) ?? 0) - value);
    moved.set(toId, (moved.get(toId) ?? 0) + value);
  };
  let recorded = 0;
  for (const transfer of data.transfers ?? []) {
    const amount = safeNumber(transfer?.amount);
    if (transfer?.ignored || !(amount > 0) || !(transfer.date > start && transfer.date <= anchor) || !byId.has(transfer.fromId) || !byId.has(transfer.toId)) continue;
    move(transfer.fromId, transfer.toId, amount, transfer.date);
    recorded += 1;
    for (const step of steps) if (step.date === transfer.date) step.value += step.id === transfer.fromId ? amount : step.id === transfer.toId ? -amount : 0;
  }
  let detected = 0;
  const falls = steps.filter(step => step.value <= -TRANSFER_MIN).sort((a, b) => a.value - b.value);
  for (const fall of falls) {
    const match = steps.filter(rise => !rise.used && rise.id !== fall.id && rise.value >= TRANSFER_MIN && days(rise.date, fall.date) <= TRANSFER_DAYS && Math.abs(rise.value + fall.value) <= TRANSFER_TOLERANCE * -fall.value)
      .sort((a, b) => Math.abs(a.value + fall.value) - Math.abs(b.value + fall.value))[0];
    if (!match) continue;
    match.used = true;
    fall.used = true;
    move(fall.id, match.id, Math.min(match.value, -fall.value), match.date);
    detected += 1;
  }
  const declined = new Set((data.transfers ?? []).filter(transfer => transfer?.ignored).map(transfer => `${transfer.fromId}|${transfer.toId}|${transfer.date}`));
  const pending: PendingTransfer[] = [];
  for (const fall of falls) {
    if (fall.used) continue;
    const match = steps.filter(rise => !rise.used && rise.id !== fall.id && rise.value >= TRANSFER_MIN && rise.date === fall.date && Math.abs(rise.value + fall.value) <= TRANSFER_ASK * -fall.value && !declined.has(`${fall.id}|${rise.id}|${fall.date}`))
      .sort((a, b) => Math.abs(a.value + fall.value) - Math.abs(b.value + fall.value))[0];
    if (!match) continue;
    match.used = true;
    fall.used = true;
    pending.push({ fromId: fall.id, toId: match.id, fromName: names.get(fall.id) ?? "Removed account", toName: names.get(match.id) ?? "Removed account", date: fall.date, out: -fall.value, in: match.value });
  }

  const changes: ChangeLine[] = [];
  for (const [id, list] of byId) {
    const raw = balanceOn(list, start);
    const after = convert(balanceOn(list, anchor) ?? 0, anchor);
    const shift = moved.get(id) ?? 0;
    const value = (raw === null ? after : after - convert(raw, start)) - shift;
    if (Math.abs(value) < 0.5) continue;
    const isDebt = debts.has(id) || !names.has(id) && after <= 0 && (raw ?? 0) <= 0;
    const notes = [raw === null ? "newly tracked" : "", isDebt ? value > 0 ? "debt paid down" : "debt grew" : "", Math.abs(shift) >= 0.5 ? `excludes ${money(Math.abs(shift))} ${isDebt ? shift > 0 ? "paid from accounts" : "moved out" : shift > 0 ? "moved in" : "moved out"}` : ""].filter(Boolean);
    changes.push({ key: `account:${id}`, label: names.get(id) ?? (isDebt ? "Removed debt" : "Removed account"), value, note: notes.join(" \u00b7 ") || undefined });
  }
  changes.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

  const total = convert(points[points.length - 1].value, anchor) - convert(points[0].value, start);
  const gap = total - changes.reduce((sum, line) => sum + line.value, 0);
  const movedTotal = [...moved.values()].reduce((sum, value) => sum + Math.max(0, value), 0);
  return { start, end: anchor, total, changes, gap, moved: movedTotal, recorded, detected, pending, present: new Set(byId.keys()) };
}