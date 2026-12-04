import { upsertAccountSnapshot } from "./snapshots";
import type { TrackerData, Transfer } from "./types";
import { accountTotal, safeNumber } from "./values";

/**
 * Moves money from one account to another account, or to a debt to pay it down. Both balances
 * change and are recorded in history on the transfer's date, and the transfer itself is kept so
 * What changed can leave it out. Money is taken from and added to an account's cash; a debt
 * payment is capped at what is owed.
 */
export function applyTransfer(data: TrackerData, transfer: Transfer): TrackerData {
  const debt = (data.liabilities ?? []).find(item => item.id === transfer.toId);
  const amount = debt ? Math.min(transfer.amount, Math.max(0, safeNumber(debt.balance))) : transfer.amount;
  if (!(amount > 0) || transfer.fromId === transfer.toId) return data;
  const accounts = data.accounts.map(account => account.id === transfer.fromId ? { ...account, balance: safeNumber(account.balance) - amount, balanceAsOf: transfer.date }
    : account.id === transfer.toId ? { ...account, balance: safeNumber(account.balance) + amount, balanceAsOf: transfer.date } : account);
  const liabilities = data.liabilities.map(item => item.id === transfer.toId ? { ...item, balance: safeNumber(item.balance) - amount, balanceAsOf: transfer.date } : item);
  let accountSnapshots = data.accountSnapshots ?? [];
  for (const account of accounts) if (account.id === transfer.fromId || account.id === transfer.toId) accountSnapshots = upsertAccountSnapshot(accountSnapshots, account.id, transfer.date, accountTotal(account, data.holdings ?? []));
  for (const item of liabilities) if (item.id === transfer.toId) accountSnapshots = upsertAccountSnapshot(accountSnapshots, item.id, transfer.date, -safeNumber(item.balance));
  return { ...data, accounts, liabilities, accountSnapshots, transfers: [...(data.transfers ?? []), { ...transfer, amount }] };
}