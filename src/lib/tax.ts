import type { TrackerData } from "./types";
import { accountTotal, safeNumber, unrealized } from "./values";

export type TaxableIfCashedOut = { pretaxBalance: number; gain: number; total: number; unknown: number };

/**
 * The amount that would be taxed if everything were sold and withdrawn today. Pre-tax
 * retirement balances count in full (taxed as income). In taxable (investment) accounts only
 * the net unrealized gain counts (capital gains); a net loss counts as zero. Roth, cash, savings
 * and property add nothing. `unknown` counts taxable holdings with no cost basis or price and
 * taxable accounts entered only as a total, which cannot be included.
 */
export function taxableIfCashedOut(data: TrackerData): TaxableIfCashedOut {
  const accounts = data.accounts ?? [];
  const holdings = data.holdings ?? [];
  const pretaxBalance = accounts.filter(account => account.type === "retirement" && account.taxTreatment !== "roth")
    .reduce((sum, account) => sum + Math.max(0, accountTotal(account, holdings)), 0);
  const taxable = accounts.filter(account => account.type === "investment");
  const ids = new Set(taxable.map(account => account.id));
  const gains = unrealized(holdings.filter(holding => ids.has(holding.accountId)));
  const totals = taxable.filter(account => !account.cashConfigured && safeNumber(account.balance) > 0).length;
  const gain = Math.max(0, gains.gain);
  return { pretaxBalance, gain, total: pretaxBalance + gain, unknown: gains.missing + totals };
}