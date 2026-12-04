import type { Holding } from "@/lib/types";
import { safeNumber } from "@/lib/values";

/** Normalises a ticker so the same symbol groups together regardless of case or stray spacing. */
export const tickerKey = (ticker: string) => (ticker ?? "").trim().toUpperCase();
export const id = () => Math.random().toString(36).slice(2, 9);
/** One holding row as edited inside the account dialog, before it is saved. */
/** `basisMode` is which cost box was typed in last: that one stays fixed when the shares change. */
export type HoldingDraft = { id: string; ticker: string; quantity: string; costBasis: string; isNew: boolean; avgText?: string; basisMode?: "total" | "avg" };
export const roundCents = (value: number) => Math.round(value * 100) / 100;
/** Average cost per share as editable text (up to 4 decimals), blank when there are no shares. */
export const avgText = (shares: string, total: string) => { const q = Number(shares); return q > 0 ? String(Number(((Number(total) || 0) / q).toFixed(4))) : ""; };
/** Applies an edit to one of the linked shares / average cost / total cost boxes. */
export function editBasis<T extends { quantity: string; costBasis: string; avgText?: string; basisMode?: "total" | "avg" }>(row: T, field: "quantity" | "avg" | "total", value: string): T {
  if (field === "total") return { ...row, costBasis: value, avgText: undefined, basisMode: "total" };
  if (field === "avg") { const q = Number(row.quantity); const a = Number(value); return { ...row, avgText: value, basisMode: "avg", costBasis: q > 0 && Number.isFinite(a) ? String(roundCents(q * a)) : row.costBasis }; }
  const next = { ...row, quantity: value };
  const a = Number(row.avgText);
  if (row.basisMode === "avg" && row.avgText !== undefined && Number.isFinite(a) && Number(value) > 0) next.costBasis = String(roundCents(Number(value) * a));
  return next;
}
export const shownAvg = (row: { quantity: string; costBasis: string; avgText?: string; basisMode?: "total" | "avg" }) => row.basisMode === "avg" && row.avgText !== undefined ? row.avgText : avgText(row.quantity, row.costBasis);
export const parseJsonList = <T,>(value: FormDataEntryValue | null): T[] => { try { const parsed = JSON.parse(String(value ?? "[]")); return Array.isArray(parsed) ? parsed as T[] : []; } catch { return []; } };
export const priceFields = (holding?: Holding) => ({ price: safeNumber(holding?.price), priceUpdatedAt: holding?.priceUpdatedAt, priceUpdatedAtTime: holding?.priceUpdatedAtTime, priceBasis: holding?.priceBasis, previousClose: holding?.previousClose, changePercent: holding?.changePercent });
/**
 * Applies the holdings edited in the account dialog. Unchanged positions keep their price;
 * a new or re-tickered one takes the price, expected return and asset class its ticker
 * already has in another account (or 0 until priced, reported as unpriced). Rows with no ticker are ignored.
 */
export function applyHoldingEdits(holdings: Holding[], accountId: string, drafts: HoldingDraft[], removedIds: string[]): { holdings: Holding[]; unpricedTickers: string[] } {
  const removedSet = new Set(removedIds);
  const kept = holdings.filter(holding => !(holding.accountId === accountId && removedSet.has(holding.id)));
  const peerOf = (ticker: string, except?: string) => kept.find(holding => holding.id !== except && tickerKey(holding.ticker) === ticker);
  const amount = (value: string) => { const parsed = Number(value); return Number.isFinite(parsed) ? Math.max(0, parsed) : 0; };
  const valid = drafts.filter(draft => tickerKey(draft.ticker));
  const byId = new Map(valid.map(draft => [draft.id, draft]));
  const unpriced = new Set<string>();
  const inherit = (ticker: string, except?: string) => { const peer = peerOf(ticker, except); if (!(safeNumber(peer?.price) > 0)) unpriced.add(ticker); return { ...priceFields(peer), expectedAnnualReturn: safeNumber(peer?.expectedAnnualReturn), assetClass: peer?.assetClass }; };
  const updated = kept.map(holding => {
    const draft = holding.accountId === accountId ? byId.get(holding.id) : undefined;
    if (!draft) return holding;
    const ticker = tickerKey(draft.ticker);
    const sizes = { quantity: amount(draft.quantity), costBasis: amount(draft.costBasis) };
    return ticker === tickerKey(holding.ticker) ? { ...holding, ...sizes } : { ...holding, ...sizes, ticker, ...inherit(ticker, holding.id) };
  });
  const added = valid.filter(draft => draft.isNew && !kept.some(holding => holding.id === draft.id)).map(draft => {
    const ticker = tickerKey(draft.ticker);
    return { id: draft.id, accountId, ticker, quantity: amount(draft.quantity), costBasis: amount(draft.costBasis), ...inherit(ticker) };
  });
  return { holdings: [...updated, ...added], unpricedTickers: [...unpriced] };
}
/** One ticker across every account that holds it, with the ticker-level figures rolled up. */
export type HoldingGroup = { ticker: string; items: Holding[]; quantity: number; value: number; price: number; mixedPrice: boolean; expectedAnnualReturn: number; mixedReturn: boolean; changePercent?: number; pricedAt: string; basis?: Holding["priceBasis"]; pricedAtTime?: string };
export function groupHoldings(holdings: Holding[]): HoldingGroup[] {
  const map = new Map<string, Holding[]>();
  for (const holding of holdings) {
    const key = tickerKey(holding.ticker) || "(no ticker)";
    const list = map.get(key);
    if (list) list.push(holding); else map.set(key, [holding]);
  }
  return [...map.entries()].map(([ticker, items]) => {
    const prices = new Set(items.map(item => safeNumber(item.price)));
    const returns = new Set(items.map(item => safeNumber(item.expectedAnnualReturn)));
    const priced = items.map(item => item.priceUpdatedAt).filter(Boolean).sort();
    return {
      ticker, items,
      quantity: items.reduce((sum, item) => sum + safeNumber(item.quantity), 0),
      value: items.reduce((sum, item) => sum + safeNumber(item.quantity) * safeNumber(item.price), 0),
      price: [...prices][0] ?? 0, mixedPrice: prices.size > 1,
      expectedAnnualReturn: [...returns][0] ?? 0, mixedReturn: returns.size > 1,
      changePercent: items.find(item => item.changePercent !== undefined)?.changePercent,
      pricedAt: priced.length ? String(priced[priced.length - 1]) : "manual",
      basis: items.find(item => item.priceBasis !== undefined)?.priceBasis,
      pricedAtTime: items.find(item => item.priceUpdatedAtTime !== undefined)?.priceUpdatedAtTime
    };
  }).sort((a, b) => b.value - a.value || a.ticker.localeCompare(b.ticker));
}
/** Average cost per share from a total cost basis, or null when there are no shares. */
export const averageCost = (shares: number, costBasis: number) => shares > 0 ? costBasis / shares : null;
