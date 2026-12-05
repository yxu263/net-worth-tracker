"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, ChevronLeft, SlidersHorizontal } from "lucide-react";
import { periodLabels, rangeOptions, sliceWindow, type CustomRange, type DateWindow, type NetWorthPoint, type RangeKey } from "@/lib/history";
import { isoDate, parseIso } from "@/lib/date";
import { dateRangeLabel } from "@/lib/format";
const HEIGHT = 260;
const PADDING = { top: 16, right: 12, bottom: 28, left: 68 };

const exact = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const rounded = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
/** Smallest decimal count that represents the step exactly in the given unit. */
const unitDecimals = (step: number, unit: number) => {
  const value = Math.abs(step) / unit;
  for (let decimals = 0; decimals <= 3; decimals += 1) if (Math.abs(Number(value.toFixed(decimals)) - value) < value * 1e-6) return decimals;
  return 4;
};

/** One unit for the whole axis, with precision driven by the tick step so labels never collapse. */
function axisFormatter(ticks: number[], step: number) {
  const peak = ticks.reduce((max, tick) => Math.max(max, Math.abs(tick)), 0);
  const unit = peak >= 1_000_000 ? 1_000_000 : peak >= 1_000 ? 1_000 : 1;
  const decimals = unit === 1 ? 0 : unitDecimals(step, unit);
  if (decimals > 2) return rounded;
  const suffix = unit === 1_000_000 ? "M" : unit === 1_000 ? "K" : "";
  return (value: number) => Math.abs(value) < 0.5 ? "$0" : `${value < 0 ? "-" : ""}$${(Math.abs(value) / unit).toFixed(decimals)}${suffix}`;
}
const shortDate = (date: string) => parseIso(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const monthYear = (date: string) => parseIso(date).toLocaleDateString("en-US", { month: "short", year: "numeric" });
const longDate = (date: string) => parseIso(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function niceTicks(min: number, max: number, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return { ticks: [min], step: 1 };
  const rawStep = (max - min) / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.abs(rawStep) || 1)));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * magnitude).find(candidate => candidate >= rawStep) ?? magnitude * 10;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step / 2; value += step) ticks.push(value);
  return { ticks: ticks.length ? ticks : [min, max], step };
}

/** What the chart shows: a range, the custom dates behind "Custom", and the compare options. */
export type ChartView = { range: RangeKey; custom: CustomRange | null; compare: boolean; asChange: boolean };

const CURRENT = "#1d9bc4";
const PREVIOUS = "#94a3b8";
const DAY = 86_400_000;
const signedRounded = (value: number) => `${value >= 0 ? "+" : "\u2212"}${rounded(Math.abs(value))}`;
/** Percent change, or nothing when the start isn't a positive balance or the result is too large to mean much. */
const pctText = (change: number, base: number) => {
  if (!(base > 0)) return "";
  const pct = (change / base) * 100;
  return Math.abs(pct) > 999 ? "" : `${pct >= 0 ? "+" : "\u2212"}${Math.abs(pct).toFixed(1)}%`;
};
/** Short money for labels at the end of the lines: $950, $23.8K, $1.25M. */
const compact = (value: number, withSign: boolean) => {
  const size = Math.abs(value);
  const body = size >= 1e6 ? `$${(size / 1e6).toFixed(2)}M` : size >= 1e3 ? `$${(size / 1e3).toFixed(1)}K` : `$${Math.round(size)}`;
  return `${value < 0 ? "\u2212" : withSign && value > 0 ? "+" : ""}${body}`;
};
const swatch = (color: string, dashed = false) => <svg width="16" height="8" aria-hidden className="shrink-0"><line x1="1" x2="15" y1="4" y2="4" stroke={color} strokeWidth={dashed ? 2 : 3} strokeDasharray={dashed ? "3 3" : undefined} strokeLinecap="round" /></svg>;

type Props = {
  series: NetWorthPoint[];
  view: ChartView;
  onViewChange: (patch: Partial<ChartView>) => void;
  window: DateWindow;
  previous: DateWindow | null;
  years?: { key: RangeKey; label: string }[];
  label?: string;
  onBack?: () => void;
  note?: string;
  /** Extra options shown in the chart's Options menu, such as Today's dollars. */
  settings?: React.ReactNode;
  goodWhenDown?: boolean;
};

export default function NetWorthChart({ series, view, onViewChange, window, previous, years = [], label = "net worth", onBack, note, settings, goodWhenDown = false }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(880);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  /**
   * A callback ref rather than an effect: with too little history the chart renders
   * an empty state that has no plot element, so a mount-only effect would find no
   * node and never observe the real chart once data arrives, leaving the axis laid
   * out for the default width.
   */
  const measureRef = useCallback((element: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!element) return;
    const apply = (measured: number) => { if (measured > 0) setWidth(Math.max(320, measured)); };
    apply(element.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => apply(entries[0]?.contentRect.width ?? 0));
    observer.observe(element);
    observerRef.current = observer;
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [menuOpen]);

  const comparing = view.compare && !!previous;
  const names = periodLabels(view.range, previous);
  const points = useMemo(() => sliceWindow(series, window), [series, window]);
  const previousPoints = useMemo(() => {
    if (!comparing || !previous) return [];
    const inside = sliceWindow(series, previous);
    return inside.length > 1 ? inside : [];
  }, [series, previous, comparing]);
  const asChange = comparing && view.asChange && previousPoints.length > 1;
  // Room on the right for the end-of-line value labels when comparing.
  const padRight = comparing ? 64 : PADDING.right;

  const geometry = useMemo(() => {
    if (points.length < 2) return null;
    const base = asChange ? points[0].value : 0;
    const previousBase = asChange ? previousPoints[0].value : 0;
    const shown = points.map(point => point.value - base);
    const previousShown = previousPoints.map(point => point.value - previousBase);
    const values = [...shown, ...previousShown, ...(asChange ? [0] : [])];
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const spread = rawMax - rawMin || Math.abs(rawMax) || 1;
    const { step } = niceTicks(rawMin - spread * 0.04, rawMax + spread * 0.04, 4);
    // Snap the y range to whole ticks so the top and bottom gridlines are labelled too.
    // Padding never pushes the axis across $0 when the data stays on one side of it.
    const min = rawMin >= 0 ? Math.max(0, Math.floor((rawMin - spread * 0.04) / step) * step) : Math.floor((rawMin - spread * 0.04) / step) * step;
    const max = rawMax <= 0 ? Math.min(0, Math.ceil((rawMax + spread * 0.04) / step) * step) : Math.ceil((rawMax + spread * 0.04) / step) * step;
    const ticks: number[] = [];
    for (let value = min; value <= max + step / 2; value += step) ticks.push(Math.abs(value) < step * 1e-9 ? 0 : value);
    const plotWidth = Math.max(1, width - PADDING.left - padRight);
    const plotHeight = HEIGHT - PADDING.top - PADDING.bottom;
    // The x axis is proportional to calendar time, so gaps in the history keep their real width.
    const times = points.map(point => parseIso(point.date).getTime());
    // When comparing, the axis covers the whole window even if history starts partway in.
    const start = comparing && window.start ? Math.min(parseIso(window.start).getTime(), times[0]) : times[0];
    const end = comparing ? Math.max(parseIso(window.end).getTime(), times[times.length - 1]) : times[times.length - 1];
    const span = Math.max(1, end - start);
    // The previous period is stretched onto this one, so both start and end line up even when
    // one is a day longer (a leap year, a 31-day month).
    const previousStart = previous?.start ? parseIso(previous.start).getTime() : 0;
    const previousSpan = previous ? Math.max(1, parseIso(previous.end).getTime() - previousStart) : 1;
    const previousTimes = previousPoints.map(point => start + ((parseIso(point.date).getTime() - previousStart) / previousSpan) * span);
    const xAt = (time: number) => PADDING.left + ((time - start) / span) * plotWidth;
    const x = (index: number) => xAt(times[index]);
    const y = (value: number) => PADDING.top + (1 - (value - min) / (max - min || 1)) * plotHeight;
    const path = (xs: number[], ys: number[]) => xs.map((time, index) => `${index === 0 ? "M" : "L"}${xAt(time).toFixed(2)},${y(ys[index]).toFixed(2)}`).join(" ");
    const floor = (asChange ? y(0) : HEIGHT - PADDING.bottom).toFixed(2);
    const fill = (xs: number[], ys: number[]) => xs.length > 1 ? `${path(xs, ys)} L${xAt(xs[xs.length - 1]).toFixed(2)},${floor} L${xAt(xs[0]).toFixed(2)},${floor} Z` : "";
    const dateTicks = [0, 0.25, 0.5, 0.75, 1].map(fraction => start + fraction * span);
    const format = axisFormatter(ticks, step);
    const tickLabel = asChange ? (value: number) => `${value > step / 1000 ? "+" : ""}${format(value)}` : format;
    return { x, xAt, y, line: path(times, shown), previousLine: previousTimes.length ? path(previousTimes, previousShown) : "", area: fill(times, shown), previousArea: fill(previousTimes, previousShown), plotWidth, times, previousTimes, shown, previousShown, start, span, dateTicks, ticks, tickLabel };
  }, [points, previousPoints, width, padRight, asChange, comparing, window.start, window.end, previous]);

  const custom = view.custom ?? { from: window.start ?? points[0]?.date ?? window.end, to: window.end };
  const control = "h-8 rounded-lg border border-[#dfe5e9] bg-white px-2.5 text-sm";
  const toolbar = <div className="flex flex-wrap items-center gap-2">
    <select aria-label="History range" value={view.range} onChange={event => {
      const range = event.target.value as RangeKey;
      onViewChange(range === "custom" ? { range, custom } : { range });
      setHover(null);
    }} className={control}>
      {rangeOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
      {years.length > 0 && <optgroup label="Calendar year">{years.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</optgroup>}
      <option value="custom">Custom…</option>
    </select>
    {view.range === "custom" && <span className="flex items-center gap-1.5 text-sm text-[#718096]">
      <input type="date" aria-label="From" value={custom.from} max={custom.to} onChange={event => event.target.value && onViewChange({ custom: { ...custom, from: event.target.value } })} className={`${control} text-[#17212b]`} />
      –
      <input type="date" aria-label="To" value={custom.to} min={custom.from} onChange={event => event.target.value && onViewChange({ custom: { ...custom, to: event.target.value } })} className={`${control} text-[#17212b]`} />
    </span>}
    {view.range !== "all" && <button type="button" aria-pressed={view.compare} title="Compare with the previous period" onClick={() => { onViewChange({ compare: !view.compare }); setHover(null); }} className={`${control} flex items-center gap-1.5 font-medium ${view.compare ? "border-[#1d9bc4] bg-[#e8f6fb] text-[#17799a]" : "text-[#4a5568] hover:bg-[#f7f9fa]"}`}><ArrowLeftRight size={14} />Compare</button>}
    {(settings || comparing) && <div ref={menuRef} className="relative ml-auto">
      <button type="button" aria-label="Chart options" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)} className={`${control} flex items-center gap-1.5 text-[#4a5568] hover:bg-[#f7f9fa]`}><SlidersHorizontal size={14} /><span className="hidden sm:inline">Options</span></button>
      {menuOpen && <div className="absolute right-0 top-full z-20 mt-2 w-64 space-y-3 rounded-xl border border-[#e2e8f0] bg-white p-3 text-sm shadow-lg">
        {settings}
        {comparing && <label className="flex cursor-pointer items-start gap-2"><input type="checkbox" className="mt-1" checked={view.asChange} onChange={event => { onViewChange({ asChange: event.target.checked }); setHover(null); }} /><span>Show as change<span className="block text-xs text-[#718096]">Start both lines at $0 to compare growth</span></span></label>}
      </div>}
    </div>}
  </div>;

  const backLink = onBack ? <button onClick={onBack} className="mb-3 flex items-center gap-1 text-sm font-medium text-[#3b7fbd]"><ChevronLeft size={15} /> Back to net worth</button> : null;

  if (points.length < 2 || !geometry) {
    return <section className="card p-6">{backLink}<h2 className="font-semibold">{label === "net worth" ? "Net worth history" : `${label} history`}</h2><p className="mt-1 text-sm text-[#718096]">{series.length > 1 ? "No recorded balances in this period. Pick another range." : "Import or save at least two dated balances to chart this history over time."}</p>{series.length > 1 && <div className="mt-4">{toolbar}</div>}</section>;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const activeIndex = hover === null ? points.length - 1 : Math.min(points.length - 1, Math.max(0, hover));
  const active = points[activeIndex];
  const change = active.value - first.value;
  // For a debt a falling balance is the good direction, so it is shown in green.
  const isGood = (value: number) => goodWhenDown ? value <= 0 : value >= 0;
  const goodText = (value: number) => isGood(value) ? "text-[#2f8d68]" : "text-[#b95d57]";
  const goodTip = (value: number) => isGood(value) ? "text-[#8ee0b8]" : "text-[#f0a9a2]";
  const activeX = geometry.x(activeIndex);
  const tooltipLeft = Math.min(Math.max(activeX, 150), Math.max(150, width - 150));
  const axisDate = geometry.span > 400 * DAY ? monthYear : shortDate;
  const totalChange = last.value - first.value;

  // The previous-period point at the same place in its window as the hovered point.
  let previousIndex = -1;
  geometry.previousTimes.forEach((time, index) => { if (time <= geometry.times[activeIndex] + DAY / 2) previousIndex = index; });
  const previousFirst = previousPoints[0];
  const previousLast = previousPoints[previousPoints.length - 1];
  const previousActive = previousIndex >= 0 ? previousPoints[previousIndex] : null;
  const previousChange = previousActive && previousFirst ? previousActive.value - previousFirst.value : null;
  const previousTotal = previousLast && previousFirst ? previousLast.value - previousFirst.value : null;

  // Value labels at the right end of each line, nudged apart when they would overlap.
  const endLabels: { key: string; y: number; text: string; color: string }[] = [];
  if (comparing) {
    endLabels.push({ key: "current", y: geometry.y(geometry.shown[geometry.shown.length - 1]), text: compact(asChange ? totalChange : last.value, asChange), color: "#17799a" });
    if (previousLast && previousTotal !== null) endLabels.push({ key: "previous", y: geometry.y(geometry.previousShown[geometry.previousShown.length - 1]), text: compact(asChange ? previousTotal : previousLast.value, asChange), color: "#64748b" });
    if (endLabels.length === 2 && Math.abs(endLabels[0].y - endLabels[1].y) < 14) {
      const middle = (endLabels[0].y + endLabels[1].y) / 2;
      const [upper, lower] = endLabels[0].y <= endLabels[1].y ? [endLabels[0], endLabels[1]] : [endLabels[1], endLabels[0]];
      upper.y = middle - 7;
      lower.y = middle + 7;
    }
  }

  function locate(event: React.PointerEvent<SVGSVGElement>) {
    if (!geometry) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    // The viewBox can scale the drawing, so map the pointer back into user units.
    const scale = bounds.width > 0 ? width / bounds.width : 1;
    const ratio = Math.min(1, Math.max(0, ((event.clientX - bounds.left) * scale - PADDING.left) / geometry.plotWidth));
    // Snap to the recorded point nearest in time to the pointer.
    const target = geometry.start + ratio * geometry.span;
    let nearest = 0;
    geometry.times.forEach((time, index) => { if (Math.abs(time - target) < Math.abs(geometry.times[nearest] - target)) nearest = index; });
    setHover(nearest);
  }

  const stat = (mark: React.ReactNode, name: string, value: number, base: number | null) => <div>
    <div className="flex items-center gap-1.5 text-xs text-[#718096]">{mark}{name}</div>
    <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
      <span className={`text-base font-semibold tabular-nums ${goodText(value)}`}>{signedRounded(value)}</span>
      {base !== null && pctText(value, base) && <span className="text-xs text-[#718096]">{pctText(value, base)}</span>}
    </div>
  </div>;

  const header = <div>
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-2xl font-bold tracking-tight">{rounded(last.value)}</h2>
      <span className="text-sm text-[#718096]">{label}</span>
      {!comparing && <span className={`flex items-center gap-1 self-center text-sm font-semibold ${goodText(totalChange)}`}>
        {totalChange >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
        {rounded(Math.abs(totalChange))}{pctText(totalChange, first.value) && <span className="font-normal text-[#718096]">{pctText(totalChange, first.value)}</span>}
      </span>}
    </div>
    {comparing && <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
      {stat(swatch(CURRENT), names.current, totalChange, first.value)}
      {previousTotal !== null && previousFirst
        ? <>{stat(swatch(PREVIOUS, true), names.previous, previousTotal, previousFirst.value)}{stat(null, "Difference", totalChange - previousTotal, null)}</>
        : <p className="self-end text-xs text-[#718096]">No earlier history to compare with</p>}
    </div>}
    <p className="mt-2 text-xs text-[#718096]">{dateRangeLabel(first.date, last.date)}{comparing && previous ? ` vs ${dateRangeLabel(previousFirst?.date ?? previous.start ?? previous.end, previousLast?.date ?? previous.end)}` : ""}{note ? ` \u00b7 ${note}` : ""}</p>
  </div>;

  const tipRow = (mark: React.ReactNode, date: string, value: number, delta: number) => <>
    {mark}<span className="text-[#cbd5e0]">{longDate(date)}</span><span className="text-right font-semibold tabular-nums">{rounded(value)}</span><span className={`text-right font-semibold tabular-nums ${goodTip(delta)}`}>{signedRounded(delta)}</span>
  </>;
  const tooltip = comparing ? <div className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-[#17212b] px-3.5 py-2.5 text-xs text-white shadow-lg" style={{ left: tooltipLeft, top: 0 }}>
    <div className="grid grid-cols-[auto_auto_auto_auto] items-center gap-x-3 gap-y-1.5 whitespace-nowrap">
      {tipRow(swatch("#5cc6e8"), active.date, active.value, change)}
      {previousActive && previousChange !== null
        ? <>{tipRow(swatch(PREVIOUS, true), previousActive.date, previousActive.value, previousChange)}<span /><span className="text-[#cbd5e0]">Difference</span><span /><span className={`text-right font-semibold tabular-nums ${goodTip(change - previousChange)}`}>{signedRounded(change - previousChange)}</span></>
        : <><span /><span className="col-span-3 text-[#cbd5e0]">No earlier balance yet</span></>}
    </div>
  </div> : <div className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-[#17212b] px-4 py-3 text-white shadow-lg" style={{ left: tooltipLeft, top: 0 }}>
    <div className="whitespace-nowrap text-xs font-semibold">{longDate(first.date)} – {longDate(active.date)}</div>
    <div className="mt-1 flex items-baseline gap-3 whitespace-nowrap">
      <span className="text-base font-bold">{exact(active.value)}</span>
      <span className={`text-xs font-semibold ${goodTip(change)}`}>{change >= 0 ? "+" : "\u2212"}{exact(Math.abs(change))}{pctText(change, first.value) && ` (${pctText(change, first.value)})`}</span>
    </div>
  </div>;

  return <section className="card p-6">
    {backLink}
    {header}
    <div className="mb-3 mt-4">{toolbar}</div>

    <div ref={measureRef} className="relative">
      {hover !== null && tooltip}

      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="xMidYMid meet" className="block max-w-full touch-pan-y" role="img" aria-label={`${label} history`} onPointerDown={locate} onPointerMove={locate} onPointerLeave={event => { if (event.pointerType === "mouse") setHover(null); }}>
        <defs>
          <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38b6d9" stopOpacity={comparing ? 0.22 : 0.35} />
            <stop offset="100%" stopColor="#38b6d9" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="previousFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PREVIOUS} stopOpacity="0.16" />
            <stop offset="100%" stopColor={PREVIOUS} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {geometry.ticks.map(tick => <g key={tick}>
          <line x1={PADDING.left} x2={width - padRight} y1={geometry.y(tick)} y2={geometry.y(tick)} stroke={asChange && tick === 0 ? "#cbd5e0" : "#eef1f4"} />
          <text x={PADDING.left - 10} y={geometry.y(tick) + 4} textAnchor="end" fill="#718096" fontSize={10}>{geometry.tickLabel(tick)}</text>
        </g>)}

        {geometry.previousArea && <path d={geometry.previousArea} fill="url(#previousFill)" />}
        <path d={geometry.area} fill="url(#netWorthFill)" />
        {geometry.previousLine && <path d={geometry.previousLine} fill="none" stroke={PREVIOUS} strokeWidth={2} strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />}
        <path d={geometry.line} fill="none" stroke={CURRENT} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />

        {endLabels.map(item => <g key={item.key}>
          <circle cx={item.key === "current" ? geometry.x(points.length - 1) : geometry.xAt(geometry.previousTimes[geometry.previousTimes.length - 1])} cy={geometry.y(item.key === "current" ? geometry.shown[geometry.shown.length - 1] : geometry.previousShown[geometry.previousShown.length - 1])} r={3} fill={item.key === "current" ? CURRENT : PREVIOUS} />
          <text x={width - padRight + 8} y={item.y + 4} fill={item.color} fontSize={11} fontWeight={600}>{item.text}</text>
        </g>)}

        {geometry.dateTicks.map((time, index) => <text key={index} x={geometry.xAt(time)} y={HEIGHT - 8} textAnchor={index === 0 ? "start" : index === geometry.dateTicks.length - 1 ? "end" : "middle"} fill="#718096" fontSize={10}>{axisDate(isoDate(new Date(time)))}</text>)}

        {hover !== null && <g>
          <line x1={activeX} x2={activeX} y1={PADDING.top} y2={HEIGHT - PADDING.bottom} stroke="#b6c2cc" strokeDasharray="4 4" />
          {previousIndex >= 0 && <circle cx={geometry.xAt(geometry.previousTimes[previousIndex])} cy={geometry.y(geometry.previousShown[previousIndex])} r={4} fill="#ffffff" stroke={PREVIOUS} strokeWidth={2.5} />}
          <circle cx={activeX} cy={geometry.y(geometry.shown[activeIndex])} r={5} fill="#ffffff" stroke={CURRENT} strokeWidth={3} />
        </g>}
      </svg>
    </div>
  </section>;
}