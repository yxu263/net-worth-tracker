import { parseIso } from "./date";
import type { Account, AccountSnapshot, Holding, Liability } from "./types";

export const STALE_DAYS = 30;
export const PROPERTY_STALE_DAYS = 90;

/** First date of the latest unchanged run in an item's history, i.e. when its balance last moved. Daily auto-snapshots repeat the same figure, so their dates say nothing about a manual update. */
export function lastChanged(id: string, snapshots: AccountSnapshot[]): string | undefined {
  const rows = snapshots.filter(row => row.accountId === id).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return undefined;
  let since = rows[rows.length - 1];
  for (let index = rows.length - 2; index >= 0 && Math.abs(rows[index].balance - since.balance) < 0.005; index--) since = rows[index];
  return since.date;
}

/** Only balances typed by hand go stale: a debt, or an account whose value is not driven by priced holdings. */
export const isManualAccount = (account: Account, holdings: Holding[]) => !account.cashConfigured || !holdings.some(holding => holding.accountId === account.id);

export type Staleness = { asOf: string; days: number };
/** The newer of the stamped date and the last change in history, when that is older than the limit; otherwise null. */
export function staleness(item: Account | Liability, snapshots: AccountSnapshot[], today: string, limit: number): Staleness | null {
  const asOf = [item.balanceAsOf, lastChanged(item.id, snapshots)].filter((value): value is string => Boolean(value)).sort().pop();
  if (!asOf) return null;
  const days = Math.round((parseIso(today).getTime() - parseIso(asOf).getTime()) / 86_400_000);
  return days > limit ? { asOf, days } : null;
}

export const staleLimit = (account?: Account) => account?.type === "property" ? PROPERTY_STALE_DAYS : STALE_DAYS;
