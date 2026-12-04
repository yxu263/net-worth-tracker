import { describe, expect, it } from "vitest";
import { changeBreakdown, MIN_NAMED } from "@/lib/change-breakdown";
import { buildNetWorthSeries, sliceSeries } from "@/lib/history";
import { mergeData } from "@/lib/backup";
import { applyTransfer } from "@/lib/transfers";
import type { TrackerData } from "@/lib/types";

const data = (extra: Partial<TrackerData> = {}): TrackerData => ({
  accounts: [
    { id: "chk", name: "Checking", institution: "", type: "cash", balance: 0, color: "" },
    { id: "ira", name: "IRA", institution: "", type: "retirement", balance: 0, color: "" },
    { id: "new", name: "New", institution: "", type: "savings", balance: 0, color: "" }
  ],
  liabilities: [{ id: "car", name: "Car", institution: "", balance: 0, rate: 5 }],
  holdings: [], snapshots: [],
  accountSnapshots: [
    { accountId: "chk", date: "2026-01-01", balance: 1_000 },
    { accountId: "chk", date: "2026-03-01", balance: 1_500 },
    { accountId: "ira", date: "2025-06-01", balance: 10_000 },
    { accountId: "ira", date: "2026-07-01", balance: 13_000 },
    { accountId: "car", date: "2026-01-01", balance: -8_000 },
    { accountId: "car", date: "2026-06-30", balance: -6_000 },
    { accountId: "new", date: "2026-05-01", balance: 2_000 }
  ],
  ...extra
});
const sum = (result: NonNullable<ReturnType<typeof changeBreakdown>>) => result.lines.reduce((total, item) => total + item.value, 0);

describe("net worth change breakdown", () => {
  it("lists each account by size of change and sums to the total", () => {
    const result = changeBreakdown(data(), "ytd")!;
    expect(result.start).toBe("2026-01-01");
    expect(result.lines.map(line => [line.label, line.value])).toEqual([["IRA", 3_000], ["Car", 2_000], ["New", 2_000], ["Checking", 500]]);
    expect(result.lines.find(line => line.label === "Car")?.note).toBe("debt paid down");
    expect(result.lines.find(line => line.label === "New")?.note).toBe("newly tracked");
    expect(sum(result)).toBeCloseTo(result.total, 6);
  });

  it("ranks large losses by size and groups small movers into others", () => {
    const accounts = Array.from({ length: 9 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, institution: "", type: "cash" as const, balance: 0, color: "" }));
    const moves = [-9_000, 8_000, 5_000, 4_000, 3_000, 2_000, 150, -100, 50];
    const accountSnapshots = moves.flatMap((move, i) => [{ accountId: `a${i}`, date: "2026-01-01", balance: 10_000 }, { accountId: `a${i}`, date: "2026-02-01", balance: 10_000 + move }]);
    const result = changeBreakdown({ accounts, liabilities: [], holdings: [], snapshots: [], accountSnapshots }, "all")!;
    expect(result.lines[0]).toMatchObject({ label: "A0", value: -9_000 });
    expect(result.lines).toHaveLength(MIN_NAMED + 1);
    const others = result.lines.at(-1)!;
    expect(others.label).toBe("4 other accounts");
    expect(others.value).toBe(2_100);
    expect(others.note).toBe("+$2,200 up, \u2212$100 down");
    expect(sum(result)).toBeCloseTo(result.total, 6);
  });

  it("matches the chart series in today's dollars and with saved totals", () => {
    const sample = data({ snapshots: [{ date: "2026-07-01", netWorth: 20_000 }] as TrackerData["snapshots"] });
    const series = buildNetWorthSeries(sample.accountSnapshots, sample.snapshots);
    const convert = (value: number, date: string) => value * (date < "2026-04-01" ? 1.1 : 1);
    for (const range of ["30d", "ytd", "all"] as const) {
      const points = sliceSeries(series, range);
      const result = changeBreakdown(sample, range, convert)!;
      expect(result.start).toBe(points[0].date);
      expect(result.total).toBeCloseTo(convert(points.at(-1)!.value, points.at(-1)!.date) - convert(points[0].value, points[0].date), 6);
      expect(sum(result)).toBeCloseTo(result.total, 6);
    }
  });

  it("starts at the first record for all time and needs a span", () => {
    expect(changeBreakdown(data(), "all")!.start).toBe("2025-06-01");
    expect(changeBreakdown(data({ accountSnapshots: [] }), "30d")).toBeNull();
  });

  const moving = (): TrackerData => ({
    accounts: [
      { id: "old", name: "Old brokerage", institution: "", type: "investment", balance: 0, color: "" },
      { id: "new", name: "New brokerage", institution: "", type: "investment", balance: 0, color: "" },
      { id: "chk", name: "Checking", institution: "", type: "cash", balance: 5_000, color: "", cashConfigured: true }
    ],
    liabilities: [{ id: "car", name: "Car", institution: "", balance: 3_000, rate: 5 }],
    holdings: [], snapshots: [],
    accountSnapshots: [
      { accountId: "old", date: "2026-01-01", balance: 100_000 },
      { accountId: "chk", date: "2026-01-01", balance: 5_000 },
      { accountId: "car", date: "2026-01-01", balance: -3_000 },
      { accountId: "old", date: "2026-02-01", balance: 1_000 },
      { accountId: "new", date: "2026-02-03", balance: 99_500 },
      { accountId: "old", date: "2026-03-01", balance: 1_100 },
      { accountId: "new", date: "2026-03-01", balance: 101_000 }
    ]
  });

  it("leaves out an unrecorded transfer to a new account", () => {
    const result = changeBreakdown(moving(), "all")!;
    expect(result.detected).toBe(1);
    expect(result.moved).toBe(99_000);
    expect(result.lines.map(line => [line.label, Math.round(line.value)])).toEqual([["New brokerage", 2_000], ["Old brokerage", 100]]);
    expect(result.lines[0].note).toBe("newly tracked \u00b7 excludes $99,000 moved in");
    expect(sum(result)).toBeCloseTo(result.total, 6);
  });

  it("names more than five accounts when each moved at least 10% of all movement", () => {
    const accounts = Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, institution: "", type: "cash" as const, balance: 0, color: "" }));
    const moves = [1_500, -1_400, 1_300, 1_200, 1_100, 1_000, 100];
    const accountSnapshots = moves.flatMap((move, i) => [{ accountId: `a${i}`, date: "2026-01-01", balance: 10_000 }, { accountId: `a${i}`, date: "2026-02-01", balance: 10_000 + move }]);
    const result = changeBreakdown({ accounts, liabilities: [], holdings: [], snapshots: [], accountSnapshots }, "all")!;
    expect(result.lines.map(line => line.label)).toEqual(["A0", "A1", "A2", "A3", "A4", "A5", "A6"]);
  });

  it("names more accounts until the others add up to under 10% of all movement", () => {
    const moves = [3_000, -2_000, 1_000, 1_000, 1_000, 600, -700, 600, 100, 100];
    const accounts = moves.map((_, i) => ({ id: `b${i}`, name: `B${i}`, institution: "", type: "cash" as const, balance: 0, color: "" }));
    const accountSnapshots = moves.flatMap((move, i) => [{ accountId: `b${i}`, date: "2026-01-01", balance: 10_000 }, { accountId: `b${i}`, date: "2026-02-01", balance: 10_000 + move }]);
    const result = changeBreakdown({ accounts, liabilities: [], holdings: [], snapshots: [], accountSnapshots }, "all")!;
    expect(result.lines).toHaveLength(8);
    expect(result.lines[7]).toMatchObject({ label: "3 other accounts", value: 800 });
  });

  it("asks about a same-day pair 1-3% apart and remembers the answer", () => {
    const sample = moving();
    sample.accountSnapshots = sample.accountSnapshots.map(row => row.accountId === "new" && row.date === "2026-02-03" ? { ...row, date: "2026-02-01", balance: 97_000 } : row);
    const asked = changeBreakdown(sample, "all")!;
    expect(asked.detected).toBe(0);
    expect(asked.pending).toEqual([{ fromId: "old", toId: "new", fromName: "Old brokerage", toName: "New brokerage", date: "2026-02-01", out: 99_000, in: 97_000 }]);
    const yes = changeBreakdown({ ...sample, transfers: [{ id: "y", date: "2026-02-01", fromId: "old", toId: "new", amount: 97_000 }] }, "all")!;
    expect([yes.pending.length, yes.recorded, yes.moved]).toEqual([0, 1, 97_000]);
    const no = changeBreakdown({ ...sample, transfers: [{ id: "n", date: "2026-02-01", fromId: "old", toId: "new", amount: 97_000, ignored: true }] }, "all")!;
    expect([no.pending.length, no.recorded, no.moved]).toEqual([0, 0, 0]);
  });

  it("neither counts nor asks about pairs too far apart", () => {
    const sample = moving();
    sample.accountSnapshots = sample.accountSnapshots.map(row => row.accountId === "new" && row.date === "2026-02-03" ? { ...row, balance: 90_000 } : row);
    const result = changeBreakdown(sample, "all")!;
    expect([result.detected, result.pending.length]).toEqual([0, 0]);
  });

  it("applies Move funds to both balances and leaves it out exactly", () => {
    let sample = applyTransfer(moving(), { id: "t1", date: "2026-03-01", fromId: "chk", toId: "car", amount: 5_000 });
    expect(sample.liabilities[0].balance).toBe(0);
    expect(sample.accounts[2].balance).toBe(2_000);
    expect(sample.transfers).toEqual([{ id: "t1", date: "2026-03-01", fromId: "chk", toId: "car", amount: 3_000 }]);
    expect(sample.accountSnapshots).toContainEqual({ accountId: "car", date: "2026-03-01", balance: -0 });
    sample = applyTransfer(sample, { id: "t2", date: "2026-03-01", fromId: "chk", toId: "chk", amount: 10 });
    expect(sample.transfers).toHaveLength(1);
    const result = changeBreakdown(sample, "all")!;
    expect(result.recorded).toBe(1);
    expect(result.lines.find(line => line.label === "Car")).toBeUndefined();
    expect(result.lines.find(line => line.label === "Checking")).toBeUndefined();
    expect(sum(result)).toBeCloseTo(result.total, 6);
  });

  it("keeps transfers from both devices when syncing", () => {
    const a = { ...moving(), transfers: [{ id: "t1", date: "2026-03-01", fromId: "chk", toId: "car", amount: 1 }] };
    const b = { ...moving(), transfers: [{ id: "t2", date: "2026-03-02", fromId: "chk", toId: "car", amount: 2 }] };
    expect(mergeData(a, b, true).transfers?.map(item => item.id).sort()).toEqual(["t1", "t2"]);
  });
});