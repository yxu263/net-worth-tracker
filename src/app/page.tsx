"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TrendingUp } from "lucide-react";
import type { AllocationItem } from "@/lib/allocation";
import { markDeleted, markRevived, mergeData, normalizeTrackerData, parseEnvelope, toEnvelope } from "@/lib/backup";
import { todayIso } from "@/lib/date";
import { downloadFile } from "@/lib/export";
import { basisLabel, marketLikelyOpen, priceText, today } from "@/lib/format";
import { fetchRemote, uploadRemote } from "@/lib/github-sync";
import { buildNetWorthSeries, isRangeKey, periodLabels, previousWindow, rangeWindow, withWindowEdges, yearOptions, type CustomRange, type NetWorthPoint, type RangeKey } from "@/lib/history";
import { usePref } from "@/lib/prefs";
import { changeBreakdown, compareBreakdown, type PendingTransfer } from "@/lib/change-breakdown";
import { ChangeBreakdownCard } from "@/components/change-breakdown";
import { applyHoldingEdits, type HoldingDraft, id, parseJsonList, tickerKey } from "@/lib/holdings";
import { cpiLastMonth, inTodaysDollars } from "@/lib/inflation";
import { fetchQuote, fetchQuotes } from "@/lib/pricing";
import { type AppSettings, defaultSettings, loadSettings, loadSyncState, saveSettings, saveSyncState, syncConfigured, type SyncState, syncTarget } from "@/lib/settings";
import { healFutureDates, snapshotCurrent, upsertAccountSnapshot, withSnapshot } from "@/lib/snapshots";
import { applyTransfer } from "@/lib/transfers";
import { findImportConflicts, normalizeName, parseCsvLine, parseSourceDate, type SourceHistoryRow, sourceIsDebt, sourceIsProperty } from "@/lib/source-import";
import { type Account, type AccountType, type AssetClass, DEFAULT_INFLATION, demoData, type Goal, type Holding, type Liability, type TrackerData } from "@/lib/types";
import { accountTotal, holdingValue, money, safeNumber } from "@/lib/values";
import { Accounts } from "@/components/accounts-tab";
import AllocationTab from "@/components/allocation-tab";
import DataMenu from "@/components/data-menu";
import ExportPanel from "@/components/export-panel";
import { Forecast } from "@/components/forecast-tab";
import { AccountForm, HoldingForm, LiabilityForm, MoveFundsForm, TickerForm } from "@/components/forms";
import GoalsTab from "@/components/goals-tab";
import { Holdings } from "@/components/holdings-tab";
import NetWorthChart, { type ChartView } from "@/components/net-worth-chart";
import RestorePanel from "@/components/restore-panel";
import SettingsForm from "@/components/settings-form";
import { Metric, Modal } from "@/components/ui";

/**
 * Reads saved data. `failed` is true only when stored data existed but could not be read,
 * which must never be persisted over the original: the raw text is copied aside instead.
 */
function loadData(): { data: TrackerData; failed: boolean } {
  if (typeof window === "undefined") return { data: demoData, failed: false };
  const raw = window.localStorage.getItem("nest-egg-data");
  if (!raw) return { data: demoData, failed: false };
  try {
    const parsed = JSON.parse(raw) as Partial<TrackerData>;
    const merged: TrackerData = {
      ...demoData, ...parsed,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : demoData.accounts,
      liabilities: Array.isArray(parsed.liabilities) ? parsed.liabilities : demoData.liabilities,
      holdings: Array.isArray(parsed.holdings) ? parsed.holdings : demoData.holdings,
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      accountSnapshots: Array.isArray(parsed.accountSnapshots) ? parsed.accountSnapshots : []
    };
    const { data, healed } = healFutureDates(merged, todayIso());
    if (healed) console.info(`Net Worth Tracker: moved ${healed} future-dated record(s) onto ${todayIso()}.`);
    return { data, failed: false };
  } catch (error) {
    console.error("Unable to read saved tracker data; it has been preserved under nest-egg-data.corrupt", error);
    try { window.localStorage.setItem("nest-egg-data.corrupt", raw); } catch { /* nothing else to do */ }
    return { data: demoData, failed: true };
  }
}
const greeting = (hour = new Date().getHours()) => hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
/** How often to re-quote while the regular session is running. Kept conservative so
 * Yahoo's public endpoint is not rate-limited or blocked. */
const priceRefreshMs = 60 * 60 * 1000;
/** How often the timer wakes to see whether a refresh is due; no request is sent
 * unless `priceRefreshMs` has elapsed, so this costs nothing extra. */
const priceCheckMs = 5 * 60 * 1000;

export default function Home() {
  const [data, setData] = useState<TrackerData>(demoData);
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<"accounts" | "holdings" | "allocation" | "forecast" | "goals">("accounts");
  // "Today's dollars" is a viewing preference, kept per device rather than synced.
  const [real, setReal] = useState(false);
  useEffect(() => { setReal(window.localStorage.getItem("nwt-real-dollars") === "1"); }, []);
  const toggleReal = (next: boolean) => { setReal(next); window.localStorage.setItem("nwt-real-dollars", next ? "1" : "0"); };
  const [modal, setModal] = useState<"account" | "liability" | "holding" | "transfer" | null>(null);
  const [editing, setEditing] = useState<Account | Liability | Holding | null>(null);
  const [tickerEdit, setTickerEdit] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [focusAccountId, setFocusAccountId] = useState<string | null>(null);
  const [chartRange, setChartRange] = usePref<RangeKey>("nwt-chart-range", "30d", isRangeKey);
  const [chartCustom, setChartCustom] = usePref<CustomRange | null>("nwt-chart-custom", null, value => value === null || typeof value === "object" && typeof (value as CustomRange).from === "string" && typeof (value as CustomRange).to === "string");
  const [chartCompare, setChartCompare] = usePref<boolean>("nwt-chart-compare", false, value => typeof value === "boolean");
  const [chartAsChange, setChartAsChange] = usePref<boolean>("nwt-chart-as-change", true, value => typeof value === "boolean");
  const chartView: ChartView = { range: chartRange, custom: chartCustom, compare: chartCompare, asChange: chartAsChange };
  function changeChartView(patch: Partial<ChartView>) {
    if (patch.range !== undefined) setChartRange(patch.range);
    if (patch.custom !== undefined) setChartCustom(patch.custom);
    if (patch.compare !== undefined) setChartCompare(patch.compare);
    if (patch.asChange !== undefined) setChartAsChange(patch.asChange);
  }
  const [pricing, setPricing] = useState(false);
  const autoPricedRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const [folderPreview, setFolderPreview] = useState<{ rows: SourceHistoryRow[]; names: string[]; files: string[]; institution: string; title: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const hadStoredRef = useRef(false);
  const [panel, setPanel] = useState<"settings" | "export" | "restore" | null>(null);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [syncInfo, setSyncInfo] = useState<{ text: string; kind: "ok" | "busy" | "warn" | "err" | null; detail?: string | null; error?: string | null }>({ text: "Local only", kind: null });
  // Until the first pull finishes, today's snapshot and price refresh wait, so a stale
  // device never records old balances as "today" and then pushes them over newer data.
  const [syncReady, setSyncReady] = useState(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const loadFailedRef = useRef(loadFailed);
  loadFailedRef.current = loadFailed;
  const settingsRef = useRef<AppSettings>(defaultSettings);
  const syncStateRef = useRef<SyncState>({});
  const syncBusyRef = useRef(false);
  const pushTimerRef = useRef<number | undefined>(undefined);
  const lastPullRef = useRef(0);
  /** The data object last loaded from storage or GitHub; anything else is a local edit. */
  const cleanDataRef = useRef<TrackerData | null>(null);
  useEffect(() => {
    hadStoredRef.current = typeof window !== "undefined" && !!window.localStorage.getItem("nest-egg-data");
    const result = loadData();
    cleanDataRef.current = result.data;
    setData(result.data);
    setLoadFailed(result.failed);
    loadFailedRef.current = result.failed;
    const stored = loadSettings();
    settingsRef.current = stored;
    setSettings(stored);
    syncStateRef.current = loadSyncState();
    setHydrated(true);
    if (syncConfigured(stored.github)) void runSync().finally(() => setSyncReady(true));
    else { refreshSyncInfo(); setSyncReady(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    // Never let the demo fallback overwrite real saved data.
    if (loadFailed) return;
    if (data === demoData && hadStoredRef.current) return;
    if (data !== cleanDataRef.current) markDirty();
    const persist = () => window.localStorage.setItem("nest-egg-data", JSON.stringify(data));
    const idle = window.setTimeout(persist, 0);
    return () => window.clearTimeout(idle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, hydrated, loadFailed]);
  // Offline support: register the service worker, then cache what this first load already fetched.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    navigator.serviceWorker.register(`${base}/sw.js`).then(async registration => {
      await navigator.serviceWorker.ready;
      const scope = new URL(registration.scope).pathname;
      const loaded = performance.getEntriesByType("resource").map(entry => entry.name).filter(url => { const parsed = new URL(url); return parsed.origin === location.origin && parsed.pathname.startsWith(scope); });
      const cache = await caches.open("nwt-v1");
      await Promise.all([scope, ...loaded].map(url => cache.match(url).then(hit => hit ? undefined : cache.add(url)).catch(() => undefined)));
    }).catch(() => undefined);
  }, []);
  // Pick up edits made on another device when this tab comes back into view.
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const maybePull = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - lastPullRef.current < 60 * 1000) return;
      void runSync();
    };
    document.addEventListener("visibilitychange", maybePull);
    window.addEventListener("online", maybePull);
    return () => { document.removeEventListener("visibilitychange", maybePull); window.removeEventListener("online", maybePull); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  function persistSyncState() { saveSyncState(syncStateRef.current); refreshSyncInfo(); }
  function refreshSyncInfo() {
    const state = syncStateRef.current;
    const detail = state.lastSyncedAt ? `Last synced ${new Date(state.lastSyncedAt).toLocaleString()}${state.lastMessage ? ` · ${state.lastMessage}` : ""}` : null;
    if (!syncConfigured(settingsRef.current.github)) { setSyncInfo({ text: "Local only", kind: null, detail: "Sync is off; data lives only in this browser." }); return; }
    if (syncBusyRef.current) { setSyncInfo({ text: "Syncing…", kind: "busy", detail }); return; }
    if (state.lastError) { setSyncInfo({ text: "Sync error", kind: "err", detail, error: state.lastError }); return; }
    if (typeof navigator !== "undefined" && !navigator.onLine) { setSyncInfo({ text: "Offline · changes queued", kind: "warn", detail }); return; }
    if (state.pending) { setSyncInfo({ text: "Upload pending", kind: "warn", detail }); return; }
    setSyncInfo({ text: state.lastSyncedAt ? `Synced ${new Date(state.lastSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Not synced yet", kind: "ok", detail });
  }
  function markDirty() {
    const state = syncStateRef.current;
    state.pending = true;
    state.localEditedAt = new Date().toISOString();
    persistSyncState();
    if (!syncConfigured(settingsRef.current.github)) return;
    window.clearTimeout(pushTimerRef.current);
    pushTimerRef.current = window.setTimeout(() => void runSync(), 3000);
  }
  /** Replaces local data with a copy from GitHub without counting it as a local edit. */
  function applyRemote(next: TrackerData) {
    cleanDataRef.current = next;
    dataRef.current = next;
    setData(next);
    if (loadFailedRef.current) { loadFailedRef.current = false; setLoadFailed(false); }
  }
  /**
   * Reconciles this device with the GitHub file. Pull when only GitHub changed, push when
   * only this device changed, and merge (newer edit wins per record) when both did. A
   * stale sha means another device wrote in between: re-read, merge and retry once.
   */
  async function runSync(interactive = false) {
    const gh = settingsRef.current.github;
    if (!syncConfigured(gh) || syncBusyRef.current) return;
    syncBusyRef.current = true;
    lastPullRef.current = Date.now();
    refreshSyncInfo();
    const state = syncStateRef.current;
    const editedBefore = state.localEditedAt ?? null;
    const finish = (sha: string | null, remoteStamp: string | null, message: string) => {
      state.sha = sha; state.remoteStamp = remoteStamp; state.target = syncTarget(gh);
      state.pending = (state.localEditedAt ?? null) !== editedBefore;
      state.firstSync = false; state.lastError = null; state.lastMessage = message;
      state.lastSyncedAt = new Date().toISOString();
      if (interactive) flash(message);
    };
    try {
      const remote = await fetchRemote(gh);
      if (!remote.exists) {
        if (loadFailedRef.current) throw new Error("This device's data is unreadable, so nothing was uploaded.");
        const stamp = new Date().toISOString();
        const sha = await uploadRemote(gh, toEnvelope(dataRef.current, stamp), null);
        if (sha === null) throw new Error("The GitHub file appeared during upload. Try again.");
        finish(sha, stamp, "Created the data file on GitHub.");
        return;
      }
      const remoteChanged = remote.updatedAt !== (state.remoteStamp ?? null);
      const localChanged = !!state.pending && !loadFailedRef.current;
      let mode: "none" | "pull" | "push" | "merge";
      if (state.firstSync || state.target !== syncTarget(gh)) {
        mode = loadFailedRef.current || !hadStoredRef.current || window.confirm("A Net Worth Tracker data file already exists on GitHub.\n\nOK: replace this device's data with the GitHub copy.\nCancel: merge this device's data into the GitHub copy.") ? "pull" : "merge";
      } else mode = !localChanged && !remoteChanged ? "none" : !localChanged ? "pull" : !remoteChanged ? "push" : "merge";

      if (mode === "none") { finish(remote.sha, remote.updatedAt, "Already up to date."); return; }
      if (mode === "pull") { applyRemote(normalizeTrackerData(remote.data)); finish(remote.sha, remote.updatedAt, "Loaded the latest data from GitHub."); return; }
      let outgoing = dataRef.current;
      if (mode === "merge") { outgoing = mergeData(dataRef.current, remote.data, (state.localEditedAt ?? "") >= (remote.updatedAt ?? "")); applyRemote(outgoing); }
      const stamp = new Date().toISOString();
      let sha = await uploadRemote(gh, toEnvelope(outgoing, stamp), remote.sha);
      if (sha === null) {
        const again = await fetchRemote(gh);
        if (!again.exists) throw new Error("The GitHub file disappeared during upload. Try again.");
        outgoing = mergeData(outgoing, again.data, true);
        applyRemote(outgoing);
        sha = await uploadRemote(gh, toEnvelope(outgoing, stamp), again.sha);
        if (sha === null) throw new Error("The GitHub file kept changing. Try again.");
      }
      finish(sha, stamp, mode === "merge" ? "Merged this device with GitHub." : "Uploaded changes to GitHub.");
    } catch (error) {
      state.lastError = error instanceof Error ? error.message : "Sync failed";
      if (interactive) flash(`Sync failed: ${state.lastError}`);
    } finally {
      syncBusyRef.current = false;
      persistSyncState();
      // Edits made while this sync was running still need to go up.
      if (state.pending && !state.lastError && syncConfigured(gh)) { window.clearTimeout(pushTimerRef.current); pushTimerRef.current = window.setTimeout(() => void runSync(), 3000); }
    }
  }
  function saveAppSettings(next: AppSettings) {
    const targetChanged = syncTarget(next.github) !== syncTarget(settingsRef.current.github);
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    if (targetChanged) { syncStateRef.current = { pending: syncStateRef.current.pending, localEditedAt: syncStateRef.current.localEditedAt, firstSync: true }; persistSyncState(); }
    setPanel(null);
    if (syncConfigured(next.github)) void runSync(true);
    else { refreshSyncInfo(); flash("Settings saved"); }
  }
  function disconnectSync() {
    const next = { ...settingsRef.current, github: { ...settingsRef.current.github, token: "" } };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    syncStateRef.current = { pending: syncStateRef.current.pending, localEditedAt: syncStateRef.current.localEditedAt, firstSync: true };
    persistSyncState();
    flash("Sync turned off on this device");
  }
  // Pull the latest quote on open: live during the session, otherwise the most recent close.
  useEffect(() => {
    if (!hydrated || !syncReady || autoPricedRef.current) return;
    if (!settings.priceProxyUrl) return;
    if (!data.holdings.some(holding => holding.ticker.trim())) return;
    const syncedAt = data.lastPriceSyncAt ? Date.parse(data.lastPriceSyncAt) : NaN;
    const staleForSession = marketLikelyOpen() && !(Number.isFinite(syncedAt) && Date.now() - syncedAt < priceRefreshMs);
    if (data.lastPriceSync === today() && !staleForSession) return;
    autoPricedRef.current = true;
    void syncPrices(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, syncReady, settings.priceProxyUrl, data.holdings, data.lastPriceSync, data.lastPriceSyncAt]);
  // While the market is open the last trade keeps moving, so keep it current.
  // The timer only *checks* often; `priceRefreshMs` gates the actual request, so
  // Yahoo is hit at most once an hour while the tab reacts promptly to the open.
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    if (!data.holdings.some(holding => holding.ticker.trim())) return;
    const tick = () => {
      if (!marketLikelyOpen() || document.visibilityState !== "visible") return;
      if (Date.now() - lastSyncAtRef.current < priceRefreshMs) return;
      void syncPrices(true);
    };
    const timer = window.setInterval(tick, priceCheckMs);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, data.holdings.length]);
  // Track the calendar day so an app left open overnight still records the new day.
  const [dayStamp, setDayStamp] = useState(today);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => setDayStamp(current => { const now = today(); return now === current ? current : now; });
    const timer = window.setInterval(check, 60 * 1000);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);
  // Save history automatically: once the app is open it records today's figures, and
  // re-records them whenever the numbers move (prices, edits, imports). Idempotent by
  // date, so this replaces today's entry rather than adding duplicates.
  useEffect(() => {
    if (!hydrated || !syncReady || loadFailed) return;
    if (data === demoData && hadStoredRef.current) return;
    if (!(data.accounts ?? []).length && !(data.liabilities ?? []).length) return;
    if (snapshotCurrent(data, dayStamp)) return;
    setData(current => withSnapshot(current, dayStamp));
  }, [hydrated, syncReady, loadFailed, data, dayStamp]);
  const assets = useMemo(() => data.accounts.reduce((sum, account) => sum + accountTotal(account, data.holdings), 0), [data]);
  const debts = useMemo(() => data.liabilities.reduce((sum, liability) => sum + liability.balance, 0), [data]);
  const netWorth = assets - debts;
  const netWorthSeries = useMemo(() => buildNetWorthSeries(data.accountSnapshots ?? [], data.snapshots ?? []), [data.accountSnapshots, data.snapshots]);
  // The chart can focus on one account or one debt; a debt is charted as the positive amount owed.
  const focusAccount = focusAccountId ? data.accounts.find(account => account.id === focusAccountId) ?? data.liabilities.find(liability => liability.id === focusAccountId) ?? null : null;
  const focusIsDebt = !!focusAccount && data.liabilities.some(liability => liability.id === focusAccount.id);
  const accountSeries = useMemo(() => focusAccountId ? buildNetWorthSeries((data.accountSnapshots ?? []).filter(row => row.accountId === focusAccountId).map(row => focusIsDebt ? { ...row, balance: Math.abs(row.balance) } : row)) : [], [data.accountSnapshots, focusAccountId, focusIsDebt]);
  const inflation = safeNumber(data.inflationRate, DEFAULT_INFLATION);
  /** Restates history in today's purchasing power using published CPI-U. */
  const inReal = useMemo(() => (series: typeof netWorthSeries) => real ? series.map(point => ({ ...point, value: inTodaysDollars(point.value, point.date, dayStamp, inflation) })) : series, [real, dayStamp, inflation]);
  /** The chart window and the period it is compared against, both ending relative to the series' latest record. */
  const windowsFor = useCallback((series: NetWorthPoint[]) => {
    const last = series[series.length - 1]?.date;
    if (!last) return null;
    const current = rangeWindow(chartRange, last, chartCustom);
    return { current, previous: chartCompare ? previousWindow(chartRange, current) : null };
  }, [chartRange, chartCustom, chartCompare]);
  const netWorthWindows = useMemo(() => windowsFor(netWorthSeries), [windowsFor, netWorthSeries]);
  const accountWindows = useMemo(() => windowsFor(accountSeries), [windowsFor, accountSeries]);
  const chartYears = useMemo(() => yearOptions(netWorthSeries[0]?.date, netWorthSeries[netWorthSeries.length - 1]?.date), [netWorthSeries]);
  // Carried balances go on both windows' edges before converting, so they are valued on those dates.
  const chartSeries = (series: NetWorthPoint[], windows: typeof netWorthWindows) => inReal(withWindowEdges(withWindowEdges(series, windows?.current ?? null), windows?.previous ?? null));
  const breakdown = useMemo(() => {
    if (!netWorthWindows) return null;
    const convert = real ? (value: number, date: string) => inTodaysDollars(value, date, dayStamp, inflation) : undefined;
    const single = changeBreakdown(data, netWorthWindows.current, convert);
    const comparison = netWorthWindows.previous ? compareBreakdown(data, netWorthWindows.current, netWorthWindows.previous, convert) : null;
    return single ? { single, comparison } : null;
  }, [data, netWorthWindows, real, dayStamp, inflation]);
  const chartNote = real ? `in today's dollars (CPI-U to ${cpiLastMonth()})` : undefined;
  const realToggle = <label title="Show past values in today's purchasing power, using the official US consumer price index" className="flex cursor-pointer items-start gap-2"><input type="checkbox" className="mt-1" checked={real} onChange={event => toggleReal(event.target.checked)} /><span>Today&apos;s dollars<span className="block text-xs text-[#718096]">Show past values in today&apos;s purchasing power (CPI-U)</span></span></label>;
  const importConflicts = useMemo(() => folderPreview ? findImportConflicts(folderPreview.rows, data.accountSnapshots ?? []) : null, [folderPreview, data.accountSnapshots]);
  function focusOnAccount(item: Account | Liability) { setFocusAccountId(item.id); window.scrollTo({ top: 0, behavior: "smooth" }); }
  function flash(message: string) { setNotice(message); window.setTimeout(() => setNotice(""), 4000); }
  function closeModal() { setModal(null); setEditing(null); }
  function saveAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const existing = editing as Account | null;
    const cash = Number(form.get("cash"));
    if (!Number.isFinite(cash)) return;
    const account: Account = { ...existing, id: existing?.id ?? id(), name: String(form.get("name")), institution: String(form.get("institution")), type: String(form.get("type")) as AccountType, balance: cash, balanceAsOf: existing?.cashConfigured && safeNumber(existing.balance) === cash ? existing.balanceAsOf : today(), color: existing?.color ?? "#8aa9e8", cashConfigured: true, expectedAnnualReturn: Number(form.get("expectedAnnualReturn") ?? 0) || 0, monthlyContribution: Math.max(0, Number(form.get("monthlyContribution") ?? 0) || 0), contributionGrowth: form.get("contributionGrowth") === "on", contributionGrowthRate: Number(form.get("contributionGrowthRate") ?? 0) || 0, contributionTarget: String(form.get("contributionTarget") ?? "pro-rata"), contributionYears: Math.max(0, Number(form.get("contributionYears") ?? 0) || 0), taxTreatment: form.get("type") === "retirement" ? (form.get("taxTreatment") === "roth" ? "roth" : "pretax") : undefined };
    const drafts = parseJsonList<HoldingDraft>(form.get("holdingDrafts"));
    const removedIds = parseJsonList<string>(form.get("removedHoldings"));
    const preview = applyHoldingEdits(data.holdings, account.id, drafts, removedIds);
    const linked = preview.holdings.filter(holding => holding.accountId === account.id);
    const total = cash + linked.reduce((sum, holding) => sum + holdingValue(holding), 0);
    setData(current => {
      const edited = applyHoldingEdits(current.holdings, account.id, drafts, removedIds).holdings;
      const balance = cash + edited.filter(holding => holding.accountId === account.id).reduce((sum, holding) => sum + holdingValue(holding), 0);
      return { ...current, accounts: existing ? current.accounts.map(item => item.id === account.id ? account : item) : [...current.accounts, account], holdings: edited, accountSnapshots: upsertAccountSnapshot(current.accountSnapshots ?? [], account.id, today(), balance), deleted: removedIds.length ? markDeleted(current.deleted, removedIds) : current.deleted };
    });
    closeModal();
    flash(`${account.name} set to ${money(total)}${linked.length ? ` (${money(cash)} cash + ${linked.length} holding${linked.length === 1 ? "" : "s"})` : ""}`);
    const tickers = [...new Set(linked.map(holding => tickerKey(holding.ticker)))];
    if (!tickers.length) return;
    if (!settingsRef.current.priceProxyUrl) { if (preview.unpricedTickers.length) flash(`${preview.unpricedTickers.join(", ")} saved without a price. Set your price proxy URL in Settings to look it up.`); return; }
    void syncPrices(true, tickers);
  }
  function saveLiability(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const previous = editing as Liability | null;
    const balance = Number(form.get("balance"));
    // Stamp the balance date only when the figure itself changes, so editing a rate or
    // payment does not reset the clock on the catch-up projection.
    const balanceAsOf = previous && safeNumber(previous.balance) === balance ? previous.balanceAsOf ?? today() : today();
    const liability: Liability = { id: previous?.id ?? id(), name: String(form.get("name")), institution: String(form.get("institution")), balance, rate: Number(form.get("rate")), monthlyPayment: Math.max(0, Number(form.get("monthlyPayment") ?? 0) || 0), extraMonthly: Math.max(0, Number(form.get("extraMonthly") ?? 0) || 0), balanceAsOf };
    setData(current => ({ ...current, liabilities: editing ? current.liabilities.map(item => item.id === liability.id ? liability : item) : [...current.liabilities, liability] })); closeModal();
  }
  function saveTransfer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const fromId = String(form.get("fromId") ?? ""); const toId = String(form.get("toId") ?? "");
    const amount = Number(form.get("amount"));
    if (!fromId || !toId || fromId === toId || !(amount > 0)) { flash("Pick two different accounts and an amount above $0."); return; }
    const names = new Map<string, string>([...data.accounts, ...data.liabilities].map(item => [item.id, item.name]));
    setData(current => applyTransfer(current, { id: id(), date: today(), fromId, toId, amount }));
    closeModal();
    flash(`Moved ${money(amount)} from ${names.get(fromId)} to ${names.get(toId)}`);
  }
  /** Saves the answer to a suggested transfer; "No" is kept as an ignored transfer so it is not asked again. */
  function decideTransfer(pending: PendingTransfer, isTransfer: boolean) {
    setData(current => ({ ...current, transfers: [...(current.transfers ?? []), { id: id(), date: pending.date, fromId: pending.fromId, toId: pending.toId, amount: Math.min(pending.out, pending.in), ...(isTransfer ? {} : { ignored: true }) }] }));
  }
  /** Records that an unchanged balance is still right, which clears its out-of-date reminder. */
  function confirmBalance(kind: "accounts" | "liabilities", itemId: string) {
    const date = today();
    setData(current => kind === "accounts"
      ? { ...current, accounts: current.accounts.map(item => item.id === itemId ? { ...item, balanceAsOf: date } : item) }
      : { ...current, liabilities: current.liabilities.map(item => item.id === itemId ? { ...item, balanceAsOf: date } : item) });
  }
  /** Applies the amortized catch-up a user explicitly accepted, and dates it today. */
  function catchUpLiability(liability: Liability, balance: number) {
    const date = today();
    setData(current => ({ ...current, liabilities: current.liabilities.map(item => item.id === liability.id ? { ...item, balance, balanceAsOf: date } : item), accountSnapshots: upsertAccountSnapshot(current.accountSnapshots ?? [], liability.id, date, -balance) }));
    flash(`${liability.name} updated to ${money(balance)}`);
  }
  function saveHolding(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const existing = editing as Holding | null;
    const ticker = tickerKey(String(form.get("ticker")));
    // Expected return lives at the ticker level, so a new position inherits whatever the symbol already uses.
    const inherited = existing?.expectedAnnualReturn ?? data.holdings.find(item => tickerKey(item.ticker) === ticker)?.expectedAnnualReturn ?? 0;
    const holding: Holding = { ...existing, id: existing?.id ?? id(), assetClass: existing?.assetClass ?? data.holdings.find(item => tickerKey(item.ticker) === ticker)?.assetClass, accountId: String(form.get("accountId")), ticker, quantity: Number(form.get("quantity")), costBasis: Number(form.get("costBasis")), price: Number(form.get("price")) || 0, expectedAnnualReturn: safeNumber(inherited), priceUpdatedAt: existing?.priceUpdatedAt };
    setData(current => ({ ...current, holdings: editing ? current.holdings.map(item => item.id === holding.id ? holding : item) : [...current.holdings, holding] })); closeModal();
    void priceHolding(holding.id, holding.ticker);
  }
  /** Expected return is a property of the symbol, so saving it rewrites every position in that ticker. */
  function saveTickerReturn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const ticker = tickerKey(String(form.get("ticker")));
    const rate = Number(form.get("expectedAnnualReturn") ?? 0) || 0;
    const touched = data.holdings.filter(holding => tickerKey(holding.ticker) === ticker).length;
    setData(current => ({ ...current, holdings: current.holdings.map(holding => tickerKey(holding.ticker) === ticker ? { ...holding, expectedAnnualReturn: rate } : holding) }));
    setTickerEdit(null);
    flash(`${ticker} set to ${rate}% across ${touched} account${touched === 1 ? "" : "s"}`);
  }
  /**
   * Deleting an account or liability also drops its dated snapshots, and an account drops its
   * linked holdings, so nothing lingers in history totals. Asks first, because history cannot
   * be recovered, and leaves a deletion marker so a sync merge does not bring it back.
   */
  function remove(kind: "accounts" | "liabilities" | "holdings", itemId: string) {
    const item = (data[kind] as Array<{ id: string; name?: string; ticker?: string }>).find(entry => entry.id === itemId);
    if (!item) return;
    const historyRows = kind === "holdings" ? 0 : (data.accountSnapshots ?? []).filter(snapshot => snapshot.accountId === itemId).length;
    const linked = kind === "accounts" ? data.holdings.filter(holding => holding.accountId === itemId) : [];
    const label = kind === "holdings" ? `${item.ticker} in ${data.accounts.find(account => account.id === (item as Holding).accountId)?.name ?? "this account"}` : item.name;
    const consequences = [historyRows ? `${historyRows.toLocaleString()} dated balance${historyRows === 1 ? "" : "s"} of history` : "", linked.length ? `${linked.length} linked holding${linked.length === 1 ? "" : "s"} (${linked.map(holding => holding.ticker).join(", ")})` : ""].filter(Boolean);
    if (!window.confirm(`Delete ${label}?${consequences.length ? `\n\nThis also deletes ${consequences.join(" and ")}.` : ""}\n\nThis cannot be undone. Export a backup first if you might need it.`)) return;
    setData(current => {
      const next: TrackerData = { ...current, [kind]: current[kind].filter(entry => entry.id !== itemId) };
      const removedHoldings = kind === "accounts" ? (current.holdings ?? []).filter(holding => holding.accountId === itemId).map(holding => holding.id) : [];
      if (kind === "accounts" || kind === "liabilities") next.accountSnapshots = (current.accountSnapshots ?? []).filter(snapshot => snapshot.accountId !== itemId);
      if (kind === "accounts") next.holdings = (current.holdings ?? []).filter(holding => holding.accountId !== itemId);
      next.deleted = markDeleted(current.deleted, [itemId, ...removedHoldings]);
      return next;
    });
    if (focusAccountId === itemId) setFocusAccountId(null);
  }
  function saveGoal(goal: Goal) {
    setData(current => ({ ...current, goals: (current.goals ?? []).some(item => item.id === goal.id) ? (current.goals ?? []).map(item => item.id === goal.id ? goal : item) : [...(current.goals ?? []), goal] }));
    flash(`Goal saved: ${goal.name}`);
  }
  function removeGoal(goal: Goal) {
    if (!window.confirm(`Delete the goal "${goal.name}"?`)) return;
    setData(current => ({ ...current, goals: (current.goals ?? []).filter(item => item.id !== goal.id), deleted: markDeleted(current.deleted, [goal.id]) }));
  }
  /** A ticker's class applies to every position in it; an account's class covers its own balance. */
  function setAssetClass(item: AllocationItem, assetClass: AssetClass | undefined) {
    setData(current => item.kind === "ticker"
      ? { ...current, holdings: current.holdings.map(holding => tickerKey(holding.ticker) === item.id ? { ...holding, assetClass } : holding) }
      : { ...current, accounts: current.accounts.map(account => account.id === item.id ? { ...account, assetClass } : account) });
  }
  function setInflation(rate: number) {
    if (!Number.isFinite(rate)) return;
    setData(current => ({ ...current, inflationRate: rate }));
  }
  const savedToday = useMemo(() => (data.snapshots ?? []).some(item => item.date === dayStamp), [data.snapshots, dayStamp]);

  async function syncPrices(auto = false, only?: string[]) {
    const tickers = only ?? [...new Set(data.holdings.map(holding => holding.ticker.trim().toUpperCase()).filter(Boolean))];
    if (!tickers.length) { if (!auto) flash("Add a holding with a ticker first"); return; }
    const proxy = settingsRef.current.priceProxyUrl;
    if (!proxy) { if (!auto) { flash("Set your price proxy URL in Settings to look up prices"); setPanel("settings"); } return; }
    lastSyncAtRef.current = Date.now();
    setPricing(true);
    try {
      const payload = await fetchQuotes(tickers, proxy);
      const quotes = new Map(payload.quotes.map(quote => [quote.ticker, quote]));
      if (!quotes.size) { flash(`Price lookup failed: ${payload.errors[0] ?? "no quotes returned"}`); return; }
      setData(current => ({ ...current, lastPriceSync: today(), lastPriceSyncAt: new Date().toISOString(), holdings: current.holdings.map(holding => { const quote = quotes.get(holding.ticker.trim().toUpperCase()); return quote ? { ...holding, price: quote.price, priceUpdatedAt: quote.asOf, priceUpdatedAtTime: quote.asOfTime, priceBasis: quote.basis, previousClose: quote.previousClose, changePercent: quote.changePercent } : holding; }) }));
      const failed = payload.errors.length;
      flash(`${quotes.size} price${quotes.size === 1 ? "" : "s"} updated at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${failed ? ` · ${failed} not found` : ""}`);
    } catch (error) { flash(`Price lookup failed: ${error instanceof Error ? error.message : "unknown error"}`); }
    finally { setPricing(false); }
  }
  /** Looks up one symbol right after it is added or edited so values are never left at zero. */
  async function priceHolding(holdingId: string, ticker: string) {
    const symbol = ticker.trim().toUpperCase();
    if (!symbol) return;
    const proxy = settingsRef.current.priceProxyUrl;
    if (!proxy) { flash(`${symbol} saved. Set your price proxy URL in Settings to look up its price.`); return; }
    setPricing(true);
    try {
      const payload = await fetchQuote(symbol, proxy);
      setData(current => ({ ...current, holdings: current.holdings.map(holding => holding.id === holdingId ? { ...holding, price: payload.price, priceUpdatedAt: payload.asOf, priceUpdatedAtTime: payload.asOfTime, priceBasis: payload.basis, previousClose: payload.previousClose, changePercent: payload.changePercent } : holding) }));
      flash(`${payload.ticker} priced at ${priceText(payload.price)} · ${basisLabel(payload)}`);
    } catch (error) { flash(error instanceof Error ? error.message : `${symbol}: price lookup failed`); }
    finally { setPricing(false); }
  }
  function confirmDataFolderImport() {
    if (!folderPreview) return;
    const preview = folderPreview;
    setImporting(true);
    window.setTimeout(() => {
    const latest = new Map<string, SourceHistoryRow>(); const latestByAccount = new Map<string, SourceHistoryRow>();
    preview.rows.forEach(row => { latest.set(`${row.accountId}-${row.date}`, row); const prior = latestByAccount.get(row.accountId); if (!prior || row.date >= prior.date) latestByAccount.set(row.accountId, row); });
    setData(current => {
      const accounts = [...current.accounts]; const liabilities = [...current.liabilities];
      latestByAccount.forEach(latestRow => { const name = latestRow.accountName; if (latestRow.debt) { const existing = liabilities.find(item => item.id === latestRow.accountId); if (existing) existing.balance = Math.abs(latestRow.balance); else liabilities.push({ id: latestRow.accountId, name, institution: preview.institution, balance: Math.abs(latestRow.balance), rate: 0 }); } else { const existing = accounts.find(item => item.id === latestRow.accountId); if (existing) { if (!existing.cashConfigured) existing.balance = latestRow.balance; } else accounts.push({ id: latestRow.accountId, name, institution: preview.institution, type: sourceIsProperty(name) ? "property" : "other", balance: latestRow.balance, color: sourceIsProperty(name) ? "#d8ae75" : "#8aa9e8", expectedAnnualReturn: 0 }); } });
      const snapshotMap = new Map((current.accountSnapshots ?? []).map(row => [`${row.accountId}-${row.date}`, row]));
      latest.forEach((row, key) => snapshotMap.set(key, { accountId: row.accountId, date: row.date, balance: row.balance }));
      return { ...current, accounts, liabilities, accountSnapshots: [...snapshotMap.values()].sort((a, b) => a.date.localeCompare(b.date)), deleted: markRevived(current.deleted, [...latestByAccount.keys()]) };
    });
    setFolderPreview(null);
    setImporting(false);
    flash(`Imported ${preview.names.length} accounts from ${preview.files.length} file${preview.files.length === 1 ? "" : "s"}`);
    }, 0);
  }
  function exportCsv() {
    const cell = (value: unknown) => { const text = value === undefined || value === null ? "" : String(value); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
    const line = (cells: unknown[]) => cells.map(cell).join(",");
    const rows = ["type,id,name,institution,accountType,balance,rate,accountId,ticker,quantity,costBasis,price",
      ...data.accounts.map(a => line(["account", a.id, a.name, a.institution, a.type, a.balance, "", "", "", "", "", ""])),
      ...data.liabilities.map(l => line(["liability", l.id, l.name, l.institution, "", l.balance, l.rate, "", "", "", "", ""])),
      ...data.holdings.map(h => line(["holding", h.id, "", "", "", "", "", h.accountId, h.ticker, h.quantity, h.costBasis, h.price]))];
    downloadFile(`net-worth-positions-${today()}.csv`, rows.join("\n"), "text/csv");
  }
  function exportBackup() {
    downloadFile(`net-worth-backup-${today()}.json`, JSON.stringify(toEnvelope(data), null, 1), "application/json");
    flash("Backup downloaded");
  }
  function importBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed: ReturnType<typeof parseEnvelope>;
      try { parsed = parseEnvelope(String(reader.result)); } catch (error) { flash(`Backup not imported: ${error instanceof Error ? error.message : "unreadable file"}`); return; }
      const { data: incoming, updatedAt } = parsed;
      const summary = `${incoming.accounts.length} accounts, ${incoming.liabilities.length} debts, ${incoming.holdings.length} holdings, ${incoming.accountSnapshots.length.toLocaleString()} history rows${updatedAt ? `, saved ${new Date(updatedAt).toLocaleString()}` : ""}`;
      if (!window.confirm(`Replace ALL data on this device with this backup?\n\n${summary}\n\nTip: export a backup of the current data first if you might need it.`)) return;
      setLoadFailed(false);
      setData(incoming);
      flash("Backup imported");
    };
    reader.readAsText(file);
  }
  function importCsv(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader();
    reader.onload = () => {
      const lines = String(reader.result).split(/\r?\n/).slice(1).filter(Boolean); const imported: Partial<TrackerData> = { accounts: [], liabilities: [], holdings: [] };
      lines.forEach(line => { const cells = parseCsvLine(line).map(cell => cell.trim()); if (cells[0] === "account") imported.accounts?.push({ id: cells[1], name: cells[2], institution: cells[3], type: (cells[4] || "other") as AccountType, balance: Number(cells[5]), color: "#8aa9e8" }); if (cells[0] === "liability") imported.liabilities?.push({ id: cells[1], name: cells[2], institution: cells[3], balance: Number(cells[5]), rate: Number(cells[6]) }); if (cells[0] === "holding") imported.holdings?.push({ id: cells[1], accountId: cells[7], ticker: cells[8], quantity: Number(cells[9]), costBasis: Number(cells[10]), price: Number(cells[11]) }); });
      const accountSnapshots = (imported.accounts ?? []).reduce((all, account) => upsertAccountSnapshot(all, account.id, today(), account.balance), [...(data.accountSnapshots ?? [])]);
      setData(current => {
        const importedAccounts = new Map((imported.accounts ?? []).map(account => [account.id, account]));
        const importedLiabilities = new Map((imported.liabilities ?? []).map(item => [item.id, item]));
        const importedHoldings = new Map((imported.holdings ?? []).map(item => [item.id, item]));
        // Imported rows update the fields the CSV carries and keep everything else (forecast settings, asset class, price stamps).
        return { ...current, accounts: [...current.accounts.map(account => importedAccounts.has(account.id) ? { ...account, ...importedAccounts.get(account.id), color: account.color } : account), ...[...importedAccounts.values()].filter(account => !current.accounts.some(existing => existing.id === account.id))], liabilities: [...current.liabilities.map(item => importedLiabilities.has(item.id) ? { ...item, ...importedLiabilities.get(item.id) } : item), ...[...importedLiabilities.values()].filter(item => !current.liabilities.some(existing => existing.id === item.id))], holdings: [...current.holdings.map(item => importedHoldings.has(item.id) ? { ...item, ...importedHoldings.get(item.id) } : item), ...[...importedHoldings.values()].filter(item => !current.holdings.some(existing => existing.id === item.id))], accountSnapshots, deleted: markRevived(current.deleted, [...importedAccounts.keys(), ...importedLiabilities.keys(), ...importedHoldings.keys()]) };
      });
      setNotice("CSV imported; existing records preserved"); setTimeout(() => setNotice(""), 2500);
    }; reader.readAsText(file); event.target.value = "";
  }
  function importAccountHistory(event: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])].filter(file => file.name.toLowerCase().endsWith(".csv"));
    if (!files.length) { if (event.target.files?.length) flash("No .csv files found in that selection"); event.target.value = ""; return; }
    const input = event.target;
    let completed = 0; const allRows: SourceHistoryRow[] = []; const errors: string[] = []; const sourceNames = new Set<string>(); const fileNames: string[] = [];
    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => {
        const lines = String(reader.result).split(/\r?\n/).filter(Boolean);
        if (lines[0]?.trim().toLowerCase() !== "date,balance,account") { errors.push(`${file.name}: header must be Date,Balance,Account`); }
        lines.slice(1).forEach((line, index) => {
          const [dateText, balanceText, accountName] = parseCsvLine(line).map(cell => cell.trim());
          const date = parseSourceDate(dateText); const parsedBalance = Number(balanceText); const debt = sourceIsDebt(accountName ?? "", data.liabilities);
          if (!date || Number.isNaN(Date.parse(`${date}T12:00:00`))) errors.push(`${file.name} row ${index + 2}: invalid date`);
          if (!Number.isFinite(parsedBalance)) errors.push(`${file.name} row ${index + 2}: invalid balance`);
          if (!accountName) errors.push(`${file.name} row ${index + 2}: missing account`);
          if (date && Number.isFinite(parsedBalance) && accountName) { sourceNames.add(accountName); allRows.push({ accountId: normalizeName(accountName), accountName, date, balance: debt ? -Math.abs(parsedBalance) : parsedBalance, debt }); }
        });
        fileNames.push(file.name);
        completed += 1;
        if (completed !== files.length) return;
        input.value = "";
        if (errors.length) { flash(`${errors.length} import error${errors.length === 1 ? "" : "s"}: ${errors.slice(0, 2).join(" · ")}`); return; }
        // An account recorded only as negative balances is a debt even if its name does not say so.
        const negativeOnly = new Set([...sourceNames].filter(name => { const rows = allRows.filter(row => row.accountName === name); return rows.some(row => row.balance < 0) && rows.every(row => row.balance <= 0); }));
        allRows.forEach(row => { if (!row.debt && negativeOnly.has(row.accountName)) row.debt = true; });
        setFolderPreview({ rows: allRows, names: [...sourceNames], files: fileNames, institution: "Imported history", title: "Review CSV import" });
      };
      reader.readAsText(file);
    });
  }
  return <main className="min-h-screen">
    <header className="border-b border-[#e7ebef] bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-5"><div className="flex min-w-0 items-center gap-3"><div className="shrink-0 rounded-xl bg-[#17212b] p-2 text-white"><TrendingUp size={20} /></div><div className="min-w-0"><div className="truncate text-base font-bold sm:text-lg">Net Worth Tracker</div><div className="hidden text-xs text-[#718096] sm:block">Your private wealth dashboard</div></div></div><div className="flex shrink-0 items-center gap-1 text-sm text-[#718096] sm:gap-2"><span title={savedToday ? `Today's figures are recorded in your history (${dayStamp})` : "History is recorded automatically once your accounts load"} className="hidden items-center gap-2 rounded-lg px-3 py-2 text-xs md:flex"><span className={`h-2 w-2 rounded-full ${savedToday ? "bg-[#66c9a0]" : "bg-[#d7dde3]"}`} />{savedToday ? "History saved today" : "Saving history…"}</span><button onClick={() => setPanel("settings")} title={syncInfo.error ?? syncInfo.detail ?? "Sync settings"} aria-label={`Sync: ${syncInfo.text}`} className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs hover:bg-[#f7f8fa] sm:px-3"><span className={`h-2 w-2 shrink-0 rounded-full ${syncInfo.kind === "ok" ? "bg-[#66c9a0]" : syncInfo.kind === "err" ? "bg-[#e07a6f]" : syncInfo.kind === "warn" || syncInfo.kind === "busy" ? "bg-[#e8c98f]" : "bg-[#d7dde3]"}`} /><span className="hidden sm:inline">{syncInfo.text}</span></button><DataMenu importFolder={importAccountHistory} importHistoryFiles={importAccountHistory} importPositions={importCsv} importBackup={importBackup} openExport={() => setPanel("export")} openRestore={() => setPanel("restore")} downloadTemplate={() => downloadFile("account-history-template.csv", "Date,Balance,Account\n2026-01-31,8420,checking\n", "text/csv")} openSettings={() => setPanel("settings")} /></div></div></header>
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8"><div className="mb-6"><p className="mb-1 text-sm text-[#718096]">{greeting()}</p><h1 className="text-3xl font-bold tracking-tight">Your net worth</h1></div>
      <div className="mb-7 grid items-start gap-4 md:grid-cols-3"><div className="md:col-span-2 min-w-0">{focusAccount ? <NetWorthChart key={focusAccount.id} series={chartSeries(accountSeries, accountWindows)} view={chartView} onViewChange={changeChartView} window={accountWindows?.current ?? { start: null, end: "" }} previous={accountWindows?.previous ?? null} years={chartYears} label={focusIsDebt ? `${focusAccount.name} owed` : focusAccount.name} goodWhenDown={focusIsDebt} onBack={() => setFocusAccountId(null)} note={chartNote} settings={realToggle} /> : <NetWorthChart series={chartSeries(netWorthSeries, netWorthWindows)} view={chartView} onViewChange={changeChartView} window={netWorthWindows?.current ?? { start: null, end: "" }} previous={netWorthWindows?.previous ?? null} years={chartYears} note={chartNote} settings={realToggle} />}</div><div className="card p-6"><p className="text-sm text-[#718096]">Assets minus liabilities</p><div className="mt-5 space-y-4"><Metric label="Total assets" value={money(assets)} color="#66c9a0" /><Metric label="Total liabilities" value={money(debts)} color="#ee9b8c" /></div><div className="mt-5 h-2 overflow-hidden rounded-full bg-[#f0f2f4]"><div className="bar h-full" style={{ width: `${Math.min(100, assets / Math.max(1, assets + debts) * 100)}%` }} /></div></div></div>
      {!focusAccount && breakdown && <ChangeBreakdownCard breakdown={breakdown.single} comparison={breakdown.comparison} comparing={chartCompare && !!netWorthWindows?.previous} labels={periodLabels(chartRange, netWorthWindows?.previous ?? null)} real={real} decide={decideTransfer} />}
      {loadFailed && <div className="mb-6 rounded-xl border border-[#e0a3a0] bg-[#fdecea] p-4 text-sm"><p className="font-semibold text-[#8a2f2a]">Saved data could not be read</p><p className="mt-1 text-[#8a2f2a]">The demo dataset is shown below and <strong>nothing will be saved</strong> until this is resolved, so your stored data is left intact. The unreadable copy was preserved under the <code>nest-egg-data.corrupt</code> browser key. Re-import from your data folder to rebuild.</p></div>}
      <nav className="mb-6 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-sm">{([["accounts", "Accounts & debts"], ["holdings", "Holdings"], ["allocation", "Allocation"], ["forecast", "Forecast"], ["goals", "Goals"]] as const).map(([value, label]) => <button key={value} onClick={() => setTab(value)} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium ${tab === value ? "tab-active" : "tab"}`}>{label}</button>)}</nav>
      {tab === "accounts" && <Accounts data={data} assets={assets} open={(kind, item) => { setModal(kind); setEditing(item ?? null); }} remove={remove} focus={focusOnAccount} focusedId={focusAccountId} catchUp={catchUpLiability} confirm={confirmBalance} move={() => { setModal("transfer"); setEditing(null); }} />}
      {tab === "holdings" && <Holdings data={data} refresh={() => void syncPrices()} pricing={pricing} open={(item) => { setModal("holding"); setEditing(item ?? null); }} openTicker={setTickerEdit} remove={remove} />}
      {tab === "allocation" && <AllocationTab data={data} setClass={setAssetClass} />}
      {tab === "forecast" && <Forecast data={data} real={real} inflation={inflation} setReal={toggleReal} setInflation={setInflation} />}
      {tab === "goals" && <GoalsTab data={data} real={real} inflation={inflation} today={dayStamp} saveGoal={saveGoal} removeGoal={removeGoal} />}
    </div>
    {notice && <div className="fixed bottom-5 left-1/2 -translate-x-1/2 rounded-lg bg-[#17212b] px-4 py-3 text-sm text-white shadow-lg">{notice}</div>}
    {folderPreview && <Modal title={folderPreview.title} close={() => { if (!importing) setFolderPreview(null); }}><div className="space-y-4"><p className="text-sm text-[#718096]">The following CSV files are ready to merge. Accounts and dates that are not present in the import are left untouched.</p><div className="grid grid-cols-3 gap-2"><div className="rounded-lg bg-[#f7f8fa] p-3 text-center"><strong className="block text-xl">{folderPreview.files.length}</strong><span className="text-xs text-[#718096]">files</span></div><div className="rounded-lg bg-[#f7f8fa] p-3 text-center"><strong className="block text-xl">{folderPreview.names.length}</strong><span className="text-xs text-[#718096]">accounts</span></div><div className="rounded-lg bg-[#f7f8fa] p-3 text-center"><strong className="block text-xl">{folderPreview.rows.length.toLocaleString()}</strong><span className="text-xs text-[#718096]">rows</span></div></div>{importConflicts && importConflicts.changed > 0 ? <div className="rounded-lg border border-[#e8c98f] bg-[#fdf6e7] p-3 text-sm"><p className="font-semibold text-[#8a6417]">Warning: {importConflicts.changed.toLocaleString()} existing dated balance{importConflicts.changed === 1 ? "" : "s"} will be overwritten</p><p className="mt-1 text-[#8a6417]">Dates {importConflicts.earliest} to {importConflicts.latest} already hold a different value and will be replaced by the imported numbers. This cannot be undone.</p><ul className="mt-2 space-y-0.5 text-xs text-[#8a6417]">{importConflicts.accounts.slice(0, 5).map(([name, count]) => <li key={name}>{name}: {count.toLocaleString()} date{count === 1 ? "" : "s"}</li>)}{importConflicts.accounts.length > 5 && <li>+{importConflicts.accounts.length - 5} more accounts</li>}</ul></div> : <p className="rounded-lg bg-[#eef6f2] p-3 text-sm text-[#2f8d68]">No existing values will be changed{importConflicts && importConflicts.identical > 0 ? `; ${importConflicts.identical.toLocaleString()} rows already match` : ""}.</p>}<div className="max-h-28 overflow-y-auto rounded-lg border border-[#e7ebef] p-3 text-sm">{folderPreview.files.map(file => <div key={file} className="py-1 text-[#718096]">{file}</div>)}</div>{importing && <p className="rounded-lg bg-[#eef6f2] p-3 text-sm text-[#2f8d68]">Importing and saving {folderPreview.rows.length.toLocaleString()} rows...</p>}<div className="flex justify-end gap-2"><button disabled={importing} onClick={() => setFolderPreview(null)} className="rounded-lg border border-[#e7ebef] px-4 py-2 text-sm disabled:opacity-50">Cancel</button><button disabled={importing} onClick={confirmDataFolderImport} className={`rounded-lg px-4 py-2 text-sm text-white disabled:opacity-50 ${importConflicts && importConflicts.changed > 0 ? "bg-[#b9762f]" : "bg-[#17212b]"}`}>{importing ? "Importing..." : importConflicts && importConflicts.changed > 0 ? "Overwrite and import" : "Confirm import"}</button></div></div></Modal>}
    {tickerEdit && <Modal title={`${tickerEdit} expected return`} close={() => setTickerEdit(null)}><TickerForm ticker={tickerEdit} data={data} save={saveTickerReturn} /></Modal>}
    {panel === "settings" && <Modal wide title="Settings" close={() => setPanel(null)}><SettingsForm settings={settings} status={syncInfo} onSave={saveAppSettings} onSyncNow={() => void runSync(true)} onDisconnect={disconnectSync} /></Modal>}
    {panel === "restore" && <Modal wide title="Restore an earlier version" close={() => setPanel(null)}><RestorePanel github={settings.github} current={data} restore={(restored, savedAt) => { setLoadFailed(false); setData(restored); setPanel(null); flash(`Restored the version saved ${new Date(savedAt).toLocaleString()}`); }} /></Modal>}
    {panel === "export" && <Modal wide title="Export data" close={() => setPanel(null)}><ExportPanel data={data} exportPositions={exportCsv} exportBackup={exportBackup} notify={flash} /></Modal>}
    {modal && <Modal wide={modal === "account"} title={modal === "transfer" ? "Move funds" : `${editing ? "Edit" : "Add"} ${modal}`} close={closeModal}>{modal === "account" && <AccountForm item={editing as Account | null} data={data} save={saveAccount} />}{modal === "liability" && <LiabilityForm item={editing as Liability | null} save={saveLiability} />}{modal === "holding" && <HoldingForm item={editing as Holding | null} data={data} save={saveHolding} />}{modal === "transfer" && <MoveFundsForm data={data} save={saveTransfer} />}</Modal>}
  </main>;
}
