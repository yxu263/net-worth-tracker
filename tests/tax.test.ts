import { describe, expect, it } from "vitest";
import { taxableIfCashedOut } from "@/lib/tax";
import type { TrackerData } from "@/lib/types";

const data: TrackerData = {
  accounts: [
    { id: "k401", name: "401k", institution: "", type: "retirement", balance: 100_000, color: "" },
    { id: "roth", name: "Roth", institution: "", type: "retirement", taxTreatment: "roth", balance: 50_000, color: "" },
    { id: "brk", name: "Brokerage", institution: "", type: "investment", balance: 0, color: "", cashConfigured: true },
    { id: "old", name: "Old brokerage", institution: "", type: "investment", balance: 5_000, color: "" },
    { id: "chk", name: "Checking", institution: "", type: "cash", balance: 9_000, color: "" }
  ],
  holdings: [
    { id: "a", accountId: "brk", ticker: "VTI", quantity: 10, price: 300, costBasis: 2_000 },
    { id: "b", accountId: "brk", ticker: "BND", quantity: 10, price: 70, costBasis: 900 },
    { id: "c", accountId: "brk", ticker: "X", quantity: 5, price: 10 },
    { id: "d", accountId: "roth", ticker: "VTI", quantity: 10, price: 300, costBasis: 1 }
  ],
  liabilities: [], snapshots: [], accountSnapshots: []
} as TrackerData;

describe("taxable if cashed out", () => {
  it("counts pre-tax balances in full and only net taxable gains", () => {
    const result = taxableIfCashedOut(data);
    expect(result.pretaxBalance).toBe(100_000);
    expect(result.gain).toBe(1_000 - 200);
    expect(result.total).toBe(100_800);
    expect(result.unknown).toBe(2);
  });

  it("counts a net loss as zero", () => {
    const loss = { ...data, accounts: data.accounts.slice(2), holdings: [{ id: "a", accountId: "brk", ticker: "VTI", quantity: 1, price: 50, costBasis: 100 }] } as TrackerData;
    expect(taxableIfCashedOut(loss).total).toBe(0);
  });
});