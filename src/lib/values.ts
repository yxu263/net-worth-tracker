import type { Account, Holding, Liability, TrackerData } from "./types";

export const safeNumber = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
export const holdingValue = (holding: Holding) => safeNumber(holding.quantity) * safeNumber(holding.price);

export type Unrealized = { cost: number; value: number; gain: number; percent: number | null; counted: number; missing: number };
/** Unrealized gain over holdings that have both a cost basis and a price; the rest are only counted as missing. */
export const unrealized = (holdings: Holding[]): Unrealized => {
  let cost = 0, value = 0, counted = 0, missing = 0;
  for (const holding of holdings) {
    const basis = safeNumber(holding.costBasis);
    if (basis > 0 && safeNumber(holding.price) > 0 && safeNumber(holding.quantity) > 0) { cost += basis; value += holdingValue(holding); counted++; } else missing++;
  }
  return { cost, value, gain: value - cost, percent: cost > 0 ? (value - cost) / cost * 100 : null, counted, missing };
};

/** Cash plus linked holdings for a composed account; the stored balance for an imported total. */
export const accountTotal = (account: Account, holdings: Holding[]) => account.cashConfigured
  ? safeNumber(account.balance) + holdings.filter(holding => holding.accountId === account.id).reduce((sum, holding) => sum + holdingValue(holding), 0)
  : safeNumber(account.balance);

export const totalAssets = (data: TrackerData) => (data.accounts ?? []).reduce((sum, account) => sum + accountTotal(account, data.holdings ?? []), 0);
export const totalDebts = (liabilities: Liability[]) => (liabilities ?? []).reduce((sum, liability) => sum + safeNumber(liability.balance), 0);
