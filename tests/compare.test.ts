import { describe, expect, it } from "vitest";
import { compareBreakdown } from "@/lib/change-breakdown";
import { dateRangeLabel } from "@/lib/format";
import { buildNetWorthSeries, isRangeKey, periodLabels, previousWindow, rangeWindow, sliceWindow, yearOptions } from "@/lib/history";
import type { TrackerData } from "@/lib/types";

describe("chart windows", () => {
  it("covers calendar years and custom dates, capped at the latest record", () => {
    expect(rangeWindow("y2025", "2026-06-15")).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(rangeWindow("y2026", "2026-06-15")).toEqual({ start: "2026-01-01", end: "2026-06-15" });
    expect(rangeWindow("custom", "2026-06-15", { from: "2026-09-01", to: "2026-02-01" })).toEqual({ start: "2026-02-01", end: "2026-06-15" });
    expect(isRangeKey("y2024")).toBe(true);
    expect(isRangeKey("y20")).toBe(false);
    expect(yearOptions("2023-05-01", "2026-06-15").map(option => option.key)).toEqual(["y2025", "y2024", "y2023"]);
  });

  it("compares with the same days last year, last month, or the equal span before", () => {
    expect(previousWindow("ytd", { start: "2026-01-01", end: "2026-06-15" })).toEqual({ start: "2025-01-01", end: "2025-06-15" });
    expect(previousWindow("mtd", { start: "2026-03-01", end: "2026-03-31" })).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(previousWindow("30d", { start: "2026-05-16", end: "2026-06-15" })).toEqual({ start: "2026-04-16", end: "2026-05-16" });
    expect(previousWindow("all", { start: null, end: "2026-06-15" })).toBeNull();
  });

  it("ends a past window on its last day with the carried balance", () => {
    const series = [{ date: "2024-06-01", value: 100 }, { date: "2025-03-01", value: 150 }, { date: "2026-02-01", value: 300 }];
    expect(sliceWindow(series, rangeWindow("y2025", "2026-02-01"))).toEqual([{ date: "2025-01-01", value: 100 }, { date: "2025-03-01", value: 150 }, { date: "2025-12-31", value: 150 }]);
  });
});

describe("change comparison", () => {
  const data: TrackerData = {
    accounts: [
      { id: "ira", name: "IRA", institution: "", type: "retirement", balance: 0, color: "" },
      { id: "new", name: "New", institution: "", type: "savings", balance: 0, color: "" }
    ],
    liabilities: [], holdings: [], snapshots: [],
    accountSnapshots: [
      { accountId: "ira", date: "2024-12-31", balance: 10_000 },
      { accountId: "ira", date: "2025-06-30", balance: 12_000 },
      { accountId: "ira", date: "2025-12-31", balance: 13_000 },
      { accountId: "ira", date: "2026-06-30", balance: 12_500 },
      { accountId: "new", date: "2026-03-01", balance: 4_000 }
    ]
  };

  it("lines up each account's change in both periods", () => {
    const last = buildNetWorthSeries(data.accountSnapshots!, [])!.at(-1)!.date;
    const current = rangeWindow("ytd", last);
    const result = compareBreakdown(data, current, previousWindow("ytd", current)!)!;
    expect(result.current.total).toBe(3_500);
    expect(result.previous.total).toBe(2_000);
    expect(result.lines.map(line => [line.label, line.value, line.previous])).toEqual([["New", 4_000, null], ["IRA", -500, 2_000]]);
  });
});

describe("period labels", () => {
  it("names calendar years and to-date periods, and formats ranges compactly", () => {
    expect(periodLabels("y2025", { start: "2024-01-01", end: "2024-12-31" })).toEqual({ current: "2025", previous: "2024" });
    expect(periodLabels("ytd", { start: "2025-01-01", end: "2025-06-15" })).toEqual({ current: "This year", previous: "Last year" });
    expect(periodLabels("90d", null)).toEqual({ current: "This period", previous: "Previous" });
    expect(dateRangeLabel("2025-01-01", "2025-12-31")).toBe("Jan 1 \u2013 Dec 31, 2025");
    expect(dateRangeLabel("2025-12-04", "2026-03-01")).toBe("Dec 4, 2025 \u2013 Mar 1, 2026");
  });
});