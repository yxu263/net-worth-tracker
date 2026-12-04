import { stepAccount, type AccountModel, type Bucket } from "./forecast";
import type { AssetClass } from "./types";

/** Typical annual volatility (standard deviation of returns) for each asset class. */
export const annualVolatility: Record<AssetClass | "unknown", number> = {
  usStocks: 0.16, intlStocks: 0.17, bonds: 0.06, cash: 0, realEstate: 0.1, other: 0.15, unknown: 0.15
};
/** How strongly each class moves with the overall stock market (0 = independently). */
const marketLink: Record<AssetClass | "unknown", number> = {
  usStocks: 0.9, intlStocks: 0.8, bonds: 0.2, cash: 0, realEstate: 0.4, other: 0.8, unknown: 0.8
};
const classes = Object.keys(annualVolatility) as (AssetClass | "unknown")[];

export type RangePoint = { low: number; median: number; high: number };

/** Small seeded generator (mulberry32) so the same data always gives the same range. */
export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(random: () => number) {
  const u = Math.max(random(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const position = (sorted.length - 1) * p;
  const below = Math.floor(position);
  const above = Math.min(sorted.length - 1, below + 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

/**
 * Simulates the combined value of the given accounts many times with random monthly returns
 * and returns, for each year 0..years, the 10th, 50th and 90th percentile. Each bucket keeps
 * its expected return as the average; its class sets how much it swings and how closely it
 * follows the market. Deposits and their schedule are the same as in the plain forecast.
 */
export function simulateAssetRange(models: AccountModel[], years: number, options: { runs?: number; seed?: number; low?: number; high?: number } = {}): RangePoint[] {
  const runs = Math.max(1, Math.round(options.runs ?? 500));
  const low = options.low ?? 0.1;
  const high = options.high ?? 0.9;
  const months = Math.max(0, Math.round(years * 12));
  const random = seededRandom(options.seed ?? 1);
  const perYear: number[][] = Array.from({ length: years + 1 }, () => []);

  // Lognormal monthly growth whose average equals 1 + the bucket's expected monthly rate.
  const prepared = models.map(model => model.buckets.map(bucket => {
    const key = bucket.assetClass ?? "unknown";
    const sigma = annualVolatility[key] / Math.sqrt(12);
    return { key, sigma, drift: bucket.monthlyRate > -1 ? Math.log(1 + bucket.monthlyRate) - sigma * sigma / 2 : null };
  }));

  const used = classes.filter(key => prepared.some(buckets => buckets.some(bucket => bucket.key === key && bucket.sigma > 0)));

  for (let run = 0; run < runs; run += 1) {
    // One shock per class per month, so holdings of the same class rise and fall together.
    const shocks = Array.from({ length: months }, () => {
      const market = normal(random);
      const byClass = {} as Record<string, number>;
      for (const key of used) { const link = marketLink[key]; byClass[key] = link * market + Math.sqrt(1 - link * link) * normal(random); }
      return byClass;
    });
    const total = new Array(years + 1).fill(0) as number[];
    models.forEach((model, modelIndex) => {
      const factor = (bucket: Bucket, index: number, month: number) => {
        const { key, sigma, drift } = prepared[modelIndex][index];
        if (drift === null) return 0;
        return sigma === 0 ? 1 + bucket.monthlyRate : Math.exp(drift + sigma * shocks[month][key]);
      };
      stepAccount(model, years, false, factor).forEach((value, year) => { total[year] += Math.max(0, value); });
    });
    total.forEach((value, year) => perYear[year].push(value));
  }

  return perYear.map(values => {
    const sorted = values.sort((a, b) => a - b);
    return { low: percentile(sorted, low), median: percentile(sorted, 0.5), high: percentile(sorted, high) };
  });
}
