import type { AccountSnapshot, Liability } from "@/lib/types";

export type SourceHistoryRow = { accountId: string; accountName: string; date: string; balance: number; debt: boolean };

export const parseCsvLine = (line: string) => {
  const cells: string[] = []; const pattern = /("([^"]|"")*"|[^,]*)(,|$)/g; let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) { cells.push((match[1] ?? "").replace(/^"|"$/g, "").replace(/""/g, '"')); if (match[3] === "") break; }
  return cells;
};
export const normalizeName = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const parseSourceDate = (value: string) => {
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
};
/** An imported account is a debt when its name says so, or when it already exists as a liability. */
export const debtPattern = /\b(debt|mortgage|loan|credit)\b/i;
export const sourceIsDebt = (name: string, liabilities: Liability[] = []) => {
  const key = normalizeName(name);
  return debtPattern.test(name) || liabilities.some(item => item.id === key || normalizeName(item.name) === key);
};
export const sourceIsProperty = (name: string) => name.trim().toLowerCase() === "home";

/** Existing dated balances an import would replace with a different number. */
export function findImportConflicts(rows: SourceHistoryRow[], existing: AccountSnapshot[]) {
  const current = new Map(existing.map(row => [`${row.accountId}-${row.date}`, row.balance]));
  const accounts = new Map<string, number>();
  let changed = 0; let identical = 0; let earliest = ""; let latest = "";
  for (const row of rows) {
    const previous = current.get(`${row.accountId}-${row.date}`);
    if (previous === undefined) continue;
    if (previous === row.balance) { identical += 1; continue; }
    changed += 1;
    accounts.set(row.accountName, (accounts.get(row.accountName) ?? 0) + 1);
    if (!earliest || row.date < earliest) earliest = row.date;
    if (!latest || row.date > latest) latest = row.date;
  }
  return { changed, identical, earliest, latest, accounts: [...accounts.entries()].sort((a, b) => b[1] - a[1]) };
}
