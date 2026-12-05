import { useEffect, useMemo, useState } from "react";
import { acceptsContributions, accountModel, amortize, payoffLabel, payoffMonths, projectAccountSeries } from "@/lib/forecast";
import { simulateAssetRange } from "@/lib/monte-carlo";
import { usePref } from "@/lib/prefs";
import { tickerKey } from "@/lib/holdings";
import { deflate } from "@/lib/inflation";
import { type Account, type Liability, selfCompounding, type TrackerData } from "@/lib/types";
import { accountTotal, money, safeNumber } from "@/lib/values";
import { HelpHeading } from "@/components/help";

const HORIZONS = [1, 3, 5, 10, 15, 20, 30];

/** One forecast: asset accounts stack above the zero line, debts stack below it, sharing a horizon and axis. */
export function Forecast({ data, real, inflation, setReal, setInflation }: { data: TrackerData; real: boolean; inflation: number; setReal: (real: boolean) => void; setInflation: (rate: number) => void }) {
  const [years, setYears] = usePref<number>("nwt-forecast-years", 10, value => HORIZONS.includes(value as number));
  const accounts = useMemo(() => Array.isArray(data.accounts) ? data.accounts : [], [data.accounts]);
  const holdings = useMemo(() => Array.isArray(data.holdings) ? data.holdings : [], [data.holdings]);
  const liabilities = useMemo(() => Array.isArray(data.liabilities) ? data.liabilities : [], [data.liabilities]);
  const [pickedAccounts, setPickedAccounts] = useState<string[]>(() => accounts.map(account => account.id));
  const [pickedDebts, setPickedDebts] = useState<string[]>(() => liabilities.map(liability => liability.id));
  useEffect(() => setPickedAccounts(current => syncSelection(current, accounts.map(account => account.id))), [accounts]);
  useEffect(() => setPickedDebts(current => syncSelection(current, liabilities.map(liability => liability.id))), [liabilities]);
  const accountColor = new Map(accounts.map((account, index) => [account.id, forecastColor(index)]));
  const liabilityColor = new Map(liabilities.map((liability, index) => [liability.id, debtColor(index)]));

  const assetSeries = useMemo(() => new Map(accounts.map(account => [account.id, projectAccountSeries(account, holdings, years)])), [accounts, holdings, years]);
  const debtSchedules = useMemo(() => new Map(liabilities.map(liability => [liability.id, amortize(liability, years)])), [liabilities, years]);
  // In today's dollars every future figure is discounted at the assumed inflation rate.
  const realAt = (value: number, year: number) => real ? deflate(value, year * 12, inflation) : value;
  const assetAt = (account: Account, year: number) => realAt(safeNumber(assetSeries.get(account.id)?.[year], safeNumber(account.balance)), year);
  const debtAt = (liability: Liability, year: number) => realAt(safeNumber(debtSchedules.get(liability.id)?.balances[year], safeNumber(liability.balance)), year);
  const onAccount = (account: Account) => pickedAccounts.includes(account.id);
  const onDebt = (liability: Liability) => pickedDebts.includes(liability.id);
  // Imported totals and holdings with no expected return are projected flat, which is easy to miss.
  const flatAccounts = accounts.filter(account => onAccount(account) && (account.type === "investment" || account.type === "retirement") && (!account.cashConfigured || !holdings.some(holding => holding.accountId === account.id)) && safeNumber(account.expectedAnnualReturn) === 0 && accountTotal(account, holdings) > 0);
  const flatTickers = [...new Set(holdings.filter(holding => accounts.some(account => account.id === holding.accountId && account.cashConfigured && onAccount(account)) && safeNumber(holding.expectedAnnualReturn) === 0).map(holding => tickerKey(holding.ticker)))];

  const steps = Array.from({ length: years + 1 }, (_, year) => year);
  const assetTotal = (year: number) => accounts.filter(onAccount).reduce((sum, account) => sum + Math.max(0, assetAt(account, year)), 0);
  const debtTotal = (year: number) => liabilities.filter(onDebt).reduce((sum, liability) => sum + Math.max(0, debtAt(liability, year)), 0);
  // Market ranges: 500 seeded simulations of the selected accounts; debts stay on their fixed schedule.
  const [showRange, setShowRange] = useState(true);
  const range = useMemo(() => simulateAssetRange(accounts.filter(account => pickedAccounts.includes(account.id)).map(account => accountModel(account, holdings)), years), [accounts, holdings, years, pickedAccounts]);
  const rangeAt = (year: number) => ({ low: realAt(range[year]?.low ?? 0, year), high: realAt(range[year]?.high ?? 0, year) });
  const hasRange = range.length > 0 && range[years].high - range[years].low > 1;
  const assetMax = Math.max(...steps.map(assetTotal), ...(showRange && hasRange ? steps.map(year => rangeAt(year).high) : []), 0);
  const debtMax = Math.max(...steps.map(debtTotal), 0);
  // The zero line sits wherever the two ranges meet, so both halves share one scale.
  const span = Math.max(assetMax + debtMax, 1);
  const upperPct = assetMax > 0 ? assetMax / span * 100 : debtMax > 0 ? 0 : 100;
  const lowerPct = 100 - upperPct;
  const netAt = (year: number) => assetTotal(year) - debtTotal(year);

  const contributionNote = (account: Account) => {
    const monthly = safeNumber(account.monthlyContribution);
    if (!acceptsContributions(account) || monthly <= 0) return "\u2014";
    const growth = account.contributionGrowth ? safeNumber(account.contributionGrowthRate) : 0;
    const stop = safeNumber(account.contributionYears);
    return `${money(monthly)}/mo${growth ? ` +${growth}%/yr` : ""}${stop > 0 ? ` for ${stop} yr` : ""}`;
  };
  const totalInterest = liabilities.filter(onDebt).reduce((sum, liability) => sum + safeNumber(debtSchedules.get(liability.id)?.totalInterest), 0);
  const shortfall = liabilities.filter(liability => onDebt(liability) && debtSchedules.get(liability.id)?.interestOnlyShortfall);
  const toggleAccount = (key: string) => setPickedAccounts(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  const toggleDebt = (key: string) => setPickedDebts(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  const tickFor = (year: number) => years > 15 ? (year % 5 === 0 ? year : "") : year;

  return <section className="card p-6">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <HelpHeading title="Forecast" help={<>balances are stepped month by month. Cash and savings compound at the account return; property compounds at its expected annual appreciation, which may be negative; composed investment and retirement accounts use each linked holding&apos;s own return plus their cash. Uncomposed imported totals grow at the account return, which is 0% until you set one. Monthly contributions are added at the end of each month and, when inflation growth is on, step up on every anniversary, and default to today&apos;s holding mix treated as a fixed target allocation. A contribution can be set to stop after a chosen number of years &mdash; for retirement, say &mdash; after which the balance keeps compounding but receives no new money. Debts assume a fixed rate and a payment every month, entered as principal and interest only &mdash; escrowed tax and insurance do not reduce a balance. A debt with no payment set is simply held flat. Property and liabilities take no contributions. Adjustable rates, PMI removal, and recasts are not modelled. With <em>Today&apos;s dollars</em> on, every future figure is divided by (1 + inflation)<sup>years</sup> at the inflation rate above, so the chart shows purchasing power rather than the nominal amount. The <em>likely range</em> comes from 500 simulated markets: each month every holding or account moves randomly around its expected return, with swings typical of its asset class (US stocks about 16% a year, international 17%, real estate 10%, bonds 6%, cash none; unclassified 15%), and stocks tending to move together. The whiskers and range text show where 8 in 10 of those runs ended; debts follow their fixed schedule. It is a rough guide to uncertainty, not a prediction.</>} />
        <p className="text-sm text-[#718096]">Projected net worth at year {years}: <strong className="text-[#17212b]">{money(netAt(years))}</strong>{real ? <span className="ml-1 text-xs">in today&apos;s dollars ({money(real ? netAt(years) * Math.pow(1 + inflation / 100, years) : netAt(years))} nominal)</span> : null}</p>
        <p className="text-xs text-[#718096]">{money(assetTotal(years))} in assets &middot; {money(debtTotal(years))} still owed &middot; {money(totalInterest)} interest paid</p>
        {hasRange && <p className="text-xs text-[#718096]" title="8 in 10 of 500 simulated markets ended inside this range">Likely range at year {years}: <strong className="text-[#17212b]">{money(rangeAt(years).low - debtTotal(years))} &ndash; {money(rangeAt(years).high - debtTotal(years))}</strong> <span>(8 in 10 simulated markets)</span></p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {hasRange && <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#dfe5e9] px-3 py-2"><input type="checkbox" checked={showRange} onChange={event => setShowRange(event.target.checked)} />Range</label>}
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#dfe5e9] px-3 py-2"><input type="checkbox" checked={real} onChange={event => setReal(event.target.checked)} />Today&apos;s dollars</label>
        <label className="flex items-center gap-2"><span className="text-[#718096]">Inflation</span><input aria-label="Assumed annual inflation (%)" type="number" step="0.1" min="0" max="20" defaultValue={inflation} key={inflation} onBlur={event => setInflation(Number(event.target.value))} onKeyDown={event => { if (event.key === "Enter") setInflation(Number((event.target as HTMLInputElement).value)); }} className="w-16 rounded-lg border border-[#dfe5e9] px-2 py-2 text-right" /><span className="text-[#718096]">%</span></label>
        <label><span className="mr-2 text-[#718096]">Horizon</span><select aria-label="Forecast horizon" value={years} onChange={event => setYears(Number(event.target.value))} className="rounded-lg border border-[#dfe5e9] px-3 py-2">{HORIZONS.map(value => <option key={value} value={value}>{value} {value === 1 ? "year" : "years"}</option>)}</select></label>
      </div>
    </div>
    {pickedAccounts.length === 0 && pickedDebts.length === 0 && <p className="mb-4 rounded-lg bg-[#f7f8fa] p-3 text-sm text-[#718096]">Select at least one account or debt below to show a projection.</p>}
    {(flatAccounts.length > 0 || flatTickers.length > 0) && <p className="mb-4 rounded-lg bg-[#fdf6e7] p-3 text-sm text-[#8a6417]">Projected with 0% growth: {[...flatAccounts.map(account => account.name), ...flatTickers].join(", ")}. {flatAccounts.length ? "Set an expected return with Edit on the account" : ""}{flatAccounts.length && flatTickers.length ? "; for holdings, " : flatTickers.length ? "Set it for holdings by " : ""}{flatTickers.length ? "selecting the ticker on the Holdings tab" : ""}.</p>}
    {shortfall.length > 0 && <p className="mb-4 rounded-lg bg-[#fdecea] p-3 text-sm text-[#b95d57]">The payment on {shortfall.map(liability => liability.name).join(", ")} does not cover the first month&apos;s interest, so that balance would never fall.</p>}

    <div className="mb-1 text-[10px] uppercase tracking-wide text-[#718096]">Assets above the line, debts below</div>
    <div className="flex">
      <div className="h-72 w-24 shrink-0 pr-2 text-right text-[10px] text-[#718096]">
        <div className="flex flex-col justify-between" style={{ height: `${upperPct}%` }}><span>{assetMax > 0 ? money(assetMax) : ""}</span><span className="font-medium text-[#17212b]">$0</span></div>
        <div className="flex flex-col justify-end" style={{ height: `${lowerPct}%` }}>{debtMax > 0 && <span>-{money(debtMax)}</span>}</div>
      </div>
      <div className="flex h-72 flex-1 gap-1 border-l border-[#dfe5e9] pl-2">{steps.map(year => <div key={year} className="flex h-full flex-1 flex-col items-center" title={`Year ${year} net worth: ${money(netAt(year))}`}>
        <div className="relative flex w-full flex-col justify-end border-b border-[#17212b]/40" style={{ height: `${upperPct}%` }}>{showRange && hasRange && assetMax > 0 && year > 0 && (() => { const band = rangeAt(year); return <div className="pointer-events-none absolute left-1/2 z-10 w-2 max-w-[60%] -translate-x-1/2 border-y border-[#17212b]/60" title={`Year ${year} assets, likely ${money(band.low)} – ${money(band.high)}`} style={{ bottom: `${band.low / assetMax * 100}%`, height: `${Math.max(0, band.high - band.low) / assetMax * 100}%` }}><div className="mx-auto h-full w-px bg-[#17212b]/60" /></div>; })()}{accounts.filter(onAccount).map(account => { const value = Math.max(0, assetAt(account, year)); return <div key={account.id} className="w-full max-w-8 self-center border-b border-white/40" title={`${account.name} · year ${year}: ${money(value)}`} style={{ height: assetMax > 0 ? `${value / assetMax * 100}%` : "0%", background: accountColor.get(account.id) }} aria-label={`${account.name}, year ${year}, ${money(value)}`} />; })}</div>
        <div className="flex w-full flex-col justify-start" style={{ height: `${lowerPct}%` }}>{liabilities.filter(onDebt).map(liability => { const value = Math.max(0, debtAt(liability, year)); return <div key={liability.id} className="w-full max-w-8 self-center border-b border-white/40" title={`${liability.name} · year ${year}: ${money(value)} owed`} style={{ height: debtMax > 0 ? `${value / debtMax * 100}%` : "0%", background: liabilityColor.get(liability.id) }} aria-label={`${liability.name} owed, year ${year}, ${money(value)}`} />; })}</div>
      </div>)}</div>
    </div>
    <div className="mb-1 flex"><div className="w-24 shrink-0" /><div className="flex flex-1 gap-1 pl-2">{steps.map(year => <span key={year} className="flex-1 text-center text-[10px] text-[#718096]">{tickFor(year)}</span>)}</div></div>
    <div className="mb-5 flex"><div className="w-24 shrink-0" /><div className="flex-1 pl-2 text-center text-[10px] uppercase tracking-wide text-[#718096]">Year</div></div>

    <div className="mb-6 space-y-3">
      {accounts.length > 0 && <div>
        <p className="mb-2 text-[10px] uppercase tracking-wide text-[#718096]">Accounts</p>
        <div className="flex flex-wrap gap-2">{accounts.map(account => <label key={account.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e7ebef] px-3 py-2 text-sm"><input type="checkbox" aria-label={`Include ${account.name}`} checked={onAccount(account)} onChange={() => toggleAccount(account.id)} /><span className="h-2 w-2 rounded-full" style={{ background: accountColor.get(account.id) }} />{account.name}</label>)}</div>
      </div>}
      {liabilities.length > 0 && <div>
        <p className="mb-2 text-[10px] uppercase tracking-wide text-[#718096]">Debts</p>
        <div className="flex flex-wrap gap-2">{liabilities.map(liability => <label key={liability.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e7ebef] px-3 py-2 text-sm"><input type="checkbox" aria-label={`Include ${liability.name}`} checked={onDebt(liability)} onChange={() => toggleDebt(liability.id)} /><span className="h-2 w-2 rounded-full" style={{ background: liabilityColor.get(liability.id) }} />{liability.name}</label>)}</div>
      </div>}
    </div>

    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] table-fixed text-left text-sm tabular-nums">
        <colgroup><col className="w-[34%]" /><col className="w-[16%]" /><col className="w-[13%]" /><col className="w-[18%]" /><col className="w-[19%]" /></colgroup>
        <thead className="text-xs uppercase text-[#718096]"><tr><th className="pb-2 font-medium">Name</th><th className="pb-2 text-right font-medium">Current</th><th className="pb-2 text-right font-medium">Rate</th><th className="pb-2 text-right font-medium">Monthly</th><th className="pb-2 text-right font-medium">Year {years}</th></tr></thead>
        <tbody>
          <tr><td colSpan={5} className="border-t border-[#dfe5e9] pb-1 pt-4 text-[10px] uppercase tracking-wide text-[#718096]">Assets</td></tr>
          {accounts.length ? accounts.map(account => <tr key={account.id} className={`border-t border-[#eef1f4] ${onAccount(account) ? "" : "opacity-40"}`}>
            <td className="py-3 pr-2 font-medium"><span className="mr-2 inline-block h-2 w-2 shrink-0 rounded-full align-middle" style={{ background: accountColor.get(account.id) }} /><span className="align-middle">{account.name}</span>{!account.cashConfigured && <span className="block text-[10px] font-normal text-[#718096]">imported total</span>}</td>
            <td className="py-3 text-right">{money(accountTotal(account, holdings))}</td>
            <td className="py-3 text-right" title={account.cashConfigured && !selfCompounding.has(account.type) ? "Grows from linked holding returns" : account.type === "property" ? "Expected annual appreciation" : "Expected annual return"}>{account.cashConfigured && !selfCompounding.has(account.type) ? <span className="text-[#718096]">Holdings</span> : `${safeNumber(account.expectedAnnualReturn).toFixed(1)}%`}</td>
            <td className="py-3 text-right">{contributionNote(account)}</td>
            <td className="py-3 text-right font-semibold">{money(assetAt(account, years))}</td>
          </tr>) : <tr className="border-t border-[#eef1f4]"><td colSpan={5} className="py-3 text-[#718096]">No accounts yet.</td></tr>}
          <tr className="border-t border-[#dfe5e9] font-semibold"><td className="py-3">Total assets</td><td className="py-3 text-right">{money(assetTotal(0))}</td><td /><td /><td className="py-3 text-right">{money(assetTotal(years))}</td></tr>

          {liabilities.length > 0 && <>
            <tr><td colSpan={5} className="pb-1 pt-6 text-[10px] uppercase tracking-wide text-[#718096]">Debts</td></tr>
            {liabilities.map(liability => { const months = payoffMonths(liability); const payment = safeNumber(liability.monthlyPayment); const extra = safeNumber(liability.extraMonthly); return <tr key={liability.id} className={`border-t border-[#eef1f4] ${onDebt(liability) ? "" : "opacity-40"}`}>
              <td className="py-3 pr-2 font-medium"><span className="mr-2 inline-block h-2 w-2 shrink-0 rounded-full align-middle" style={{ background: liabilityColor.get(liability.id) }} /><span className="align-middle">{liability.name}</span></td>
              <td className="py-3 text-right">{money(safeNumber(liability.balance))}</td>
              <td className="py-3 text-right">{safeNumber(liability.rate).toFixed(2)}%</td>
              <td className="py-3 text-right">{payment > 0 ? <>{money(payment)}{extra > 0 && <span className="block text-[10px] font-normal text-[#718096]">+{money(extra)} extra</span>}</> : <span className="text-[#718096]">&mdash;</span>}</td>
              <td className="py-3 text-right font-semibold">{money(debtAt(liability, years))}{payment > 0 && <span className="block text-[10px] font-normal text-[#718096]">{months === null ? <span className="text-[#b95d57]">never repaid</span> : `clear in ${payoffLabel(months)}`}</span>}</td>
            </tr>; })}
            <tr className="border-t border-[#dfe5e9] font-semibold"><td className="py-3">Total debts</td><td className="py-3 text-right">{money(debtTotal(0))}</td><td /><td /><td className="py-3 text-right">{money(debtTotal(years))}</td></tr>
          </>}

          <tr className="border-t-2 border-[#17212b]/25 text-base font-semibold"><td className="py-3">Net worth</td><td className="py-3 text-right">{money(netAt(0))}</td><td /><td /><td className={`py-3 text-right ${netAt(years) < 0 ? "text-[#b95d57]" : "text-[#2f8d68]"}`}>{money(netAt(years))}</td></tr>
          {hasRange && <tr className="text-xs text-[#718096]"><td className="pb-3">Likely range (10&ndash;90%)</td><td /><td /><td /><td className="pb-3 text-right">{money(rangeAt(years).low - debtTotal(years))} &ndash; {money(rangeAt(years).high - debtTotal(years))}</td></tr>}
        </tbody>
      </table>
    </div>
    <p className="mt-2 text-xs text-[#718096]">Totals cover the selected rows only; unticked accounts and debts are dimmed and excluded from the chart and every total.</p>
  </section>;
}
/** Keeps a selection in sync with the current ids, adding new ones and dropping deleted ones. */
export function syncSelection(current: string[], ids: string[]) { return [...new Set([...current.filter(key => ids.includes(key)), ...ids.filter(key => !current.includes(key))])]; }
export const debtPalette = ["#b95d57", "#e08a5f", "#c97b9e", "#8a6d9e", "#d9a05b", "#a86a4a", "#e0929c", "#7d5a8c", "#c26b4f", "#9e6b7d"];
export function debtColor(index: number) { return debtPalette[index % debtPalette.length]; }
export const forecastPalette = ["#66c9a0", "#8aa9e8", "#b69ce6", "#e6b86a", "#e89a9a", "#78c8d8", "#d8ae75", "#9ad6a6", "#c9a0e0", "#e8c17a", "#7fb2e8", "#e0929c", "#84d2c4", "#b8b0e8"];
export function forecastColor(index: number) { return forecastPalette[index % forecastPalette.length]; }
