import { describe, expect, it } from "vitest";
import { accountModel, projectAccountSeries } from "@/lib/forecast";
import { simulateAssetRange } from "@/lib/monte-carlo";
import type { Account, Holding } from "@/lib/types";

const account: Account = { id: "a", name: "Brokerage", institution: "", type: "investment", balance: 0, color: "", cashConfigured: true, monthlyContribution: 500 };
const stock: Holding = { id: "h", accountId: "a", ticker: "VTI", name: "", quantity: 100, price: 200, costBasis: 20_000, assetClass: "usStocks", expectedAnnualReturn: 7 } as Holding;

describe("market range simulation", () => {
  it("gives the same answer for the same seed", () => {
    const models = [accountModel(account, [stock])];
    expect(simulateAssetRange(models, 5, { runs: 100, seed: 7 })).toEqual(simulateAssetRange(models, 5, { runs: 100, seed: 7 }));
  });

  it("collapses to the plain forecast when nothing is volatile", () => {
    const savings: Account = { id: "s", name: "Savings", institution: "", type: "savings", balance: 10_000, color: "", expectedAnnualReturn: 4, monthlyContribution: 100 };
    const range = simulateAssetRange([accountModel(savings, [])], 3, { runs: 20 });
    const plain = projectAccountSeries(savings, [], 3);
    range.forEach((point, year) => {
      expect(point.low).toBeCloseTo(plain[year], 6);
      expect(point.high).toBeCloseTo(plain[year], 6);
    });
  });

  it("widens with time and centres near the expected path", () => {
    const range = simulateAssetRange([accountModel(account, [stock])], 10, { runs: 1_000 });
    const plain = projectAccountSeries(account, [stock], 10);
    expect(range[0].low).toBeCloseTo(range[0].high, 6);
    expect(range[10].high - range[10].low).toBeGreaterThan(range[1].high - range[1].low);
    expect(range[10].low).toBeLessThan(plain[10]);
    expect(range[10].high).toBeGreaterThan(plain[10]);
    // Lognormal: the median sits a little under the average path, but not far.
    expect(range[10].median / plain[10]).toBeGreaterThan(0.85);
    expect(range[10].median / plain[10]).toBeLessThan(1.02);
  });
});
