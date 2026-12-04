import type { TrackerData } from "./types";
import { accountTotal, safeNumber, unrealized } from "./values";

/** Marginal rates (%) used to estimate the tax owed if everything were sold and withdrawn today. */
export type TaxRates = { income: number; capitalGains: number };
export const DEFAULT_TAX_RATES: TaxRates = { income: 22, capitalGains: 15 };

export type CashOutTax = { pretaxBalance: number; pretaxTax: number; gain: number; gainTax: number; total: number; unknown: number };

/**
 * Pre-tax retirement balances are taxed in full as income. In taxable (investment) accounts
 * only the net unrealized gain is taxed, at the capital gains rate; a net loss owes nothing.
 * Roth, cash, savings and property owe nothing here. `unknown` counts taxable holdings with no
 * cost basis or price and taxable accounts entered as a total, which cannot be estimated.
 */
export function cashOutTax(data: TrackerData, rates: TaxRates): CashOutTax {
  const accounts = data.accounts ?? [];
  const holdings = data.holdings ?? [];
  const pretaxBalance = accounts.filter(account => account.type === "retirement" && account.taxTreatment !== "roth")
    .reduce((sum, account) => sum + Math.max(0, accountTotal(account, holdings)), 0);
  const taxable = accounts.filter(account => account.type === "investment");
  const ids = new Set(taxable.map(account => account.id));
  const gains = unrealized(holdings.filter(holding => ids.has(holding.accountId)));
  const totals = taxable.filter(account => !account.cashConfigured && safeNumber(account.balance) > 0).length;
  const pretaxTax = pretaxBalance * rates.income / 100;
  const gainTax = Math.max(0, gains.gain) * rates.capitalGains / 100;
  return { pretaxBalance, pretaxTax, gain: gains.gain, gainTax, total: pretaxTax + gainTax, unknown: gains.missing + totals };
}
