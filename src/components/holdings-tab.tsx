import { Fragment, useMemo, useState } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { priceText, qty } from "@/lib/format";
import { groupHoldings } from "@/lib/holdings";
import type { Holding, TrackerData } from "@/lib/types";
import { money, safeNumber, unrealized } from "@/lib/values";
import { HelpButton, HelpText } from "@/components/help";
import { ChangeBadge, GainText, PriceBasisTag } from "@/components/ui";

export function Holdings({ data, refresh, pricing, open, openTicker, remove }: { data: TrackerData; refresh: () => void; pricing: boolean; open: (item?: Holding) => void; openTicker: (ticker: string) => void; remove: (kind: "holdings", id: string) => void }) {
  const groups = useMemo(() => groupHoldings(data.holdings), [data.holdings]);
  const total = useMemo(() => unrealized(data.holdings), [data.holdings]);
  // Retirement accounts owe no capital gains tax, so only holdings outside them count toward taxable gain.
  const taxable = useMemo(() => { const sheltered = new Set((data.accounts ?? []).filter(account => account.type === "retirement").map(account => account.id)); return unrealized(data.holdings.filter(holding => !sheltered.has(holding.accountId))); }, [data.accounts, data.holdings]);
  const [help, setHelp] = useState(false);
  const lastChecked = data.lastPriceSyncAt ? new Date(data.lastPriceSyncAt).toLocaleString() : data.lastPriceSync;
  return <div className="card p-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="flex items-center gap-2 font-semibold">Manual holdings<HelpButton open={help} toggle={() => setHelp(value => !value)} topic="Manual holdings" /></h2>{lastChecked && <p className="text-xs text-[#718096]">Prices last checked {lastChecked}</p>}{help && <HelpText>Grouped by ticker, then by account. Select a ticker to set its expected return everywhere it is held. Gain is current value minus total cost, before tax; holdings with no cost entered show a dash and are left out of every gain total. Unit prices come from Yahoo Finance: the live last trade while the US market is open (refreshed hourly), that day&apos;s official close after the bell, and the previous session&apos;s close before the open or on weekends and holidays.</HelpText>}</div><div className="flex gap-2"><button onClick={refresh} disabled={pricing} className="flex items-center gap-2 rounded-lg border border-[#e7ebef] px-3 py-2 text-sm disabled:opacity-50"><RefreshCw size={15} className={pricing ? "animate-spin" : ""} /> {pricing ? "Updating..." : "Update prices"}</button><button onClick={() => open()} className="flex items-center gap-2 rounded-lg bg-[#17212b] px-3 py-2 text-sm text-white"><Plus size={15} /> Add holding</button></div></div>
    {total.counted > 0 && <div className="mb-5 rounded-lg bg-[#f7f8fa] px-4 py-3"><p className="text-xs uppercase tracking-wide text-[#718096]">Unrealized gain</p><p className="text-lg font-semibold"><GainText gain={total.gain} percent={total.percent} /></p><p className="text-xs text-[#718096]">{money(total.value)} value on {money(total.cost)} cost{total.missing > 0 ? ` \u00b7 ${total.missing} holding${total.missing === 1 ? "" : "s"} without a cost or price left out` : ""}</p>{taxable.counted !== total.counted && <p className="mt-1 text-xs text-[#718096]" title="Gain in taxable accounts only; pre-tax and Roth retirement accounts owe no capital gains tax">Taxable gain: {taxable.counted > 0 ? <GainText gain={taxable.gain} percent={taxable.percent} /> : "none"} <span>(retirement accounts excluded)</span></p>}</div>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[54rem] text-left text-sm tabular-nums">
        <thead className="text-xs uppercase text-[#718096]"><tr><th className="pb-3">Ticker / account</th><th className="pb-3 text-right">Return</th><th className="pb-3 text-right">Quantity</th><th className="pb-3 text-right">Price</th><th className="pb-3 text-right">1-day</th><th className="pb-3">Priced</th><th className="pb-3 text-right">Value</th><th className="pb-3 text-right">Gain</th><th /></tr></thead>
        <tbody>
          {groups.length === 0 && <tr><td colSpan={9} className="py-6 text-center text-sm text-[#718096]">No holdings yet. Add one to track its price automatically.</td></tr>}
          {groups.map(group => <Fragment key={group.ticker}>
            <tr className="border-t border-[#dfe5e9] bg-[#f7f8fa]/70">
              <td className="py-3"><button type="button" onClick={() => openTicker(group.ticker)} title={`Set the expected return for ${group.ticker} across all accounts`} className="font-semibold underline decoration-dotted underline-offset-4 hover:text-[#3b7fbd]">{group.ticker}</button><span className="ml-2 text-xs font-normal text-[#718096]">{group.items.length} account{group.items.length === 1 ? "" : "s"}</span></td>
              <td className="py-3 text-right"><button type="button" onClick={() => openTicker(group.ticker)} className="text-[#3b7fbd] hover:underline">{group.mixedReturn ? "mixed" : `${Number(group.expectedAnnualReturn.toFixed(2))}%`}</button></td>
              <td className="py-3 text-right">{qty(group.quantity)}</td>
              <td className="py-3 text-right">{group.mixedPrice ? <span className="text-xs text-[#718096]">mixed</span> : priceText(group.price)}</td>
              <td className="py-3 text-right"><ChangeBadge percent={group.changePercent} /></td>
              <td className="py-3 text-xs text-[#718096]"><PriceBasisTag basis={group.basis} asOf={group.pricedAt} asOfTime={group.pricedAtTime} /></td>
              <td className="py-3 text-right font-semibold">{money(group.value)}</td>
              <td className="whitespace-nowrap py-3 pl-3 text-right font-semibold">{(() => { const g = unrealized(group.items); return <GainText gain={g.gain} percent={g.percent} />; })()}</td>
              <td />
            </tr>
            {group.items.map(holding => <tr key={holding.id} className="border-t border-[#f2f4f6]">
              <td className="py-2 pl-6 text-[#718096]">{data.accounts.find(account => account.id === holding.accountId)?.name ?? "Unknown"}</td>
              <td />
              <td className="py-2 text-right text-[#4a5568]">{qty(safeNumber(holding.quantity))}</td>
              <td className="py-2 text-right text-[#4a5568]">{group.mixedPrice ? priceText(safeNumber(holding.price)) : ""}</td>
              <td /><td />
              <td className="py-2 text-right text-[#4a5568]">{money(safeNumber(holding.quantity) * safeNumber(holding.price))}</td>
              <td className="whitespace-nowrap py-2 pl-3 text-right">{(() => { const g = unrealized([holding]); return <GainText gain={g.gain} percent={g.percent} />; })()}</td>
              <td className="py-2 text-right whitespace-nowrap"><button onClick={() => open(holding)} className="mr-3 text-[#3b7fbd]">Edit</button><button onClick={() => remove("holdings", holding.id)} aria-label={`Delete ${group.ticker} in this account`} className="text-[#b95d57]"><Trash2 size={15} /></button></td>
            </tr>)}
          </Fragment>)}
        </tbody>
      </table>
    </div>
  </div>;
}
