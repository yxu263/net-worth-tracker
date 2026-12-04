import { describe, expect, it } from "vitest";
import { changeBreakdown } from "@/lib/change-breakdown";
import type { TrackerData } from "@/lib/types";

const data = (extra: Partial<TrackerData> = {}): TrackerData => ({
  accounts: [
    { id: "chk", name: "Checking", institution: "", type: "cash", balance: 0, color: "" },
    { id: "ira", name: "IRA", institution: "", type: "retirement", balance: 0, color: "", monthlyContribution: 500 },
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
const line = (result: ReturnType<typeof changeBreakdown>, key: string) => result?.lines.find(item => item.key === key)?.value;

describe("net worth change breakdown", () => {
  it("splits the change by source and sums to the total", () => {
    const result = changeBreakdown(data(), "ytd", "2026-07-01")!;
    expect(result.start).toBe("2026-01-01");
    expect(line(result, "debt")).toBe(2_000);
    expect(line(result, "cash")).toBe(500);
    expect(line(result, "added")).toBe(2_000);
    const deposits = line(result, "deposits")!;
    expect(deposits).toBeCloseTo(500 * 6, -2);
    expect(line(result, "market")).toBeCloseTo(3_000 - deposits, 6);
    expect(result.total).toBeCloseTo(2_000 + 500 + 2_000 + 3_000, 6);
  });

  it("reports investments as one line when no contributions are set", () => {
    const plain = data();
    plain.accounts[1].monthlyContribution = 0;
    const result = changeBreakdown(plain, "ytd", "2026-07-01")!;
    expect(line(result, "investments")).toBe(3_000);
    expect(line(result, "deposits")).toBeUndefined();
  });

  it("starts at the first record for all time and needs a span", () => {
    expect(changeBreakdown(data(), "all", "2026-07-01")!.start).toBe("2025-06-01");
    expect(changeBreakdown(data({ accountSnapshots: [] }), "30d", "2026-07-01")).toBeNull();
  });
});
