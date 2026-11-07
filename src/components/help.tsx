"use client";

import { useState } from "react";

/** A "?" that reveals an explanation on demand, so screens stay short by default. */
export function HelpButton({ open, toggle, topic }: { open: boolean; toggle: () => void; topic: string }) {
  return <button type="button" onClick={toggle} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} help: ${topic}`} title="What is this?" className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold leading-none ${open ? "border-[#3b7fbd] bg-[#3b7fbd] text-white" : "border-[#c9d2da] text-[#718096] hover:border-[#3b7fbd] hover:text-[#3b7fbd]"}`}>?</button>;
}

export const HelpText = ({ children }: { children: React.ReactNode }) => <div className="mt-2 rounded-lg bg-[#f2f7fa] p-3 text-xs font-normal leading-relaxed text-[#4a5568]">{children}</div>;

/** A heading with a "?" beside it whose explanation appears underneath when clicked. */
export function HelpHeading({ title, icon, help, className = "" }: { title: string; icon?: React.ReactNode; help: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return <div className={`min-w-0 ${className}`}>
    <h2 className="flex items-center gap-2 font-semibold">{icon}{title}<HelpButton open={open} toggle={() => setOpen(value => !value)} topic={title} /></h2>
    {open && <HelpText>{help}</HelpText>}
  </div>;
}
