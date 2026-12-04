import { useMemo, useState } from "react";
import { cashOutTax, DEFAULT_TAX_RATES, type TaxRates } from "@/lib/tax";
import type { TrackerData } from "@/lib/types";
import { money, safeNumber } from "@/lib/values";
import { HelpButton, HelpText } from "@/components/help";

/** Estimated tax if every account were sold and withdrawn today, and the net worth left after it. */
export function CashOutTaxPanel({ data, netWorth, setRates }: { data: TrackerData; netWorth: number; setRates: (rates: TaxRates) => void }) {
  const rates: TaxRates = { income: safeNumber(data.taxRates?.income, DEFAULT_TAX_RATES.income), capitalGains: safeNumber(data.taxRates?.capitalGains, DEFAULT_TAX_RATES.capitalGains) };
  const tax = useMemo(() => cashOutTax(data, rates), [data, rates.income, rates.capitalGains]); // eslint-disable-line react-hooks/exhaustive-deps
  const [help, setHelp] = useState(false);
  if (tax.pretaxBalance <= 0 && tax.gain <= 0 && tax.unknown === 0) return null;
  const rateInput = (key: keyof TaxRates, label: string) => <label className="flex items-center gap-1"><span>{label}</span><input aria-label={`${label} tax rate (%)`} type="number" step="1" min="0" max="60" defaultValue={rates[key]} key={rates[key]} onBlur={event => { const value = Number(event.target.value); if (Number.isFinite(value)) setRates({ ...rates, [key]: value }); }} onKeyDown={event => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} className="w-12 rounded border border-[#dfe5e9] px-1 py-0.5 text-right" />%</label>;
  return <div className="mt-5 border-t border-[#eef1f4] pt-4 text-sm">
    <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 whitespace-nowrap text-[#718096]">Tax if cashed out<HelpButton open={help} toggle={() => setHelp(value => !value)} topic="Tax if cashed out" /></span><span className="font-semibold text-[#b95d57]">{money(tax.total)}</span></div>
    <div className="mt-1 flex items-center justify-between gap-2"><span className="whitespace-nowrap text-[#718096]">After-tax net worth</span><span className="font-semibold">{money(netWorth - tax.total)}</span></div>
    <p className="mt-1 text-xs text-[#718096]">{[
      tax.pretaxBalance > 0 && `${money(tax.pretaxTax)} (${rates.income}%) on ${money(tax.pretaxBalance)} pre-tax retirement`,
      tax.gain > 0 && `${money(tax.gainTax)} (${rates.capitalGains}%) on ${money(tax.gain)} taxable gain`,
      tax.unknown > 0 && `${tax.unknown} without a cost basis left out`
    ].filter(Boolean).join(" \u00b7 ")}</p>
    {help && <HelpText><span className="mb-2 flex flex-wrap gap-4">{rateInput("income", "Income")}{rateInput("capitalGains", "Capital gains")}</span>A rough estimate of the tax due if everything were sold and withdrawn today. Pre-tax retirement balances are taxed in full at the income rate; in taxable (Investment) accounts only the net unrealized gain is taxed, at the capital gains rate, and a net loss owes nothing. Roth, cash, savings and property owe nothing here. It uses flat rates, so it ignores tax brackets, the 10% early-withdrawal penalty, state tax and the home sale exclusion. Holdings without a cost basis and investment accounts entered only as a total are left out.     Set the two rates above to your own marginal rates.</HelpText>}
  </div>;
}
