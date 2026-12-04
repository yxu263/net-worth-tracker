import { describe, expect, it } from "vitest";
import { markDeleted, mergeData } from "@/lib/backup";
import { applyHoldingEdits, editBasis, groupHoldings, type HoldingDraft } from "@/lib/holdings";
import { healFutureDates, snapshotCurrent, withSnapshot } from "@/lib/snapshots";
import { findImportConflicts, parseCsvLine, parseSourceDate, sourceIsDebt } from "@/lib/source-import";
import { lastChanged, staleness } from "@/lib/stale";
import type { Account, Holding, TrackerData } from "@/lib/types";

const account = (id: string, over: Partial<Account> = {}): Account => ({ id, name: id, institution: "", type: "cash", balance: 100, color: "", ...over });
const holding = (id: string, over: Partial<Holding> = {}): Holding => ({ id, accountId: "brk", ticker: "VTI", quantity: 1, costBasis: 100, price: 200, ...over });
const empty: TrackerData = { accounts: [], liabilities: [], holdings: [], snapshots: [], accountSnapshots: [] };

describe("snapshots", () => {
  it("records totals once per day and is idempotent", () => {
    const data = { ...empty, accounts: [account("chk")], liabilities: [{ id: "card", name: "Card", institution: "", balance: 40, rate: 0 }] };
    const twice = withSnapshot(withSnapshot(data, "2026-05-01"), "2026-05-01");
    expect(twice.snapshots).toEqual([{ date: "2026-05-01", assets: 100, liabilities: 40, netWorth: 60 }]);
    expect(twice.accountSnapshots).toHaveLength(2);
    expect(twice.accountSnapshots.find(row => row.accountId === "card")?.balance).toBe(-40);
    expect(snapshotCurrent(twice, "2026-05-01")).toBe(true);
    expect(snapshotCurrent({ ...twice, accounts: [account("chk", { balance: 101 })] }, "2026-05-01")).toBe(false);
  });

  it("moves future-dated rows onto today unless today already has one", () => {
    const data = { ...empty, snapshots: [{ date: "2026-05-02", assets: 1, liabilities: 0, netWorth: 1 }], accountSnapshots: [{ accountId: "a", date: "2026-05-02", balance: 1 }, { accountId: "b", date: "2026-05-01", balance: 5 }, { accountId: "b", date: "2026-05-03", balance: 9 }] };
    const { data: healed, healed: count } = healFutureDates(data, "2026-05-01");
    expect(count).toBe(3);
    expect(healed.snapshots.map(row => row.date)).toEqual(["2026-05-01"]);
    expect(healed.accountSnapshots).toEqual([{ accountId: "a", date: "2026-05-01", balance: 1 }, { accountId: "b", date: "2026-05-01", balance: 5 }]);
  });
});

describe("sync merge", () => {
  it("keeps records from both sides and lets the winner decide conflicts", () => {
    const local = { ...empty, accounts: [account("a", { balance: 1 }), account("onlyLocal")] };
    const remote = { ...empty, accounts: [account("a", { balance: 2 }), account("onlyRemote")] };
    expect(mergeData(local, remote, true).accounts.map(item => item.id).sort()).toEqual(["a", "onlyLocal", "onlyRemote"]);
    expect(mergeData(local, remote, true).accounts.find(item => item.id === "a")?.balance).toBe(1);
    expect(mergeData(local, remote, false).accounts.find(item => item.id === "a")?.balance).toBe(2);
  });

  it("keeps a deletion from either side, with its history and holdings", () => {
    const remote = { ...empty, accounts: [account("brk")], holdings: [holding("h")], accountSnapshots: [{ accountId: "brk", date: "2026-01-01", balance: 1 }] };
    const local = { ...empty, deleted: markDeleted(undefined, ["brk"], "2026-02-01T00:00:00Z") };
    const merged = mergeData(local, remote, false);
    expect([merged.accounts, merged.holdings, merged.accountSnapshots]).toEqual([[], [], []]);
  });
});

describe("cost basis boxes", () => {
  const row = { quantity: "10", costBasis: "1000" };
  it("typing an average sets the total", () => expect(editBasis(row, "avg", "12.5").costBasis).toBe("125"));
  it("changing shares keeps a typed average", () => expect(editBasis(editBasis(row, "avg", "12.5"), "quantity", "20").costBasis).toBe("250"));
  it("changing shares keeps a typed total", () => expect(editBasis(editBasis(row, "total", "900"), "quantity", "20").costBasis).toBe("900"));
});

describe("holding edits", () => {
  const draft = (over: Partial<HoldingDraft>): HoldingDraft => ({ id: "n", ticker: "", quantity: "1", costBasis: "0", isNew: true, ...over });
  it("a new holding inherits price and return from the same ticker elsewhere", () => {
    const existing = [holding("old", { accountId: "ira", ticker: "VXUS", price: 60, expectedAnnualReturn: 7 })];
    const result = applyHoldingEdits(existing, "brk", [draft({ ticker: " vxus ", quantity: "3", costBasis: "150" })], []);
    expect(result.holdings.find(item => item.id === "n")).toMatchObject({ ticker: "VXUS", quantity: 3, costBasis: 150, price: 60, expectedAnnualReturn: 7 });
    expect(result.unpricedTickers).toEqual([]);
  });

  it("reports unknown tickers as unpriced, ignores blank rows and removes deleted ones", () => {
    const result = applyHoldingEdits([holding("gone")], "brk", [draft({ ticker: "NEW" }), draft({ id: "blank" })], ["gone"]);
    expect(result.holdings.map(item => item.id)).toEqual(["n"]);
    expect(result.unpricedTickers).toEqual(["NEW"]);
  });

  it("groups tickers case-insensitively, largest first", () => {
    const groups = groupHoldings([holding("a", { ticker: "bnd", price: 10 }), holding("b", { ticker: "VTI" }), holding("c", { ticker: "vti ", accountId: "ira" })]);
    expect(groups.map(group => [group.ticker, group.quantity])).toEqual([["VTI", 2], ["BND", 1]]);
  });
});

describe("CSV import", () => {
  it("parses quoted cells", () => expect(parseCsvLine('2026-01-01,"1,234.50","Joe ""J"""')).toEqual(["2026-01-01", "1,234.50", 'Joe "J"']));
  it("reads ISO and US dates", () => {
    expect(parseSourceDate("2026-03-04")).toBe("2026-03-04");
    expect(parseSourceDate("3/4/2026")).toBe("2026-03-04");
    expect(parseSourceDate("March 4")).toBeNull();
  });
  it("detects debts by name or existing liability", () => {
    expect(sourceIsDebt("Home Mortgage")).toBe(true);
    expect(sourceIsDebt("Visa", [{ id: "visa", name: "Visa", institution: "", balance: 0, rate: 0 }])).toBe(true);
    expect(sourceIsDebt("Checking")).toBe(false);
  });
  it("counts only changed balances as conflicts", () => {
    const rows = [{ accountId: "a", accountName: "A", date: "2026-01-01", balance: 5, debt: false }, { accountId: "a", accountName: "A", date: "2026-01-02", balance: 6, debt: false }];
    const result = findImportConflicts(rows, [{ accountId: "a", date: "2026-01-01", balance: 5 }, { accountId: "a", date: "2026-01-02", balance: 7 }]);
    expect(result).toMatchObject({ changed: 1, identical: 1, earliest: "2026-01-02", accounts: [["A", 1]] });
  });
});

describe("stale balances", () => {
  const rows = [{ accountId: "a", date: "2026-01-01", balance: 1 }, { accountId: "a", date: "2026-02-01", balance: 2 }, { accountId: "a", date: "2026-03-01", balance: 2 }];
  it("dates the last change, not repeated daily snapshots", () => expect(lastChanged("a", rows)).toBe("2026-02-01"));
  it("is stale only past the limit", () => {
    expect(staleness(account("a"), rows, "2026-03-03", 30)).toBeNull();
    expect(staleness(account("a"), rows, "2026-03-04", 30)).toEqual({ asOf: "2026-02-01", days: 31 });
  });
  it("a newer confirmation clears it", () => expect(staleness(account("a", { balanceAsOf: "2026-03-02" }), rows, "2026-03-04", 30)).toBeNull());
});
