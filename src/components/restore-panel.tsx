"use client";

import { useEffect, useState } from "react";
import { fetchVersion, listVersions, VERSIONS_PER_PAGE, type RemoteVersion } from "@/lib/github-sync";
import { syncConfigured, type GitHubSettings } from "@/lib/settings";
import { isoDate } from "@/lib/date";
import type { TrackerData } from "@/lib/types";
import { money, totalAssets, totalDebts } from "@/lib/values";

type Preview = { version: RemoteVersion; data: TrackerData };

const netWorth = (data: TrackerData) => totalAssets(data) - totalDebts(data.liabilities);
const when = (date: string) => new Date(date).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const counts = (data: TrackerData) => `${data.accounts.length} accounts, ${data.liabilities.length} debts, ${data.holdings.length} holdings, ${data.accountSnapshots.length.toLocaleString()} history rows`;

/**
 * Lists earlier copies of the synced data file. Sync uploads every few seconds after a change,
 * so only the last copy saved on each day is offered.
 */
export default function RestorePanel({ github, current, restore }: { github: GitHubSettings; current: TrackerData; restore: (data: TrackerData, savedAt: string) => void }) {
  const configured = syncConfigured(github);
  const [versions, setVersions] = useState<RemoteVersion[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);

  const loadPage = async (next: number) => {
    setLoading(true); setError("");
    try {
      const batch = await listVersions(github, next);
      setVersions(list => [...list, ...batch]); setPage(next); setMore(batch.length === VERSIONS_PER_PAGE);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not list versions."); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (configured) void loadPage(1); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (version: RemoteVersion) => {
    setLoading(true); setError("");
    try { setPreview({ version, data: (await fetchVersion(github, version.commit)).data }); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Could not load that version."); }
    finally { setLoading(false); }
  };

  if (!configured) return <p className="text-sm text-[#718096]">Earlier versions come from GitHub sync: every change is saved as a new version in your data repository. Turn on sync in Settings to use this.</p>;

  const seen = new Set<string>();
  const daily = versions.filter(version => { const day = isoDate(new Date(version.date)); if (seen.has(day)) return false; seen.add(day); return true; });
  const latest = versions[0]?.commit;

  if (preview) {
    const then = netWorth(preview.data); const now = netWorth(current);
    return <div className="space-y-4 text-sm">
      <p className="font-medium">Version saved {when(preview.version.date)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-[#f7f8fa] p-3"><p className="text-xs uppercase tracking-wide text-[#718096]">That version</p><p className="text-lg font-semibold">{money(then)}</p><p className="text-xs text-[#718096]">{counts(preview.data)}</p></div>
        <div className="rounded-lg bg-[#f7f8fa] p-3"><p className="text-xs uppercase tracking-wide text-[#718096]">Now</p><p className="text-lg font-semibold">{money(now)}</p><p className="text-xs text-[#718096]">{counts(current)}</p></div>
      </div>
      <p className="text-xs text-[#718096]">Restoring replaces everything on this device with that version, then sync saves it as the newest version, so other devices get it too. Nothing is lost: today&apos;s data stays in the list and can be restored the same way.</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setPreview(null)} className="rounded-lg border border-[#e7ebef] px-3 py-2">Back</button>
        <button type="button" onClick={() => { if (window.confirm(`Replace all data with the version saved ${when(preview.version.date)}?`)) restore(preview.data, preview.version.date); }} className="rounded-lg bg-[#17212b] px-3 py-2 text-white">Restore this version</button>
      </div>
    </div>;
  }

  return <div className="space-y-3 text-sm">
    <p className="text-[#718096]">Every sync saves a version in your GitHub data repository. The last version of each day is listed; preview one to compare it with now.</p>
    {error && <p className="rounded-lg bg-[#fdecea] p-3 text-[#b95d57]">{error}</p>}
    <div className="divide-y divide-[#eef1f4] rounded-lg border border-[#e7ebef]">
      {daily.map(version => <div key={version.commit} className="flex items-center justify-between gap-3 px-3 py-2">
        <span>{when(version.date)}{version.commit === latest && <span className="ml-2 rounded-full bg-[#e6f5ee] px-2 py-0.5 text-xs text-[#2f7d5b]">current</span>}</span>
        <button type="button" disabled={loading} onClick={() => void open(version)} className="text-[#3b7fbd] disabled:opacity-50">Preview</button>
      </div>)}
      {!daily.length && !loading && !error && <p className="px-3 py-3 text-[#718096]">No saved versions yet.</p>}
    </div>
    <div className="flex items-center justify-between">
      <span className="text-xs text-[#a0aab5]">{loading ? "Loading…" : `${daily.length} day${daily.length === 1 ? "" : "s"} listed`}</span>
      {more && !loading && versions.length > 0 && <button type="button" onClick={() => void loadPage(page + 1)} className="rounded-lg border border-[#e7ebef] px-3 py-1.5 text-xs">Load older</button>}
    </div>
  </div>;
}
