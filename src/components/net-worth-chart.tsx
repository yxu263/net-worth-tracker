"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronLeft } from "lucide-react";
import { rangeOptions, sliceWindow, type CustomRange, type DateWindow, type NetWorthPoint, type RangeKey } from "@/lib/history";
import { isoDate, parseIso } from "@/lib/date";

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
const signed = (value: number) => `${value >= 0 ? "+" : "\u2212"}${exact(Math.abs(value))}`;
const percent = (change: number, base: number) => base === 0 ? "" : ` (${change >= 0 ? "+" : "\u2212"}${Math.abs((change / Math.abs(base)) * 100).toFixed(1)}%)`;
const dateRange = (start: string, end: string) => `${longDate(start)} \u2013 ${longDate(end)}`;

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
  actions?: React.ReactNode;
  goodWhenDown?: boolean;
};

export default function NetWorthChart({ series, view, onViewChange, window, previous, years = [], label = "net worth", onBack, note, actions, goodWhenDown = false }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(880);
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

  const comparing = view.compare && !!previous;
  const points = useMemo(() => sliceWindow(series, window), [series, window]);
  const previousPoints = useMemo(() => {
    if (!comparing || !previous) return [];
    const inside = sliceWindow(series, previous);
    return inside.length > 1 ? inside : [];
  }, [series, previous, comparing]);
  const asChange = comparing && view.asChange && previousPoints.length > 1;

  const geometry = useMemo(() => {
    if (points.length < 2) return null;
    const base = asChange ? points[0].value : 0;
    const previousBase = previousPoints.length ? previousPoints[0].value : 0;
    const shown = points.map(point => point.value - base);
    const previousShown = previousPoints.map(point => point.value - (asChange ? previousBase : 0));
    const values = [...shown, ...previousShown];
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = (rawMax - rawMin || Math.abs(rawMax) || 1) * 0.12;
    const min = rawMin - pad;
    const max = rawMax + pad;
    const plotWidth = Math.max(1, width - PADDING.left - PADDING.right);
    const plotHeight = HEIGHT - PADDING.bottom - PADDING.top;
    // The x axis is proportional to calendar time, so gaps in the history keep their real width.
    const times = points.map(point => parseIso(point.date).getTime());
    // When comparing, the axis covers the whole window even if history starts partway in, and the
    // previous period is laid over it by days since its own start.
    const windowStart = comparing && window.start ? Math.min(parseIso(window.start).getTime(), times[0]) : times[0];
    const previousStart = previous?.start ? parseIso(previous.start).getTime() : 0;
    const previousTimes = previousPoints.map(point => windowStart + parseIso(point.date).getTime() - previousStart);
    const start = windowStart;
    const end = Math.max(times[times.length - 1], previousTimes.length ? previousTimes[previousTimes.length - 1] : 0);
    const span = Math.max(1, end - start);
    const xAt = (time: number) => PADDING.left + ((time - start) / span) * plotWidth;
    const x = (index: number) => xAt(times[index]);
    const y = (value: number) => PADDING.top + (1 - (value - min) / (max - min || 1)) * plotHeight;
    const path = (xs: number[], ys: number[]) => xs.map((time, index) => `${index === 0 ? "M" : "L"}${xAt(time).toFixed(2)},${y(ys[index]).toFixed(2)}`).join(" ");
    const line = path(times, shown);
    const previousLine = previousTimes.length ? path(previousTimes, previousShown) : "";
    const area = `${line} L${x(points.length - 1).toFixed(2)},${(HEIGHT - PADDING.bottom).toFixed(2)} L${x(0).toFixed(2)},${(HEIGHT - PADDING.bottom).toFixed(2)} Z`;
    const scale = niceTicks(rawMin - pad / 2, rawMax + pad / 2);
    const dateTicks = [0, 0.25, 0.5, 0.75, 1].map(fraction => start + fraction * span);
    const format = axisFormatter(scale.ticks, scale.step);
    const tickLabel = asChange ? (value: number) => `${value > 0.5 ? "+" : ""}${format(value)}` : format;
    return { x, xAt, y, line, previousLine, area, plotWidth, times, previousTimes, shown, previousShown, start, span, dateTicks, ticks: scale.ticks, tickLabel };
  }, [points, previousPoints, width, asChange, comparing, window.start, previous?.start]);

  const custom = view.custom ?? { from: window.start ?? points[0]?.date ?? window.end, to: window.end };
  const rangeSelect = <label className="text-sm">
    <span className="sr-only">History range</span>
    <select aria-label="History range" value={view.range} onChange={event => {
      const range = event.target.value as RangeKey;
      onViewChange(range === "custom" ? { range, custom } : { range });
      setHover(null);
    }} className="rounded-lg border border-[#dfe5e9] bg-white px-3 py-2">
      {rangeOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
      {years.length > 0 && <optgroup label="Calendar year">{years.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</optgroup>}
      <option value="custom">Custom…</option>
    </select>
  </label>;
  const chip = (on: boolean, text: string, toggle: () => void) => <button type="button" aria-pressed={on} onClick={() => { toggle(); setHover(null); }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-[#1d9bc4] bg-[#e8f6fb] text-[#17799a]" : "border-[#dfe5e9] bg-white text-[#4a5568]"}`}>{text}</button>;
  const controls = <div className="flex flex-col items-end gap-2">
    <div className="flex flex-wrap items-center justify-end gap-2">{actions}{rangeSelect}</div>
    {view.range === "custom" && <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
      <input type="date" aria-label="From" value={custom.from} max={custom.to} onChange={event => event.target.value && onViewChange({ custom: { ...custom, from: event.target.value } })} className="rounded-lg border border-[#dfe5e9] bg-white px-2 py-1.5" />
      <span className="text-[#718096]">to</span>
      <input type="date" aria-label="To" value={custom.to} min={custom.from} onChange={event => event.target.value && onViewChange({ custom: { ...custom, to: event.target.value } })} className="rounded-lg border border-[#dfe5e9] bg-white px-2 py-1.5" />
    </div>}
    {view.range !== "all" && <div className="flex flex-wrap items-center justify-end gap-2">
      {chip(view.compare, "Compare to previous", () => onViewChange({ compare: !view.compare }))}
      {view.compare && chip(view.asChange, "Show as change", () => onViewChange({ asChange: !view.asChange }))}
    </div>}
  </div>;

  const backLink = onBack ? <button onClick={onBack} className="mb-3 flex items-center gap-1 text-sm font-medium text-[#3b7fbd]"><ChevronLeft size={15} /> Back to net worth</button> : null;

  if (points.length < 2 || !geometry) {
    return <section className="card p-6">{backLink}<div className="flex flex-wrap items-start justify-between gap-3"><h2 className="font-semibold">{label === "net worth" ? "Net worth history" : `${label} history`}</h2>{series.length > 1 && controls}</div><p className="mt-2 text-sm text-[#718096]">{series.length > 1 ? "No recorded balances in this period. Pick another range." : "Import or save at least two dated balances to chart this history over time."}</p></section>;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const activeIndex = hover === null ? points.length - 1 : Math.min(points.length - 1, Math.max(0, hover));
  const active = points[activeIndex];
  const change = active.value - first.value;
  const changePct = first.value === 0 ? 0 : (change / Math.abs(first.value)) * 100;
  const positive = change >= 0;
  // For a debt a falling balance is the good direction, so it is shown in green.
  const isGood = (value: number) => goodWhenDown ? value <= 0 : value >= 0;
  const good = isGood(change);
  const activeX = geometry.x(activeIndex);
  const tooltipLeft = Math.min(Math.max(activeX, 150), Math.max(150, width - 150));
  const spansYears = geometry.span > 400 * DAY;
  const axisDate = spansYears ? monthYear : shortDate;

  // The previous-period point at the same offset into its window as the hovered point.
  let previousIndex = -1;
  geometry.previousTimes.forEach((time, index) => { if (time <= geometry.times[activeIndex] + DAY / 2) previousIndex = index; });
  const previousFirst = previousPoints[0];
  const previousActive = previousIndex >= 0 ? previousPoints[previousIndex] : null;
  const previousChange = previousActive && previousFirst ? previousActive.value - previousFirst.value : null;
  const previousLast = previousPoints[previousPoints.length - 1];
  const previousTotal = previousLast && previousFirst ? previousLast.value - previousFirst.value : null;
  const totalChange = last.value - first.value;
  const goodText = (value: number) => isGood(value) ? "text-[#2f8d68]" : "text-[#b95d57]";
  const dot = (color: string, dashed = false) => <svg width="18" height="8" aria-hidden className="shrink-0"><line x1="1" x2="17" y1="4" y2="4" stroke={color} strokeWidth={dashed ? 2 : 3} strokeDasharray={dashed ? "4 3" : undefined} strokeLinecap="round" /></svg>;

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

  const header = comparing ? <div>
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-2xl font-bold tracking-tight">{rounded(last.value)}</h2>
      <span className="text-sm text-[#718096]">{label}</span>
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="flex items-center gap-1.5">{dot(CURRENT)}<span className="text-[#4a5568]">This period</span><span className={`font-semibold ${goodText(totalChange)}`}>{signed(totalChange)}{percent(totalChange, first.value)}</span></span>
      {previousTotal !== null && previousFirst
        ? <span className="flex items-center gap-1.5">{dot(PREVIOUS, true)}<span className="text-[#4a5568]">Previous</span><span className={`font-semibold ${goodText(previousTotal)}`}>{signed(previousTotal)}{percent(previousTotal, previousFirst.value)}</span></span>
        : <span className="text-[#718096]">No history for the previous period</span>}
    </div>
    <p className="mt-1 text-xs text-[#718096]">{dateRange(first.date, last.date)}{previous ? ` vs ${dateRange(previousFirst?.date ?? previous.start ?? previous.end, previousLast?.date ?? previous.end)}` : ""}{asChange ? " \u00b7 lines start at $0" : ""}{note ? ` \u00b7 ${note}` : ""}</p>
  </div> : <div>
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-2xl font-bold tracking-tight">{rounded(last.value)}</h2>
      <span className="text-sm text-[#718096]">{label}</span>
      <span className={`flex items-center gap-1 text-sm font-semibold ${good ? "text-[#2f9e6e]" : "text-[#b95d57]"}`}>
        {positive ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
        {exact(Math.abs(change))} ({Math.abs(changePct).toFixed(1)}%)
      </span>
    </div>
    <p className="mt-1 text-xs text-[#718096]">{dateRange(first.date, last.date)}{note ? ` · ${note}` : ""}</p>
  </div>;

  const tooltip = comparing ? <div className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-[#17212b] px-4 py-3 text-xs text-white shadow-lg" style={{ left: tooltipLeft, top: 0 }}>
    <div className="flex items-center gap-2 whitespace-nowrap">{dot("#5cc6e8")}<span className="text-[#cbd5e0]">{longDate(active.date)}</span><span className="font-bold">{exact(active.value)}</span><span className={`font-semibold ${isGood(change) ? "text-[#8ee0b8]" : "text-[#f0a9a2]"}`}>{signed(change)}</span></div>
    {previousActive && previousChange !== null
      ? <>
        <div className="mt-1 flex items-center gap-2 whitespace-nowrap">{dot(PREVIOUS, true)}<span className="text-[#cbd5e0]">{longDate(previousActive.date)}</span><span className="font-bold">{exact(previousActive.value)}</span><span className={`font-semibold ${isGood(previousChange) ? "text-[#8ee0b8]" : "text-[#f0a9a2]"}`}>{signed(previousChange)}</span></div>
        <div className="mt-1 whitespace-nowrap text-[#cbd5e0]">Difference in change <span className={`font-semibold ${isGood(change - previousChange) ? "text-[#8ee0b8]" : "text-[#f0a9a2]"}`}>{signed(change - previousChange)}</span></div>
      </>
      : <div className="mt-1 whitespace-nowrap text-[#cbd5e0]">No previous-period balance yet</div>}
  </div> : <div className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-[#17212b] px-4 py-3 text-white shadow-lg" style={{ left: tooltipLeft, top: 0 }}>
    <div className="whitespace-nowrap text-xs font-semibold">{longDate(first.date)} – {longDate(active.date)}</div>
    <div className="mt-1 flex items-baseline gap-3 whitespace-nowrap">
      <span className="text-base font-bold">{exact(active.value)}</span>
      <span className={`text-xs font-semibold ${good ? "text-[#8ee0b8]" : "text-[#f0a9a2]"}`}>{positive ? "+" : "-"}{exact(Math.abs(change))} ({Math.abs(changePct).toFixed(2)}%)</span>
    </div>
  </div>;

  return <section className="card p-6">
    {backLink}
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      {header}
      {controls}
    </div>

    <div ref={measureRef} className="relative">
      {hover !== null && tooltip}

      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="xMidYMid meet" className="block max-w-full touch-pan-y" role="img" aria-label={`${label} history`} onPointerDown={locate} onPointerMove={locate} onPointerLeave={event => { if (event.pointerType === "mouse") setHover(null); }}>
        <defs>
          <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38b6d9" stopOpacity={comparing ? 0.18 : 0.35} />
            <stop offset="100%" stopColor="#38b6d9" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {geometry.ticks.map(tick => <g key={tick}>
          <line x1={PADDING.left} x2={width - PADDING.right} y1={geometry.y(tick)} y2={geometry.y(tick)} stroke={asChange && Math.abs(tick) < 1e-9 ? "#cbd5e0" : "#eef1f4"} />
          <text x={PADDING.left - 10} y={geometry.y(tick) + 4} textAnchor="end" fill="#718096" fontSize={10}>{geometry.tickLabel(tick)}</text>
        </g>)}

        {!asChange && <path d={geometry.area} fill="url(#netWorthFill)" />}
        {geometry.previousLine && <path d={geometry.previousLine} fill="none" stroke={PREVIOUS} strokeWidth={2} strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />}
        <path d={geometry.line} fill="none" stroke={CURRENT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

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