import type { AccountSnapshot, TrackerData } from "@/lib/types";
import { accountTotal, safeNumber } from "@/lib/values";

/**
 * Folds future-dated history back onto today.
 *
 * Builds before the local-date fix stamped entries with the UTC date, so anything saved
 * after ~8pm Eastern was filed under tomorrow and drew a point in the future. Those rows
 * are really "as of now", so they are re-dated to today rather than discarded — and
 * dropped outright when today already has a genuine entry, which wins. A clock set wrong
 * once is healed the same way. No past data is touched.
 */
export function healFutureDates(data: TrackerData, today: string): { data: TrackerData; healed: number } {
  const futureAggregate = data.snapshots.filter(item => item.date > today);
  const futureAccounts = data.accountSnapshots.filter(item => item.date > today);
  if (!futureAggregate.length && !futureAccounts.length) return { data, healed: 0 };

  const snapshots = data.snapshots.filter(item => item.date <= today);
  if (!snapshots.some(item => item.date === today)) {
    // Keep the newest of the stranded entries; it reflects the most recent state.
    const newest = futureAggregate.reduce((latest, item) => item.date > latest.date ? item : latest);
    snapshots.push({ ...newest, date: today });
    snapshots.sort((a, b) => a.date.localeCompare(b.date));
  }

  const accountSnapshots = data.accountSnapshots.filter(item => item.date <= today);
  const hasToday = new Set(accountSnapshots.filter(item => item.date === today).map(item => item.accountId));
  const newestByAccount = new Map<string, AccountSnapshot>();
  for (const item of futureAccounts) {
    const current = newestByAccount.get(item.accountId);
    if (!current || item.date > current.date) newestByAccount.set(item.accountId, item);
  }
  for (const [accountId, item] of newestByAccount) {
    if (hasToday.has(accountId)) continue;
    accountSnapshots.push({ ...item, date: today });
  }
  accountSnapshots.sort((a, b) => `${a.date}-${a.accountId}`.localeCompare(`${b.date}-${b.accountId}`));

  return { data: { ...data, snapshots, accountSnapshots }, healed: futureAggregate.length + futureAccounts.length };
}
export const upsertAccountSnapshot = (snapshots: AccountSnapshot[], accountId: string, date: string, balance: number) =>
  [...snapshots.filter(snapshot => !(snapshot.accountId === accountId && snapshot.date === date)), { accountId, date, balance }]
    .sort((a, b) => `${a.date}-${a.accountId}`.localeCompare(`${b.date}-${b.accountId}`));
export const totals = (current: TrackerData) => {
  const assets = (current.accounts ?? []).reduce((sum, account) => sum + accountTotal(account, current.holdings ?? []), 0);
  const liabilities = (current.liabilities ?? []).reduce((sum, liability) => sum + safeNumber(liability.balance), 0);
  return { assets, liabilities, netWorth: assets - liabilities };
};
/** Sub-cent tolerance, so recomputing the same figures never looks like a change. */
export const sameMoney = (a: number, b: number) => Math.abs(a - b) < 0.005;
/** True when today's stored history already matches the live figures. */
export function snapshotCurrent(current: TrackerData, date: string) {
  const { assets, liabilities } = totals(current);
  const aggregate = (current.snapshots ?? []).find(item => item.date === date);
  if (!aggregate || !sameMoney(aggregate.assets, assets) || !sameMoney(aggregate.liabilities, liabilities)) return false;
  const saved = new Map((current.accountSnapshots ?? []).filter(item => item.date === date).map(item => [item.accountId, item.balance]));
  const matches = (id: string, value: number) => { const balance = saved.get(id); return balance !== undefined && sameMoney(balance, value); };
  return (current.accounts ?? []).every(account => matches(account.id, accountTotal(account, current.holdings ?? [])))
    && (current.liabilities ?? []).every(liability => matches(liability.id, -safeNumber(liability.balance)));
}
/**
 * Records `date` as an aggregate entry plus one entry per account and per debt (stored
 * negative, as imports do), at each account's displayed total (cash plus linked holdings)
 * so composed accounts keep their holdings. Idempotent by date: an existing entry for the
 * same day is replaced, never duplicated.
 */
export function withSnapshot(current: TrackerData, date: string): TrackerData {
  const { assets, liabilities, netWorth } = totals(current);
  const withAccounts = (current.accounts ?? []).reduce((all, account) => upsertAccountSnapshot(all, account.id, date, accountTotal(account, current.holdings ?? [])), current.accountSnapshots ?? []);
  return {
    ...current,
    snapshots: [...(current.snapshots ?? []).filter(item => item.date !== date), { date, assets, liabilities, netWorth }].sort((a, b) => a.date.localeCompare(b.date)),
    accountSnapshots: (current.liabilities ?? []).reduce((all, liability) => upsertAccountSnapshot(all, liability.id, date, -safeNumber(liability.balance)), withAccounts),
  };
}
