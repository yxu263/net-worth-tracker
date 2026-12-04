import { parseIsoLabel } from "@/lib/format";
import type { ChangeBreakdown } from "@/lib/change-breakdown";
import { money } from "@/lib/values";
import { HelpHeading } from "@/components/help";

/** Where the net worth change over the chart's range came from, as a list of signed amounts with bars. */
export function ChangeBreakdownCard({ breakdown, real }: { breakdown: ChangeBreakdown; real: boolean }) {
  const largest = Math.max(...breakdown.lines.map(line => Math.abs(line.value)), 1);
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "\u2212" : ""}${money(Math.abs(value))}`;
  return <section className="card mb-7 p-6">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <HelpHeading title="What changed" help={<>The change in net worth between the first and last day of the chart&apos;s range, split by where it came from. Each account and debt is compared on those two days. Investment and retirement deposits are not recorded, so they are <em>estimated</em> from each account&apos;s monthly contribution setting times the months in the range, and the rest of the change in those accounts is counted as market gains. Without contribution settings the whole change shows as Investments. Debt paid down includes interest charged, so it is the net fall in what you owe. Accounts or debts first recorded inside the range are listed as <em>Newly tracked</em> because adding them is not growth. If older net worth totals were saved without per-account detail, the difference shows as <em>Saved totals</em>.{real ? " Amounts are in today's dollars, like the chart." : ""}</>} />
      <p className="text-sm text-[#718096]">{parseIsoLabel(breakdown.start)} &ndash; {parseIsoLabel(breakdown.end)}: <strong className={breakdown.total < 0 ? "text-[#b95d57]" : "text-[#2f8d68]"}>{signed(breakdown.total)}</strong></p>
    </div>
    <ul className="space-y-2">{breakdown.lines.map(line => <li key={line.key} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[12rem_1fr_auto] items-center gap-3 text-sm">
      <span>{line.label}{line.note && <span className="block text-[10px] text-[#718096]">{line.note}</span>}</span>
      <span className="relative hidden h-2 rounded-full bg-[#f0f2f4] sm:block"><span className="absolute top-0 h-2 rounded-full" style={{ left: line.value < 0 ? `${50 - Math.abs(line.value) / largest * 50}%` : "50%", width: `${Math.abs(line.value) / largest * 50}%`, background: line.value < 0 ? "#ee9b8c" : "#66c9a0" }} /><span className="absolute left-1/2 top-[-2px] h-3 w-px bg-[#17212b]/30" /></span>
      <span className={`text-right tabular-nums font-medium ${line.value < 0 ? "text-[#b95d57]" : line.value > 0 ? "text-[#2f8d68]" : "text-[#718096]"}`}>{signed(line.value)}</span>
    </li>)}</ul>
  </section>;
}
