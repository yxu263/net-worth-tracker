import { parseIso, todayIso } from "@/lib/date";

export const priceText = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
/** Plain-English source of a quote so a stale close is never mistaken for a live price. */
export const basisLabel = (quote?: { basis?: string; asOf?: string; asOfTime?: string }) => {
  if (!quote) return "price updated";
  const clock = quote.asOfTime ? new Date(quote.asOfTime).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  if (quote.basis === "live") return `live as of ${clock || "now"}`;
  if (quote.basis === "todayClose") return `today's close (${quote.asOf})`;
  return `previous close (${quote.asOf})`;
};
/** Regular US session, used only to decide how often to poll; the server sets the real basis. */
export const marketLikelyOpen = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const read = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  if (["Sat", "Sun"].includes(read("weekday"))) return false;
  const minutes = Number(read("hour")) * 60 + Number(read("minute"));
  return Number.isFinite(minutes) && minutes >= 9 * 60 + 30 && minutes < 16 * 60;
};
export const today = () => todayIso();
export const parseIsoLabel = (date: string) => parseIso(date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
/** Trims floating-point noise from summed share counts. */
export const qty = (value: number) => Number(value.toFixed(6)).toLocaleString(undefined, { maximumFractionDigits: 6 });
export const priceAmount = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
/** "Jan 1 – Dec 31, 2025", or "Dec 4, 2025 – Mar 1, 2026" when the years differ. */
export function dateRangeLabel(start: string, end: string) {
  const day = (date: string, withYear: boolean) => parseIso(date).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
  return `${day(start, start.slice(0, 4) !== end.slice(0, 4))} \u2013 ${day(end, true)}`;
}
