import { useMemo, useState } from "react";
import { ArrowDownToLine, House as HouseIcon, Landmark, TrendingUp } from "lucide-react";
import { expectedBalance } from "@/lib/forecast";
import { parseIsoLabel, today } from "@/lib/format";
import { isManualAccount, STALE_DAYS, staleLimit, staleness, type Staleness } from "@/lib/stale";
import { taxLabel, type Account, type Holding, type Liability, type TrackerData } from "@/lib/types";
import { accountTotal, money, safeNumber, unrealized } from "@/lib/values";
import { ChangeBadge, GainText, ListCard, Row } from "@/components/ui";

export type AccountSort = "balance-desc" | "balance-asc" | "name-asc" | "name-desc";
export const accountSortOptions: { key: AccountSort; label: string }[] = [
  { key: "balance-desc", label: "Balance: high to low" },
  { key: "balance-asc", label: "Balance: low to high" },
  { key: "name-asc", label: "Name: A to Z" },
  { key: "name-desc", label: "Name: Z to A" }
];
/** Orders accounts by the displayed total (cash plus linked holdings) or by name. Names are coerced so legacy rows with a missing name cannot throw. */
export function sortAccounts(list: Account[], sort: AccountSort, holdings: Holding[]) {
  const nameOf = (account: Account) => typeof account?.name === "string" ? account.name : "";
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    if (sort === "name-asc") return nameOf(a).localeCompare(nameOf(b));
    if (sort === "name-desc") return nameOf(b).localeCompare(nameOf(a));
    const diff = accountTotal(a, holdings) - accountTotal(b, holdings);
    return sort === "balance-asc" ? diff : -diff;
  });
}
export function Accounts({ data, assets, open, remove, focus, focusedId, catchUp, confirm, move }: { data: TrackerData; assets: number; open: (kind: "account" | "liability" | "holding", item?: Account | Liability) => void; remove: (kind: "accounts" | "liabilities", id: string) => void; focus: (item: Account | Liability) => void; focusedId: string | null; catchUp: (liability: Liability, balance: number) => void; confirm: (kind: "accounts" | "liabilities", id: string) => void; move: () => void }) {
  const [sort, setSort] = useState<AccountSort>("balance-desc");
  /** Newest date a balance is known true: the stamped edit date, else its latest imported snapshot. */
  const liabilityDates = useMemo(() => {
    const latest = new Map<string, string>();
    for (const snapshot of data.accountSnapshots ?? []) {
      const current = latest.get(snapshot.accountId);
      if (!current || snapshot.date > current) latest.set(snapshot.accountId, snapshot.date);
    }
    return latest;
  }, [data.accountSnapshots]);
  const liabilityAsOf = (liability: Liability) => liability.balanceAsOf ?? liabilityDates.get(liability.id);
  const now = today();
  const accountStale = (account: Account) => isManualAccount(account, data.holdings) ? staleness(account, data.accountSnapshots ?? [], now, staleLimit(account)) : null;
  const debtStale = (liability: Liability) => staleness(liability, data.accountSnapshots ?? [], now, STALE_DAYS);
  const staleNames = [...data.accounts.filter(account => accountStale(account)).map(account => account.name), ...data.liabilities.filter(liability => debtStale(liability)).map(liability => liability.name)];
  const staleLine = (info: Staleness, kind: "accounts" | "liabilities", itemId: string) => <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-xs text-[#8a6417]"><span>Not updated since {parseIsoLabel(info.asOf)} ({info.days} days). Edit it, or confirm it&apos;s unchanged.</span><button onClick={() => confirm(kind, itemId)} className="rounded-lg border border-[#ecd9ad] px-2 py-1 font-medium hover:bg-[#fdf6e7]">Still correct</button></div>;
  const debts = data.liabilities.reduce((sum, liability) => sum + safeNumber(liability.balance), 0);
  const largest = [...data.holdings].sort((a, b) => safeNumber(b.quantity) * safeNumber(b.price) - safeNumber(a.quantity) * safeNumber(a.price)).slice(0, 6);
  const property = sortAccounts(data.accounts.filter(account => account.type === "property"), sort, data.holdings);
  const others = sortAccounts(data.accounts.filter(account => account.type !== "property"), sort, data.holdings);
  const propertyTotal = property.reduce((sum, account) => sum + accountTotal(account, data.holdings), 0);
  const accountRow = (a: Account) => { const linked = data.holdings.filter(holding => holding.accountId === a.id); const gain = unrealized(linked); const stale = accountStale(a); return <div key={a.id}><Row note={a.cashConfigured && gain.counted > 0 ? <><GainText gain={gain.gain} percent={gain.percent} /> <span className="text-[#718096]">unrealized</span></> : undefined} key={a.id} title={a.name} subtitle={`${a.institution}${taxLabel(a) && a.type === "retirement" ? ` · ${taxLabel(a)}` : ""} · ${money(safeNumber(a.balance))} ${a.type === "property" ? "value" : "cash"}${linked.length ? ` + ${linked.length} holding${linked.length === 1 ? "" : "s"}` : ""}`} value={money(accountTotal(a, data.holdings))} edit={() => open("account", a)} trash={() => remove("accounts", a.id)} select={() => focus(a)} selected={focusedId === a.id} />{stale && staleLine(stale, "accounts", a.id)}</div>; };
  const sortControl = <label className="flex items-center gap-2 text-xs text-[#718096]"><span>Sort</span><select aria-label="Sort accounts" value={sort} onChange={event => setSort(event.target.value as AccountSort)} className="rounded-lg border border-[#dfe5e9] px-2 py-1 text-xs">{accountSortOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select></label>;
  return <div className="space-y-5">
    {staleNames.length > 0 && <p className="rounded-lg bg-[#fdf6e7] p-3 text-sm text-[#8a6417]">{staleNames.length === 1 ? "1 balance hasn't" : `${staleNames.length} balances haven't`} been updated in a while: {staleNames.join(", ")}.</p>}
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <ListCard title="Accounts" icon={<Landmark size={18} />} add={() => open("account")}>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">{data.accounts.length > 1 ? <button onClick={move} title="Move money between accounts or pay down a debt without it counting as a gain or loss" className="rounded-lg border border-[#dfe5e9] px-2 py-1 text-xs font-medium text-[#3f4a56] hover:bg-[#f7f8fa]">Move funds</button> : <span />}{sortControl}</div>
        <div className="divide-y divide-[#eef1f4]">{others.length ? others.map(accountRow) : <p className="py-4 text-sm text-[#718096]">No accounts yet.</p>}</div>
      </ListCard>
      <div className="space-y-5">
        <ListCard title="Property" icon={<HouseIcon size={18} />} add={() => open("account")}>
          <div className="mb-1 flex justify-between text-sm"><span className="text-[#718096]">Total value</span><strong>{money(propertyTotal)}</strong></div>
          <div className="divide-y divide-[#eef1f4]">{property.length ? property.map(accountRow) : <p className="py-4 text-sm text-[#718096]">Add an account with the Property type to track a home here.</p>}</div>
        </ListCard>
        <ListCard title="Liabilities" icon={<ArrowDownToLine size={18} />} add={() => open("liability")}>
          <div className="mb-1 flex justify-between text-sm"><span className="text-[#718096]">Total owed</span><strong className="text-[#b95d57]">{money(debts)}</strong></div>
          <div className="divide-y divide-[#eef1f4]">{data.liabilities.map(l => { const asOf = liabilityAsOf(l); const projected = asOf ? expectedBalance(l, asOf, today()) : null; const catchUpShown = Boolean(projected && Math.abs(projected.balance - safeNumber(l.balance)) >= 1); const stale = catchUpShown ? null : debtStale(l); return <div key={l.id}>
            <Row title={l.name} subtitle={`${l.institution} · ${l.rate}% APR`} value={money(safeNumber(l.balance))} edit={() => open("liability", l)} trash={() => remove("liabilities", l.id)} select={() => focus(l)} selected={focusedId === l.id} />
            {stale && staleLine(stale, "liabilities", l.id)}{projected && catchUpShown && <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-xs text-[#718096]"><span>Balance is from {asOf}. After {projected.months} scheduled payment{projected.months === 1 ? "" : "s"} it should be about <strong className="text-[#3f4a56]">{money(projected.balance)}</strong>.</span><button onClick={() => catchUp(l, projected.balance)} className="rounded-lg border border-[#e7ebef] px-2 py-1 font-medium text-[#3f4a56] hover:bg-[#f7f8fa]">Apply</button></div>}
          </div>; })}</div>
        </ListCard>
        <ListCard title="Top holdings" icon={<TrendingUp size={18} />} add={() => open("holding")}>
          <p className="mb-3 text-sm text-[#718096]">By current value, with the change from the prior trading day&apos;s close.</p>
          {largest.length ? largest.map(h => { const value = safeNumber(h.quantity) * safeNumber(h.price); return <div key={h.id} className="mb-4"><div className="mb-1 flex items-baseline justify-between gap-3 text-sm"><span className="font-medium">{h.ticker}</span><span className="flex items-baseline gap-2"><ChangeBadge percent={h.changePercent} /><span>{money(value)}</span></span></div><div className="h-2 rounded-full bg-[#edf1f3]"><div className="bar h-full rounded-full" style={{ width: `${Math.min(100, value / Math.max(1, assets) * 100 * 4)}%` }} /></div></div>; }) : <p className="text-sm text-[#718096]">Add a holding to see your allocation.</p>}
        </ListCard>
      </div>
    </div>
  </div>;
}
