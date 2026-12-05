import { useEffect } from "react";
import { usePref } from "@/lib/prefs";
import { dateRangeLabel, parseIsoLabel } from "@/lib/format";
import type { ChangeBreakdown, ChangeComparison, CompareLine, PendingTransfer } from "@/lib/change-breakdown";
import { money } from "@/lib/values";
import { HelpHeading } from "@/components/help";

/** Where the net worth change over the chart's range came from, as a list of signed amounts with bars. */
export function ChangeBreakdownCard({ breakdown, comparison = null, comparing = false, labels = { current: "This period", previous: "Previous" }, real, decide }: { breakdown: ChangeBreakdown; comparison?: ChangeComparison | null; comparing?: boolean; labels?: { current: string; previous: string }; real: boolean; decide: (pending: PendingTransfer, isTransfer: boolean) => void }) {
  const ask = (comparing && comparison ? comparison.pending : breakdown.pending)[0];
  const largest = Math.max(...breakdown.lines.map(line => Math.abs(line.value)), 1);
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "\u2212" : ""}${money(Math.abs(value))}`;
  const [open, setOpen] = usePref<boolean>("nwt-changes-open", false, value => typeof value === "boolean");
  useEffect(() => { window.localStorage.removeItem("nwt-show-changes"); }, []);
  const toggle = () => setOpen(!open);
  return <section className="card mb-7 p-6">
    <div className={`${open ? "mb-4 " : ""}flex flex-wrap items-baseline justify-between gap-2`}>
      <HelpHeading title="What changed" help={<>The change in net worth between the first and last day of the chart&apos;s range, split by account. Each account and debt is compared on those two days and ranked by how much it moved, so large drops are listed just like large gains. The 5 biggest movers are always named, and more are named until the rest add up to less than 10% of all movement; the rest are summed into <em>Other accounts</em>, with how much of that went up and down. A debt that shrank adds to net worth. Money moved between your own accounts is left out, so a transfer doesn&apos;t show as one account gaining and another losing: transfers made with <em>Move funds</em> on the Accounts tab are excluded exactly, and a drop in one account matched by an equal rise (within 1%, at least $500, up to 3 days apart) in another is treated as a transfer too. If the two differ by 1&ndash;3% on the same day, the card asks once whether to count it. Accounts or debts first recorded inside the range count from zero and are marked <em>newly tracked</em>. If older net worth totals were saved without per-account detail, the difference shows as <em>Saved totals</em>. With <em>Compare to previous</em> on, each account&apos;s change this period is listed next to the previous period and the difference; blue and gray match the chart&apos;s lines, and a dash means no balance in that period.{real ? " Amounts are in today's dollars, like the chart." : ""}</>} />
      <p className="text-sm text-[#718096]">{comparing && comparison ? <><span className="whitespace-nowrap">{dateRangeLabel(comparison.current.start, comparison.current.end)}</span> <span className="text-[#a0aec0]">vs</span> <span className="whitespace-nowrap">{dateRangeLabel(comparison.previous.start, comparison.previous.end)}</span></> : <>{dateRangeLabel(breakdown.start, breakdown.end)}: <strong className={breakdown.total < 0 ? "text-[#b95d57]" : "text-[#2f8d68]"}>{signed(breakdown.total)}</strong></>}
              <button type="button" onClick={toggle} aria-expanded={open} className="ml-3 rounded-full border border-[#d8dde3] px-3 py-0.5 text-xs font-medium text-[#17212b] hover:bg-[#f0f2f4]">{open ? "Hide" : "Show"}</button></p>
    </div>
    {open && comparing && comparison && <CompareTable comparison={comparison} labels={labels} />}
    {open && comparing && !comparison && <p className="mb-3 text-xs text-[#718096]">No history for the previous period, so only this period is shown.</p>}
    {open && !(comparing && comparison) && <ul className="space-y-2">{breakdown.lines.map(line => <li key={line.key} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[12rem_1fr_auto] items-center gap-3 text-sm">
      <span>{line.label}{line.note && <span className="block text-[10px] text-[#718096]">{line.note}</span>}</span>
      <span className="relative hidden h-2 rounded-full bg-[#f0f2f4] sm:block"><span className="absolute top-0 h-2 rounded-full" style={{ left: line.value < 0 ? `${50 - Math.abs(line.value) / largest * 50}%` : "50%", width: `${Math.abs(line.value) / largest * 50}%`, background: line.value < 0 ? "#ee9b8c" : "#66c9a0" }} /><span className="absolute left-1/2 top-[-2px] h-3 w-px bg-[#17212b]/30" /></span>
      <span className={`text-right tabular-nums font-medium ${line.value < 0 ? "text-[#b95d57]" : line.value > 0 ? "text-[#2f8d68]" : "text-[#718096]"}`}>{signed(line.value)}</span>
    </li>)}</ul>}
    {open && ask && <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f5f9fc] p-3 text-xs text-[#3f4a56]"><span>On {parseIsoLabel(ask.date)}, {ask.fromName} fell {money(ask.out)} and {ask.toName} rose {money(ask.in)}. Count this as a transfer?</span><span className="flex gap-2"><button type="button" onClick={() => decide(ask, true)} className="rounded-lg bg-[#17212b] px-3 py-1 font-medium text-white">Yes, transfer</button><button type="button" onClick={() => decide(ask, false)} className="rounded-lg border border-[#d8dde3] px-3 py-1 font-medium hover:bg-white">No</button></span></div>}
    {open && comparing && comparison && (comparison.current.moved >= 0.5 || comparison.previous.moved >= 0.5) && <p className="mt-3 text-xs text-[#718096]">Leaves out {money(comparison.current.moved)} moved between your accounts this period, {money(comparison.previous.moved)} previous</p>}
    {open && !(comparing && comparison) && breakdown.moved >= 0.5 && <p className="mt-3 text-xs text-[#718096]">Leaves out {money(breakdown.moved)} moved between your accounts</p>}
  </section>;
}

const CURRENT = "#1d9bc4";
const PREVIOUS = "#94a3b8";
const signedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "\u2212" : ""}${money(Math.abs(value))}`;
const tone = (value: number | null) => value === null || Math.abs(value) < 0.5 ? "text-[#718096]" : value < 0 ? "text-[#b95d57]" : "text-[#2f8d68]";
const pill = (value: number | null) => value === null || Math.abs(value) < 0.5 ? "bg-[#f1f3f5] text-[#718096]" : value < 0 ? "bg-[#fbeceb] text-[#b95d57]" : "bg-[#e8f5ef] text-[#2f8d68]";

/** Bar from the centre line: right for a gain, left for a loss, scaled to the biggest mover in either period. */
function Bar({ value, largest, color, thin = false }: { value: number | null; largest: number; color: string; thin?: boolean }) {
  const height = thin ? "h-[5px]" : "h-2";
  if (value === null || Math.abs(value) < 0.5) return <span className={`block ${height}`} />;
  // At least a few pixels wide so a small change still reads as a bar, not a dot.
  const width = `max(3px, ${Math.abs(value) / largest * 50}%)`;
  return <span className={`relative block ${height}`}><span className="absolute top-0 h-full rounded-full" style={value < 0 ? { right: "50%", width, background: color } : { left: "50%", width, background: color }} /></span>;
}

/**
 * Each account's change in this period next to the previous one. Blue and gray match the chart's
 * lines; green and red only ever mean gain and loss, and the Difference column is green when this
 * period did better.
 */
function CompareTable({ comparison, labels }: { comparison: ChangeComparison; labels: { current: string; previous: string } }) {
  const { current, previous, lines } = comparison;
  const largest = Math.max(1, ...lines.flatMap(line => [Math.abs(line.value ?? 0), Math.abs(line.previous ?? 0)]));
  const cell = (value: number | null) => <span className={`text-right tabular-nums ${tone(value)}`}>{value === null ? "\u2014" : signedMoney(value)}</span>;
  const difference = (line: Pick<CompareLine, "value" | "previous">) => line.value === null && line.previous === null ? null : (line.value ?? 0) - (line.previous ?? 0);
  const diffPill = (value: number | null, strong = false) => <span className="text-right"><span className={`inline-block rounded-md px-2 py-0.5 tabular-nums ${strong ? "font-bold" : "font-medium"} ${pill(value)}`}>{value === null ? "\u2014" : signedMoney(value)}</span></span>;
  const grid = "grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.75rem] sm:grid-cols-[minmax(8rem,12rem)_minmax(6rem,1fr)_6.5rem_6.5rem_7rem] items-center gap-x-3 sm:gap-x-4";
  const heading = (color: string, name: string, dashed = false) => <span className="flex items-center justify-end gap-1.5"><span className={`inline-block w-3 rounded-full ${dashed ? "h-[5px]" : "h-2"}`} style={{ background: color }} /><span className="truncate">{name}</span></span>;
  return <div className="text-xs sm:text-sm">
    <div className={`${grid} border-b border-[#e6eaee] pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#718096]`}>
      <span>Account</span><span className="hidden sm:block" />{heading(CURRENT, labels.current)}{heading(PREVIOUS, labels.previous, true)}<span className="text-right">Difference</span>
    </div>
    <ul>{lines.map(line => <li key={line.key} className={`${grid} relative border-b border-[#f1f3f5] py-1.5`}>
      <span className="min-w-0"><span className="block truncate font-medium text-[#17212b]">{line.label}</span>{line.note && <span className="block truncate text-[10px] text-[#718096]">{line.note}</span>}</span>
      <span className="relative hidden self-stretch sm:flex sm:flex-col sm:justify-center sm:gap-1 sm:rounded sm:bg-[#f7f9fa] sm:px-1">
        <span className="absolute inset-y-0 left-1/2 w-px bg-[#17212b]/15" />
        <Bar value={line.value} largest={largest} color={CURRENT} />
        <Bar value={line.previous} largest={largest} color={PREVIOUS} thin />
      </span>
      {cell(line.value)}{cell(line.previous)}{diffPill(difference(line))}
    </li>)}
      <li className={`${grid} mt-0.5 border-t-2 border-[#dfe5e9] pt-2.5 font-bold sm:text-base`}>
        <span>Total</span><span className="hidden sm:block" />{cell(current.total)}{cell(previous.total)}{diffPill(current.total - previous.total, true)}
      </li>
    </ul>
  </div>;
}