import { describe, expect, it } from "vitest";
import { amortize, expectedBalance, payoffMonths, projectAccountSeries } from "@/lib/forecast";
import { accountTotal, unrealized } from "@/lib/values";
import type { Account, Holding, Liability } from "@/lib/types";

const loan = (over: Partial<Liability> = {}): Liability => ({ id: "m", name: "Mortgage", institution: "", balance: 100_000, rate: 6, monthlyPayment: 1_000, ...over });
const holding = (over: Partial<Holding> = {}): Holding => ({ id: "h", accountId: "a", ticker: "VTI", quantity: 10, costBasis: 1_000, price: 150, ...over });

describe("debt payoff", () => {
  it("matches the closed-form payoff month count", () => {
    const schedule = amortize(loan(), 30, true);
    expect(schedule.payoffMonths).toBe(payoffMonths(loan()));
    expect(schedule.balances.at(-1)).toBe(0);
  });

  it("first month applies payment minus interest", () => {
    expect(amortize(loan(), 1, true).balances[1]).toBeCloseTo(100_000 - (1_000 - 500), 6);
  });

  it("flags a payment that never covers interest", () => {
    const shortfall = loan({ monthlyPayment: 400 });
    expect(amortize(shortfall, 5).interestOnlyShortfall).toBe(true);
    expect(payoffMonths(shortfall)).toBeNull();
  });

  it("counts extra payments", () => {
    expect(payoffMonths(loan({ extraMonthly: 500 }))!).toBeLessThan(payoffMonths(loan())!);
  });

  it("projects a stale balance forward by whole months only", () => {
    expect(expectedBalance(loan(), "2026-01-15", "2026-02-14")).toBeNull();
    expect(expectedBalance(loan(), "2026-01-15", "2026-03-15")?.months).toBe(2);
  });
});

describe("account projection", () => {
  const base: Account = { id: "a", name: "A", institution: "", type: "investment", balance: 1_000, color: "" };
  it("compounds an imported total at its annual rate", () => {
    expect(projectAccountSeries({ ...base, expectedAnnualReturn: 12 }, [], 2)[1]).toBeCloseTo(1_120, 6);
  });
  it("adds monthly contributions and stops them after the set years", () => {
    const series = projectAccountSeries({ ...base, monthlyContribution: 100, contributionYears: 1 }, [], 3);
    expect(series).toEqual([1_000, 2_200, 2_200, 2_200]);
  });
  it("steps contributions up on each anniversary", () => {
    expect(projectAccountSeries({ ...base, balance: 0, monthlyContribution: 100, contributionGrowth: true, contributionGrowthRate: 10 }, [], 2)[2]).toBeCloseTo(1_200 + 1_320, 6);
  });
  it("grows a composed account from each holding's own return and splits deposits by weight", () => {
    const linked = [holding({ id: "x", quantity: 10, price: 100, expectedAnnualReturn: 10 }), holding({ id: "y", quantity: 10, price: 300, expectedAnnualReturn: 0 })];
    const composed = { ...base, balance: 50, cashConfigured: true };
    expect(projectAccountSeries(composed, linked, 1)[1]).toBeCloseTo(50 + 1_100 + 3_000, 6);
    const funded = projectAccountSeries({ ...composed, monthlyContribution: 100 }, linked, 1)[1];
    expect(funded).toBeGreaterThan(50 + 1_100 + 3_000 + 1_200);
    expect(funded).toBeLessThan(50 + 1_100 + 3_000 + 1_200 + 300 * 0.1);
  });
  it("keeps deposits as cash when targeted there", () => {
    const linked = [holding({ quantity: 10, price: 100, expectedAnnualReturn: 0 })];
    expect(projectAccountSeries({ ...base, balance: 0, cashConfigured: true, monthlyContribution: 100, contributionTarget: "cash" }, linked, 1)[1]).toBeCloseTo(2_200, 6);
  });
  it("lets property depreciate but never below zero", () => {
    const home: Account = { ...base, type: "property", balance: 100_000, cashConfigured: true, expectedAnnualReturn: -150, monthlyContribution: 500 };
    expect(projectAccountSeries(home, [], 1)).toEqual([100_000, 0]);
  });
});

describe("unrealized gain", () => {
  it("sums gains and leaves out holdings with no cost or price", () => {
    const result = unrealized([holding(), holding({ id: "b", costBasis: 2_000, price: 100 }), holding({ id: "c", costBasis: 0 }), holding({ id: "d", price: 0 })]);
    expect(result).toMatchObject({ cost: 3_000, value: 2_500, gain: -500, counted: 2, missing: 2 });
  });

  it("has no percent when nothing is counted", () => {
    expect(unrealized([holding({ costBasis: 0 })]).percent).toBeNull();
  });
});

describe("account total", () => {
  const account: Account = { id: "a", name: "Brokerage", institution: "", type: "investment", balance: 5_000, color: "" };
  it("is the stored balance until composed", () => expect(accountTotal(account, [holding()])).toBe(5_000));
  it("is cash plus linked holdings once composed", () => {
    expect(accountTotal({ ...account, cashConfigured: true }, [holding(), holding({ id: "x", accountId: "other" })])).toBe(5_000 + 1_500);
  });
});
