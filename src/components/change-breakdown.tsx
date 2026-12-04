import { useEffect, useState } from "react";
import { parseIsoLabel } from "@/lib/format";
import type { ChangeBreakdown } from "@/lib/change-breakdown";
import { money } from "@/lib/values";
import { HelpHeading } from "@/components/help";

/** Where the net worth change over the chart's range came from, as a list of signed amounts with bars. */
export function ChangeBreakdownCard({ breakdown, real }: { breakdown: ChangeBreakdown; real: boolean }) {
  const largest = Math.max(...breakdown.lines.map(line => Math.abs(line.value)), 1);
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "\u2212" : ""}${money(Math.abs(value))}`;
  const [open, setOpen] = useState(true);
  useEffect(() => { setOpen(window.localStorage.getItem("nwt-show-changes") !== "0"); }, []);
  const toggle = () => setOpen(value => { window.localStorage.setItem("nwt-show-changes", value ? "0" : "1"); return !value; });
  return <section className="card mb-7 p-6">
    <div className={`${open ? "mb-4 " : ""}flex flex-wrap items-baseline justify-between gap-2`}>
      <HelpHeading title="What changed" help={<>The change in net worth between the first and last day of the chart&apos;s range, split by account. Each account and debt is compared on those two days and ranked by how much it moved, so large drops are listed just like large gains. The biggest movers are named and the rest are summed into <em>Other accounts</em>, with how much of that went up and down. A debt that shrank adds to net worth. Money moved between your own accounts is left out, so a transfer doesn&apos;t show as one account gaining and another losing: transfers made with <em>Move funds</em> on the Accounts tab are excluded exactly, and a drop in one account matched by an equal rise (within 1%, at least $500, up to 3 days apart) in another is treated as a transfer too. Accounts or debts first recorded inside the range count from zero and are marked <em>newly tracked</em>. If older net worth totals were saved without per-account detail, the difference shows as <em>Saved totals</em>.{real ? " Amounts are in today's dollars, like the chart." : ""}</>} />
      <p className="text-sm text-[#718096]">{parseIsoLabel(breakdown.start)} &ndash; {parseIsoLabel(breakdown.end)}:       <strong className={breakdown.total < 0 ? "text-[#b95d57]" : "text-[#2f8d68]"}>{signed(breakdown.total)}</strong>
              <button type="button" onClick={toggle} aria-expanded={open} className="ml-3 rounded-full border border-[#d8dde3] px-3 py-0.5 text-xs font-medium text-[#17212b] hover:bg-[#f0f2f4]">{open ? "Hide" : "Show"}</button></p>
    </div>
          {open && <ul className="space-y-2">{breakdown.lines.map(line => <li key={line.key} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[12rem_1fr_auto] items-center gap-3 text-sm">
      <span>{line.label}{line.note && <span className="block text-[10px] text-[#718096]">{line.note}</span>}</span>
      <span className="relative hidden h-2 rounded-full bg-[#f0f2f4] sm:block"><span className="absolute top-0 h-2 rounded-full" style={{ left: line.value < 0 ? `${50 - Math.abs(line.value) / largest * 50}%` : "50%", width: `${Math.abs(line.value) / largest * 50}%`, background: line.value < 0 ? "#ee9b8c" : "#66c9a0" }} /><span className="absolute left-1/2 top-[-2px] h-3 w-px bg-[#17212b]/30" /></span>
      <span className={`text-right tabular-nums font-medium ${line.value < 0 ? "text-[#b95d57]" : line.value > 0 ? "text-[#2f8d68]" : "text-[#718096]"}`}>{signed(line.value)}</span>
    </li>)}</ul>}
    {open && breakdown.moved >= 0.5 && <p className="mt-3 text-xs text-[#718096]">Leaves out {money(breakdown.moved)} moved between your accounts{breakdown.detected ? ` (${breakdown.detected} transfer${breakdown.detected === 1 ? "" : "s"} detected from matching balance changes)` : ""}, since moving money doesn&apos;t change net worth.</p>}
  </section>;
}
