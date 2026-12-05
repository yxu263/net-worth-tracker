import type { AccountSnapshot, Snapshot } from "./types";
import { isoDate, parseIso } from "./date";

export type NetWorthPoint = { date: string; value: number };
/** Fixed spans ending on the latest record, a calendar year (`y2025`), or a custom From–To window. */
export type RangeKey = "mtd" | "30d" | "90d" | "180d" | "ytd" | "1y" | "3y" | "5y" | "all" | "custom" | `y${number}`;
/** Inclusive dates a chart covers; a null start means from the first record. */
export type DateWindow = { start: string | null; end: string };
export type CustomRange = { from: string; to: string };

export const rangeOptions: { key: RangeKey; label: string }[] = [
  { key: "mtd", label: "This month" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "180d", label: "180 days" },
  { key: "ytd", label: "Year to date" },
  { key: "1y", label: "1 year" },
  { key: "3y", label: "3 years" },
  { key: "5y", label: "5 years" },
  { key: "all", label: "All time" }
];

const isIsoDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const numeric = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * Each account snapshot only records the days that account changed, so a running
 * balance per account is carried forward to value every date on the timeline.
 */
export function buildNetWorthSeries(accountSnapshots: AccountSnapshot[], snapshots: Snapshot[] = []): NetWorthPoint[] {
  const rows = (Array.isArray(accountSnapshots) ? accountSnapshots : []).filter(row => row && isIsoDate(row.date) && typeof row.accountId === "string");
  const saved = new Map((Array.isArray(snapshots) ? snapshots : []).filter(row => row && isIsoDate(row.date)).map(row => [row.date, numeric(row.netWorth)]));
  if (!rows.length) return [...saved.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ date, value }));

  const byDate = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const bucket = byDate.get(row.date) ?? new Map<string, number>();
    bucket.set(row.accountId, numeric(row.balance));
    byDate.set(row.date, bucket);
  }

  const running = new Map<string, number>();
  let total = 0;
  return [...byDate.keys()].sort().map(date => {
    for (const [accountId, value] of byDate.get(date)!) {
      total += value - (running.get(accountId) ?? 0);
      running.set(accountId, value);
    }
    return { date, value: saved.get(date) ?? total };
  });
}

function shiftDate(date: string, mutate: (value: Date) => void) {
  const parsed = parseIso(date);
  mutate(parsed);
  return isoDate(parsed);
}

export function rangeStartDate(range: RangeKey, anchor: string): string | null {
  switch (range) {
    case "mtd": return `${anchor.slice(0, 7)}-01`;
    case "30d": return shiftDate(anchor, value => value.setDate(value.getDate() - 29));
    case "90d": return shiftDate(anchor, value => value.setDate(value.getDate() - 89));
    case "180d": return shiftDate(anchor, value => value.setDate(value.getDate() - 179));
    case "ytd": return `${anchor.slice(0, 4)}-01-01`;
    case "1y": return shiftDate(anchor, value => value.setFullYear(value.getFullYear() - 1));
    case "3y": return shiftDate(anchor, value => value.setFullYear(value.getFullYear() - 3));
    case "5y": return shiftDate(anchor, value => value.setFullYear(value.getFullYear() - 5));
    default: return null;
  }
}

export function downsample(series: NetWorthPoint[], max = 720): NetWorthPoint[] {
  if (series.length <= max) return series;
  const step = (series.length - 1) / (max - 1);
  const picked: NetWorthPoint[] = [];
  for (let index = 0; index < max; index += 1) picked.push(series[Math.round(index * step)]);
  picked[picked.length - 1] = series[series.length - 1];
  return picked;
}

const isYear = (range: string) => /^y\d{4}$/.test(range);
export const isRangeKey = (value: unknown): value is RangeKey => typeof value === "string" && (value === "custom" || isYear(value) || rangeOptions.some(option => option.key === value));

/** Past calendar years that have history, newest first; the current year is covered by Year to date. */
export function yearOptions(firstDate: string | undefined, lastDate: string | undefined): { key: RangeKey; label: string }[] {
  if (!firstDate || !lastDate) return [];
  const years: { key: RangeKey; label: string }[] = [];
  for (let year = Number(lastDate.slice(0, 4)) - 1; year >= Number(firstDate.slice(0, 4)); year -= 1) years.push({ key: `y${year}`, label: String(year) });
  return years;
}

const minDate = (a: string, b: string) => (a < b ? a : b);
const dayCount = (a: string, b: string) => Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
const addDays = (date: string, days: number) => shiftDate(date, value => value.setDate(value.getDate() + days));
/** Moves a date by whole months, keeping the day of month but never spilling into the next month. */
function addMonths(date: string, months: number) {
  const parsed = parseIso(date);
  const day = parsed.getDate();
  parsed.setDate(1);
  parsed.setMonth(parsed.getMonth() + months);
  parsed.setDate(Math.min(day, new Date(parsed.getFullYear(), parsed.getMonth() + 1, 0).getDate()));
  return isoDate(parsed);
}

/** The dates a range covers, given the latest record. Calendar years and custom windows can end in the past. */
export function rangeWindow(range: RangeKey, lastDate: string, custom?: CustomRange | null): DateWindow {
  if (isYear(range)) {
    const year = range.slice(1);
    return { start: `${year}-01-01`, end: minDate(`${year}-12-31`, lastDate) };
  }
  if (range === "custom") {
    const [from, to] = [custom?.from ?? "", custom?.to ?? ""].sort();
    if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) return { start: from, end: minDate(to, lastDate) };
    return { start: null, end: lastDate };
  }
  return { start: rangeStartDate(range, lastDate), end: lastDate };
}

/**
 * The period to compare against. Year to date, a calendar year and 1/3/5 years shift back by
 * whole years (so Year to date compares with the same days last year), This month with the same
 * days last month, and day spans and custom windows with the equal-length period just before.
 */
export function previousWindow(range: RangeKey, window: DateWindow): DateWindow | null {
  const { start, end } = window;
  if (!start || start >= end) return null;
  const years = range === "ytd" || range === "1y" || isYear(range) ? 1 : range === "3y" ? 3 : range === "5y" ? 5 : 0;
  if (years) return { start: addMonths(start, -12 * years), end: addMonths(end, -12 * years) };
  if (range === "mtd") return { start: addMonths(start, -1), end: addMonths(end, -1) };
  return { start: addDays(start, -dayCount(start, end)), end: start };
}

/** Adds a point on `date` carrying the balance from the last earlier record, unless one exists or nothing precedes it. */
function withCarry(series: NetWorthPoint[], date: string | null): NetWorthPoint[] {
  if (!date || !series.length || series.some(point => point.date === date)) return series;
  const index = series.findIndex(point => point.date > date);
  if (index <= 0) return series;
  return [...series.slice(0, index), { date, value: series[index - 1].value }, ...series.slice(index)];
}

/**
 * Adds points on the window's start and end dates carrying the balance from the last earlier
 * record, so a 90-day view always spans the full 90 days and a past year ends on Dec 31. Apply
 * before converting to today's dollars so the carried balances are valued on those dates.
 */
export function withWindowEdges(series: NetWorthPoint[], window: DateWindow | null): NetWorthPoint[] {
  if (!window) return series;
  return withCarry(withCarry(series, window.start), window.end);
}

/** Back-compat helper: start-date carry for a range ending on the latest record. */
export function withRangeStart(series: NetWorthPoint[], range: RangeKey): NetWorthPoint[] {
  if (!series.length) return series;
  return withWindowEdges(series, rangeWindow(range, series[series.length - 1].date));
}

/** Points inside the window, starting and ending on its edges when surrounding history exists. */
export function sliceWindow(series: NetWorthPoint[], window: DateWindow): NetWorthPoint[] {
  if (!series.length) return series;
  const filled = withWindowEdges(series, window);
  const inside = filled.filter(point => (!window.start || point.date >= window.start) && point.date <= window.end);
  if (inside.length > 1) return downsample(inside);
  // A window that ends on the latest record still shows the last step, like before.
  return window.end >= series[series.length - 1].date ? downsample(filled.slice(-2)) : inside;
}

/** Points inside a range ending on the latest record. */
export function sliceSeries(series: NetWorthPoint[], range: RangeKey, custom?: CustomRange | null): NetWorthPoint[] {
  if (!series.length) return series;
  return sliceWindow(series, rangeWindow(range, series[series.length - 1].date, custom));
}
/** Short names for the two compared periods: the years for a calendar year, otherwise relative names. */
export function periodLabels(range: RangeKey, previous: DateWindow | null): { current: string; previous: string } {
  if (isYear(range) && previous?.start) return { current: range.slice(1), previous: previous.start.slice(0, 4) };
  if (range === "ytd") return { current: "This year", previous: "Last year" };
  if (range === "mtd") return { current: "This month", previous: "Last month" };
  return { current: "This period", previous: "Previous" };
}
