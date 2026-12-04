import { Fragment, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { acceptsContributions, payoffLabel, payoffMonths } from "@/lib/forecast";
import { priceAmount, today } from "@/lib/format";
import { averageCost, editBasis, type HoldingDraft, id, shownAvg, tickerKey } from "@/lib/holdings";
import { type Account, type AccountType, accountTypes, type Holding, type Liability, returnLabel, type TrackerData } from "@/lib/types";
import { holdingValue, money, safeNumber } from "@/lib/values";
import { compactInput, Field, FormActions, FormRow, FormSection, inputClass } from "@/components/ui";

/**
 * Records an additional purchase into an existing position: shares are added and the total
 * cost basis grows by shares x price (plus any fee), so the average cost is recalculated.
 */
export function BuyMore({ ticker, shares, costBasis, defaultPrice, apply, close }: { ticker: string; shares: number; costBasis: number; defaultPrice: number; apply: (shares: number, costBasis: number) => void; close: () => void }) {
  const [bought, setBought] = useState("");
  const [price, setPrice] = useState(defaultPrice > 0 ? String(Number(defaultPrice.toFixed(4))) : "");
  const [fee, setFee] = useState("");
  const added = Number(bought);
  const unit = Number(price);
  const extra = Number(fee) || 0;
  const valid = added > 0 && unit >= 0 && Number.isFinite(added) && Number.isFinite(unit) && extra >= 0;
  const cost = valid ? added * unit + extra : 0;
  const nextShares = shares + (valid ? added : 0);
  const nextBasis = costBasis + cost;
  const before = averageCost(shares, costBasis);
  const after = averageCost(nextShares, nextBasis);
  const field = "w-full min-w-0 rounded-lg border border-[#dfe5e9] bg-white px-2 py-1.5 outline-none focus:border-[#3b7fbd]";
  const commit = () => { if (valid) apply(Number(nextShares.toFixed(8)), Number(nextBasis.toFixed(2))); };
  return <div className="rounded-lg border border-[#cfe0ee] bg-[#f5f9fc] p-3 text-sm" onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); commit(); } }}>
    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[#3b7fbd]">Buy more {ticker}</p>
    <div className="grid grid-cols-3 gap-2">
      <label className="block"><span className="mb-1 block text-[11px] text-[#718096]">Shares bought</span><input autoFocus type="number" step="any" min="0" value={bought} onChange={event => setBought(event.target.value)} className={field} /></label>
      <label className="block"><span className="mb-1 block text-[11px] text-[#718096]">Price / share</span><input type="number" step="any" min="0" value={price} onChange={event => setPrice(event.target.value)} className={field} /></label>
      <label className="block"><span className="mb-1 block text-[11px] text-[#718096]">Fee (optional)</span><input type="number" step="any" min="0" value={fee} onChange={event => setFee(event.target.value)} className={field} /></label>
    </div>
    <p className="mt-2 text-xs text-[#4a5568]">{valid
      ? <>Cost {money(cost)} · now <strong>{Number(nextShares.toFixed(6)).toLocaleString()}</strong> shares, cost basis <strong>{money(nextBasis)}</strong>, average <strong>{after === null ? "—" : priceAmount(after)}</strong>{before !== null ? <span className="text-[#718096]"> (was {priceAmount(before)})</span> : null}</>
      : <>Enter the shares bought and the price paid per share.</>}</p>
    <div className="mt-2 flex justify-end gap-2"><button type="button" onClick={close} className="rounded-lg border border-[#dfe5e9] bg-white px-3 py-1 text-xs">Cancel</button><button type="button" disabled={!valid} onClick={commit} className="rounded-lg bg-[#3b7fbd] px-3 py-1 text-xs text-white disabled:opacity-40">Add to position</button></div>
  </div>;
}
export function AccountForm({ item, data, save }: { item: Account | null; data: TrackerData; save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const linked = item ? data.holdings.filter(holding => holding.accountId === item.id) : [];
  const originalHoldingsValue = linked.reduce((sum, holding) => sum + holdingValue(holding), 0);
  const [drafts, setDrafts] = useState<HoldingDraft[]>(() => linked.map(holding => ({ id: holding.id, ticker: holding.ticker, quantity: String(safeNumber(holding.quantity)), costBasis: String(safeNumber(holding.costBasis)), isNew: false })));
  const [removed, setRemoved] = useState<string[]>([]);
  const [cash, setCash] = useState(() => String(item && !item.cashConfigured && originalHoldingsValue > 0 ? Math.max(0, safeNumber(item.balance) - originalHoldingsValue) : safeNumber(item?.balance)));
  const [type, setType] = useState<AccountType>(item?.type ?? "cash");
  const [contribution, setContribution] = useState(() => String(safeNumber(item?.monthlyContribution)));
  const [growsWithInflation, setGrowsWithInflation] = useState(() => Boolean(item?.contributionGrowth));
  // An unchanged position keeps its own price; a new or re-tickered one starts at the price the ticker has elsewhere.
  const priceOf = (draft: HoldingDraft) => {
    const original = linked.find(holding => holding.id === draft.id);
    if (original && tickerKey(original.ticker) === tickerKey(draft.ticker)) return safeNumber(original.price);
    return safeNumber(data.holdings.find(holding => tickerKey(holding.ticker) === tickerKey(draft.ticker))?.price);
  };
  const draftValue = (draft: HoldingDraft) => (Number(draft.quantity) || 0) * priceOf(draft);
  const holdingsValue = drafts.reduce((sum, draft) => sum + draftValue(draft), 0);
  const typedCash = Number(cash);
  const cashValue = Number.isFinite(typedCash) ? typedCash : 0;
  const total = cashValue + holdingsValue;
  const recorded = item ? (data.accountSnapshots ?? []).filter(snapshot => snapshot.accountId === item.id).sort((a, b) => a.date.localeCompare(b.date)).at(-1) : undefined;
  const difference = recorded ? total - safeNumber(recorded.balance) : 0;
  const matchCash = recorded ? Math.max(0, safeNumber(recorded.balance) - holdingsValue) : 0;
  const cashLabel = type === "property" ? "Property value" : type === "other" ? "Account value" : "Cash balance";
  const update = (draftId: string, patch: Partial<HoldingDraft>) => setDrafts(current => current.map(draft => draft.id === draftId ? { ...draft, ...patch } : draft));
  const drop = (draft: HoldingDraft) => { setDrafts(current => current.filter(entry => entry.id !== draft.id)); if (!draft.isNew) setRemoved(current => [...current, draft.id]); };
  const addDraft = () => setDrafts(current => [...current, { id: id(), ticker: "", quantity: "", costBasis: "", isNew: true }]);
  const [buying, setBuying] = useState<string | null>(null);
  const showHoldings = type !== "property" || drafts.length > 0;
  // Phone: ticker, shares and actions on the first line, the two cost boxes on the second.
  const columns = "sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem_2.75rem]";
  const rowGrid = `grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2 sm:items-center ${columns}`;
  const mini = "mb-0.5 block text-[10px] text-[#a0aab5] sm:hidden";
  return <form onSubmit={save}>
    <input type="hidden" name="holdingDrafts" value={JSON.stringify(drafts)} />
    <input type="hidden" name="removedHoldings" value={JSON.stringify(removed)} />
    <Field label="Account name" name="name" defaultValue={item?.name} />
    <Field label="Institution" name="institution" defaultValue={item?.institution} />
    <FormRow label="Type" id="field-type"><select id="field-type" name="type" value={type} onChange={event => setType(event.target.value as AccountType)} className={inputClass}>{accountTypes.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select></FormRow>
    {type === "retirement" && <FormRow label="Tax treatment" id="field-tax" help="Pre-tax (Traditional IRA, 401(k)): withdrawals are taxed as income, so there is no capital gain. Roth: qualified withdrawals are tax-free. Either way, keep entering what you actually paid as cost basis so gain/loss still tracks how the funds performed; retirement gains are left out of Taxable gain on the Holdings tab."><select id="field-tax" name="taxTreatment" defaultValue={item?.taxTreatment ?? "pretax"} className={inputClass}><option value="pretax">Pre-tax (Traditional IRA / 401(k))</option><option value="roth">Roth</option></select></FormRow>}
    <FormRow label={cashLabel} id="field-cash" help={`The account total is not typed in directly. It is this ${cashLabel.toLowerCase()} plus the market value of the holdings below, so each holding is counted once in net worth.`}><input id="field-cash" name="cash" type="number" step="any" required value={cash} onChange={event => setCash(event.target.value)} className={inputClass} /></FormRow>
    {recorded && recorded.date !== today() && Math.round(Math.abs(difference)) !== 0 && <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#e7ebef] px-3 py-2 text-xs">
      <span className="text-[#718096]">Last recorded {recorded.date}: <strong className="text-[#3f4a56]">{money(safeNumber(recorded.balance))}</strong> ({money(Math.abs(difference))} {difference > 0 ? "lower" : "higher"})</span>
      <button type="button" onClick={() => setCash(String(Number(matchCash.toFixed(2))))} className="shrink-0 rounded-lg border border-[#dfe5e9] px-2 py-1 text-[#3b7fbd]">Match cash</button>
    </div>}
    {showHoldings && <FormSection title={`Holdings (${drafts.length})`} help="Each row is one position in this account. Enter either the average cost per share (as Robinhood shows) or the total cost (as Schwab and Firstrade show); the other is calculated from the shares, and the total is what is saved. Use + on a row to record a new purchase: the shares are added and the average cost is recalculated. New or changed tickers are priced from Yahoo Finance when you save; a ticker already held in another account starts at that price. Expected return and asset class belong to the ticker: set them on the Holdings and Allocation tabs, and a new position inherits them. Removed rows are deleted only when you save." action={<button type="button" onClick={addDraft} className="flex items-center gap-1 text-xs font-medium text-[#3b7fbd]"><Plus size={13} />Add holding</button>}>
      {drafts.length ? <div className="space-y-2 text-sm">
        <div className={`hidden gap-2 text-[11px] uppercase text-[#a0aab5] sm:grid ${columns}`}><span>Ticker</span><span>Shares</span><span>Avg cost/sh</span><span>Total cost</span><span className="text-right">Value</span><span /></div>
        {drafts.map(draft => <Fragment key={draft.id}><div className={`${rowGrid} border-t border-[#eef1f4] pt-2 first:border-t-0 sm:border-t-0 sm:pt-0`}>
          <label className="order-1 min-w-0"><span className={mini}>Ticker</span><input aria-label="Ticker" value={draft.ticker} placeholder="VTI" autoFocus={draft.isNew} onChange={event => update(draft.id, { ticker: event.target.value.toUpperCase() })} className={`${compactInput} uppercase`} /></label>
          <label className="order-2 min-w-0"><span className={mini}>Shares</span><input aria-label={`${draft.ticker || "New holding"} shares`} type="number" step="any" min="0" value={draft.quantity} onChange={event => setDrafts(current => current.map(row => row.id === draft.id ? editBasis(row, "quantity", event.target.value) : row))} className={compactInput} /></label>
          <label className="order-4 min-w-0 sm:order-3"><span className={mini}>Avg cost / share</span><input aria-label={`${draft.ticker || "New holding"} average cost per share`} type="number" step="any" min="0" value={shownAvg(draft)} onChange={event => setDrafts(current => current.map(row => row.id === draft.id ? editBasis(row, "avg", event.target.value) : row))} className={compactInput} /></label>
          <label className="order-5 min-w-0 sm:order-4"><span className={mini}>Total cost</span><input aria-label={`${draft.ticker || "New holding"} cost basis`} type="number" step="any" min="0" value={draft.costBasis} onChange={event => setDrafts(current => current.map(row => row.id === draft.id ? editBasis(row, "total", event.target.value) : row))} className={compactInput} /></label>
          <span className="hidden text-right tabular-nums sm:order-5 sm:block">{priceOf(draft) > 0 ? money(draftValue(draft)) : <span className="text-xs text-[#a0aab5]">priced on save</span>}</span>
          <div className="order-3 flex h-[34px] items-center justify-end gap-2 sm:order-6"><button type="button" onClick={() => setBuying(current => current === draft.id ? null : draft.id)} disabled={!draft.ticker.trim()} aria-label={`Buy more ${draft.ticker || ""}`.trim()} title="Buy more: add shares and recalculate the average cost" className={`disabled:opacity-30 ${buying === draft.id ? "text-[#17212b]" : "text-[#3b7fbd]"}`}><Plus size={16} /></button><button type="button" onClick={() => drop(draft)} aria-label={`Remove ${draft.ticker || "this holding"}`} className="text-[#b95d57]"><Trash2 size={15} /></button></div>
        </div>
        {buying === draft.id && <BuyMore ticker={tickerKey(draft.ticker)} shares={Number(draft.quantity) || 0} costBasis={Number(draft.costBasis) || 0} defaultPrice={priceOf(draft)} close={() => setBuying(null)} apply={(shares, basis) => { update(draft.id, { quantity: String(shares), costBasis: String(basis), avgText: undefined, basisMode: "total" }); setBuying(null); }} />}
        </Fragment>)}
      </div> : <p className="text-sm text-[#718096]">No holdings. Add one to track shares at market prices.</p>}
    </FormSection>}
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-[#f7f8fa] px-3 py-2 text-sm">
      <span className="text-[#718096]">{money(cashValue)} {type === "property" ? "value" : "cash"}{showHoldings ? ` + ${money(holdingsValue)} holdings` : ""}</span>
      <span>Total <strong>{money(total)}</strong></span>
    </div>
    <Field label={returnLabel(type)} name="expectedAnnualReturn" type="number" defaultValue={item?.expectedAnnualReturn ?? 0} help={type === "property" ? "Forecast compounds this property's value at this rate. Enter a negative number to model a declining market." : "Cash and savings accounts compound their balance at this rate in Forecast, as does an imported total with no holdings. Holdings use their own ticker's expected return instead."} />
    {acceptsContributions({ type } as Account) && <FormSection title="Monthly contribution" help={<>Deposits are added at the end of each month in Forecast. <strong>Grows yearly</strong> steps the amount up on each anniversary. <strong>Buy with</strong> decides where the money goes; the default splits it by today&apos;s mix{drafts.length ? ` (${drafts.filter(draft => draft.ticker).map(draft => `${tickerKey(draft.ticker)} ${(holdingsValue > 0 ? draftValue(draft) / holdingsValue * 100 : 0).toFixed(0)}%`).join(", ")})` : ""}, and with no holdings it accumulates as cash at the expected return. <strong>Stop after</strong> models retiring: the balance keeps compounding but receives no new money. Blank or 0 contributes for the whole forecast.</>}>
      <FormRow label="Amount per month ($)" id="field-monthlyContribution"><input id="field-monthlyContribution" name="monthlyContribution" type="number" step="any" min="0" value={contribution} onChange={event => setContribution(event.target.value)} className={inputClass} /></FormRow>
      <FormRow label="Grows yearly" id="field-contributionGrowth"><div className="flex items-center gap-2"><input id="field-contributionGrowth" type="checkbox" name="contributionGrowth" checked={growsWithInflation} onChange={event => setGrowsWithInflation(event.target.checked)} />{growsWithInflation ? <><input aria-label="Yearly increase (%)" name="contributionGrowthRate" type="number" step="any" defaultValue={item?.contributionGrowthRate ?? 3} className="w-20 rounded-lg border border-[#dfe5e9] px-2 py-1.5 text-right" /><span className="text-[#718096]">% a year</span></> : <span className="text-[#a0aab5]">off</span>}</div></FormRow>
      <FormRow label="Buy with" id="field-contributionTarget"><select id="field-contributionTarget" name="contributionTarget" defaultValue={item?.contributionTarget ?? "pro-rata"} className={inputClass}>
        <option value="pro-rata">Split across holdings (default)</option>
        <option value="cash">Hold as cash</option>
        {drafts.filter(draft => draft.ticker.trim()).map(draft => <option key={draft.id} value={draft.id}>All into {tickerKey(draft.ticker)}</option>)}
      </select></FormRow>
      <FormRow label="Stop after (years)" id="field-contributionYears"><input id="field-contributionYears" name="contributionYears" type="number" step="1" min="0" placeholder="Never" defaultValue={item?.contributionYears ? String(item.contributionYears) : ""} className={inputClass} /></FormRow>
    </FormSection>}
    <FormActions />
  </form>;
}
export function LiabilityForm({ item, save }: { item: Liability | null; save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const payoff = item ? payoffMonths(item) : null;
  const payoffNote = payoff !== null ? `At the saved payment this loan retires in ${payoffLabel(payoff)}.` : safeNumber(item?.monthlyPayment) > 0 ? "The saved payment does not cover the monthly interest, so the balance would never fall." : "";
  return <form onSubmit={save}>
    <Field label="Liability name" name="name" defaultValue={item?.name} />
    <Field label="Institution" name="institution" defaultValue={item?.institution} />
    <Field label="Balance ($)" name="balance" type="number" defaultValue={item?.balance ?? 0} />
    <Field label="Interest rate (%)" name="rate" type="number" defaultValue={item?.rate ?? 0} />
    <Field label="Monthly P&I ($)" name="monthlyPayment" type="number" min="0" required={false} defaultValue={item?.monthlyPayment ?? 0} help="Principal and interest only. If your lender bills one amount that includes taxes and insurance, subtract the escrow part: escrow never reduces the loan balance, and including it would predict payoff years too early. Leave at 0 to hold the balance flat in Forecast." />
    <Field label="Extra principal ($/mo)" name="extraMonthly" type="number" min="0" required={false} defaultValue={item?.extraMonthly ?? 0} help="Optional. Anything you overpay each month goes straight against the balance." />
    {payoffNote && <p className={`mb-3 text-xs sm:pl-[11.75rem] ${payoff === null ? "text-[#b95d57]" : "text-[#718096]"}`}>{payoffNote}</p>}
    <FormActions />
  </form>;
}
export function HoldingForm({ item, data, save }: { item: Holding | null; data: TrackerData; save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const [basis, setBasis] = useState<{ quantity: string; costBasis: string; avgText?: string; basisMode?: "total" | "avg" }>({ quantity: String(item?.quantity ?? 0), costBasis: String(item?.costBasis ?? 0) });
  const quantity = basis.quantity;
  const costBasis = basis.costBasis;
  const [buying, setBuying] = useState(false);
  const avg = averageCost(Number(quantity) || 0, Number(costBasis) || 0);
  return <form onSubmit={save}>
    <FormRow label="Account" id="field-accountId"><select id="field-accountId" name="accountId" defaultValue={item?.accountId ?? data.accounts[0]?.id} className={inputClass}>{data.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></FormRow>
    <Field label="Ticker" name="ticker" defaultValue={item?.ticker} help="Expected annual return and asset class belong to the ticker, not to one account. Set them on the Holdings and Allocation tabs; a new position inherits whatever the symbol already uses." />
    <FormRow label="Shares" id="field-quantity"><input id="field-quantity" name="quantity" type="number" step="any" required value={quantity} onChange={event => setBasis(current => editBasis(current, "quantity", event.target.value))} className={inputClass} /></FormRow>
    <FormRow label="Avg cost / share" id="field-avgCost" help="Enter either this (as Robinhood shows) or the total cost below (as Schwab and Firstrade show); the other is calculated from the shares. The total is what is saved."><input id="field-avgCost" type="number" step="any" min="0" value={shownAvg(basis)} onChange={event => setBasis(current => editBasis(current, "avg", event.target.value))} className={inputClass} /></FormRow>
    <FormRow label="Total cost ($)" id="field-costBasis"><input id="field-costBasis" name="costBasis" type="number" step="any" required value={costBasis} onChange={event => setBasis(current => editBasis(current, "total", event.target.value))} className={inputClass} /></FormRow>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:pl-[11.75rem]">
      <span className="text-[#718096]">{avg === null ? "No shares yet" : <>Average cost <strong className="text-[#3f4a56]">{priceAmount(avg)}</strong>/share</>}</span>
      {item && !buying && <button type="button" onClick={() => setBuying(true)} className="flex items-center gap-1 font-medium text-[#3b7fbd]"><Plus size={13} />Buy more</button>}
    </div>
    {buying && item && <div className="mb-3"><BuyMore ticker={tickerKey(item.ticker)} shares={Number(quantity) || 0} costBasis={Number(costBasis) || 0} defaultPrice={safeNumber(item.price)} close={() => setBuying(false)} apply={(shares, total) => { setBasis({ quantity: String(shares), costBasis: String(total) }); setBuying(false); }} /></div>}
    <Field label="Price (optional)" name="price" type="number" defaultValue={item?.price ?? 0} help="Leave it alone if you like: the app looks up the latest Yahoo Finance price when you save, the live quote during market hours, otherwise the most recent close." />
    <FormActions />
  </form>;
}
export function TickerForm({ ticker, data, save }: { ticker: string; data: TrackerData; save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const items = data.holdings.filter(holding => tickerKey(holding.ticker) === ticker);
  const returns = new Set(items.map(item => safeNumber(item.expectedAnnualReturn)));
  // When positions disagree, start from the largest one rather than 0, so a quick save cannot silently wipe a real assumption.
  const largest = [...items].sort((a, b) => safeNumber(b.quantity) * safeNumber(b.price) - safeNumber(a.quantity) * safeNumber(a.price))[0];
  return <form onSubmit={save}>
    <input type="hidden" name="ticker" value={ticker} />
    <Field label="Expected annual return (%)" name="expectedAnnualReturn" type="number" defaultValue={safeNumber(largest?.expectedAnnualReturn)} />
    <p className="mb-4 text-xs text-[#718096]">Saving applies this rate to every {ticker} position, in all {items.length} account{items.length === 1 ? "" : "s"} listed below. Forecasts use it as an assumption only; it is not a guarantee.{returns.size > 1 ? " These positions currently carry different rates, which this will replace." : ""}</p>
    <div className="mb-4 max-h-40 overflow-y-auto rounded-lg border border-[#e7ebef] text-sm">{items.map(item => <div key={item.id} className="flex items-center justify-between border-b border-[#eef1f4] px-3 py-2 last:border-b-0"><span className="text-[#718096]">{data.accounts.find(account => account.id === item.accountId)?.name ?? "Unknown"}</span><span className="tabular-nums">{money(safeNumber(item.quantity) * safeNumber(item.price))}</span></div>)}</div>
    <FormActions />
  </form>;
}
/** Picks where money comes from and goes to. Moving to a debt pays it down. */
export function MoveFundsForm({ data, save }: { data: TrackerData; save: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const accounts = data.accounts.filter(account => account.type !== "property");
  const [fromId, setFromId] = useState(accounts[0]?.id ?? "");
  const [toId, setToId] = useState(accounts.find(account => account.id !== fromId)?.id ?? "");
  const from = data.accounts.find(account => account.id === fromId);
  const debt = data.liabilities.find(item => item.id === toId);
  return <form onSubmit={save}>
    <FormRow label="From" id="field-fromId"><select id="field-fromId" name="fromId" value={fromId} onChange={event => setFromId(event.target.value)} className={inputClass}>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</select></FormRow>
    <FormRow label="To" id="field-toId"><select id="field-toId" name="toId" value={toId} onChange={event => setToId(event.target.value)} className={inputClass}>
      <optgroup label="Accounts">{accounts.filter(account => account.id !== fromId).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</optgroup>
      {data.liabilities.length > 0 && <optgroup label="Pay down a debt">{data.liabilities.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
    </select></FormRow>
    <Field label="Amount ($)" name="amount" type="number" min="0" />
    <p className="mb-3 text-xs text-[#718096] sm:pl-[11.75rem]">Both balances are updated today{from?.cashConfigured && data.holdings.some(holding => holding.accountId === from.id) ? `; the money comes out of ${from.name}'s cash (${money(safeNumber(from.balance))})` : ""}{debt ? `; ${debt.name} has ${money(safeNumber(debt.balance))} owed` : ""}. What changed leaves the move out, since it doesn&apos;t change net worth.</p>
    <FormActions />
  </form>;
}