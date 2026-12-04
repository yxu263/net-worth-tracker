import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { Holding } from "@/lib/types";
import { money } from "@/lib/values";
import { HelpButton, HelpText } from "@/components/help";

export function Metric({ label, value, color }: { label: string; value: string; color: string }) { return <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-sm text-[#718096]"><i className="h-2 w-2 rounded-full" style={{ background: color }} />{label}</span><strong>{value}</strong></div>; }
/** Unrealized gain as "+$1,234 (+5.2%)", green for a gain and red for a loss; a dash when there is no cost to compare. */
export function GainText({ gain, percent, className = "" }: { gain: number; percent: number | null; className?: string }) {
  if (percent === null) return <span className={`text-[#a0aab5] ${className}`} title="No cost basis entered">&mdash;</span>;
  const flat = Math.abs(gain) < 0.5;
  const color = flat ? "#718096" : gain > 0 ? "#2f8d68" : "#b95d57";
  const sign = flat ? "" : gain > 0 ? "+" : "\u2212";
  return <span className={className} style={{ color }}>{sign}{money(Math.abs(gain))} <span className="text-xs">({sign}{Math.abs(percent).toFixed(1)}%)</span></span>;
}
/** Renders a holding's one-day move; stays blank until a real quote with a prior close arrives. */
export function ChangeBadge({ percent }: { percent?: number }) {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return <span className="text-xs text-[#a0aab5]">&mdash;</span>;
  const flat = Math.abs(percent) < 0.005;
  const color = flat ? "#718096" : percent > 0 ? "#2f8d68" : "#b95d57";
  return <span className="text-xs font-medium" style={{ color }} title="Change from the prior trading day's close">{flat ? "" : percent > 0 ? "+" : ""}{percent.toFixed(2)}%</span>;
}
/** Shows whether a price is a live quote or a settled close, with the exact moment on hover. */
export function PriceBasisTag({ basis, asOf, asOfTime }: { basis?: Holding["priceBasis"]; asOf: string; asOfTime?: string }) {
  if (asOf === "manual") return <span>manual</span>;
  const when = asOfTime ? new Date(asOfTime).toLocaleString() : asOf;
  if (basis === "live") return <span title={`Live quote at ${when}`} className="inline-flex items-center gap-1 rounded-full bg-[#e6f5ee] px-2 py-0.5 font-medium text-[#2f7d5b]"><span className="h-1.5 w-1.5 rounded-full bg-[#3aa06e]" />Live</span>;
  const label = basis === "todayClose" ? "Close" : basis === "previousClose" ? "Prev close" : "Close";
  return <span title={`${label} recorded ${when}`}>{label} · {asOf}</span>;
}
export function Row({ title, subtitle, value, edit, trash, select, selected, note }: { title: string; subtitle: string; value: string; edit: () => void; trash: () => void; select?: () => void; selected?: boolean; note?: React.ReactNode }) { const heading = <div className="text-left"><p className={`font-medium ${selected ? "text-[#1d9bc4]" : ""}`}>{title}</p><p className="text-xs text-[#718096]">{subtitle}</p>{note && <p className="text-xs">{note}</p>}</div>; return <div className="flex items-center justify-between py-4">{select ? <button onClick={select} aria-pressed={selected} title={`Show ${title} history`} className="-mx-2 rounded-lg px-2 py-1 hover:bg-[#f2f7fa]">{heading}</button> : heading}<div className="flex items-center gap-4"><strong>{value}</strong><button onClick={edit} className="text-xs text-[#3b7fbd]">Edit</button><button onClick={trash} className="text-[#b95d57]"><Trash2 size={15} /></button></div></div>; }
export function ListCard({ title, icon, add, children }: { title: string; icon: React.ReactNode; add: () => void; children: React.ReactNode }) { return <section className="card p-6"><div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold">{icon}{title}</h2><button onClick={add} className="rounded-lg bg-[#17212b] p-2 text-white"><Plus size={16} /></button></div>{children}</section>; }
export function Modal({ title, close, children, wide = false }: { title: string; close: () => void; children: React.ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const onClose = useRef(close);
  const [hasForm, setHasForm] = useState(false);
  onClose.current = close;
  // Pull focus off whatever opened the dialog so Escape and Enter act on the dialog, not that button.
  useEffect(() => {
    const form = panel.current?.querySelector("form");
    const first = form?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select, textarea");
    (first ?? panel.current)?.focus();
    setHasForm(!!form);
  }, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape") { event.preventDefault(); onClose.current(); return; }
      if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement) return;
      if (target instanceof HTMLButtonElement && panel.current?.contains(target)) return;
      const form = panel.current?.querySelector("form");
      if (!form) return;
      event.preventDefault();
      form.requestSubmit();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return <div className="fixed inset-0 z-10 flex items-center justify-center bg-[#17212b]/40 p-5"><div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`card max-h-[calc(100dvh-2.5rem)] w-full overflow-y-auto overscroll-contain ${wide ? "max-w-2xl" : "max-w-md"} p-6 outline-none`}><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-semibold capitalize">{title}</h2><button type="button" aria-label="Close" onClick={close}><X size={20} /></button></div>{children}{hasForm && <p className="mt-4 text-center text-[11px] text-[#a0aab5]">Enter to save &middot; Esc to cancel</p>}</div></div>;
}
export const inputClass = "w-full rounded-lg border border-[#dfe5e9] px-3 py-2 outline-none focus:border-[#3b7fbd]";
export const compactInput = "w-full min-w-0 rounded-lg border border-[#dfe5e9] px-2 py-1.5 outline-none focus:border-[#3b7fbd]";
/** Label beside its control on wider screens, stacked above it on a phone. */
export function FormRow({ label, id: controlId, help, children }: { label: string; id?: string; help?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className="mb-3 text-sm">
    <div className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <div className="flex items-center gap-1.5 text-[#718096]"><label htmlFor={controlId}>{label}</label>{help && <HelpButton open={open} toggle={() => setOpen(value => !value)} topic={label} />}</div>
      <div className="min-w-0">{children}</div>
    </div>
    {help && open && <HelpText>{help}</HelpText>}
  </div>;
}
/** A bordered group with its title on the left and actions plus an optional "?" at the top right. */
export function FormSection({ title, help, action, children }: { title: string; help?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className="mb-4 rounded-lg border border-[#e7ebef] p-3">
    <div className="mb-2 flex items-center justify-between gap-2"><p className="text-xs font-medium uppercase tracking-wide text-[#718096]">{title}</p><div className="flex items-center gap-3">{action}{help && <HelpButton open={open} toggle={() => setOpen(value => !value)} topic={title} />}</div></div>
    {help && open && <div className="-mt-1 mb-3"><HelpText>{help}</HelpText></div>}
    {children}
  </div>;
}
export const Field = ({ label, name, defaultValue, type = "text", help, required = true, min, placeholder }: { label: string; name: string; defaultValue?: string | number; type?: string; help?: React.ReactNode; required?: boolean; min?: string; placeholder?: string }) => <FormRow label={label} id={`field-${name}`} help={help}><input id={`field-${name}`} name={name} type={type} defaultValue={defaultValue} required={required} min={min} placeholder={placeholder} step={type === "number" ? "any" : undefined} className={inputClass} /></FormRow>;
export function FormActions() { return <div className="flex justify-end gap-2"><button type="submit" className="rounded-lg bg-[#17212b] px-4 py-2 text-sm text-white">Save</button></div>; }
