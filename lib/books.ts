/** Bookmaker catalogue and Polish betting-tax handling. */
import { getMeta, setMeta } from "./db";

export interface BookInfo {
  key: string;
  title: string;
  country: "pl" | "us" | "intl";
}

export const PL_BOOKS: BookInfo[] = [
  { key: "superbet", title: "Superbet", country: "pl" },
  { key: "betclic", title: "Betclic", country: "pl" },
  { key: "betfan", title: "Betfan", country: "pl" },
];

/** Polish books that can also arrive from OddsPapi but are not in the manual-entry form. */
const EXTRA_PL: BookInfo[] = [
  { key: "fortuna", title: "Fortuna", country: "pl" },
  { key: "sts", title: "STS", country: "pl" },
  { key: "forbet", title: "Forbet", country: "pl" },
];

export const bookTitle = (key: string) => [...PL_BOOKS, ...EXTRA_PL].find((b) => b.key === key)?.title ?? key;
export const isPolishBook = (key: string) => [...PL_BOOKS, ...EXTRA_PL].some((b) => b.key === key.toLowerCase());

/**
 * Polish licensed bookmakers deduct a 12% turnover tax from the stake, so a price d pays as if it
 * were d × 0.88. Off by default (user's choice); can be enabled globally with per-book exceptions
 * for "tax-free" promotions.
 */
export interface TaxSettings {
  enabled: boolean;
  rate: number;
  exempt: string[]; // book keys whose promotion covers the tax
}

export const DEFAULT_TAX: TaxSettings = { enabled: false, rate: 0.12, exempt: [] };

export function getTaxSettings(): TaxSettings {
  return { ...DEFAULT_TAX, ...(getMeta<Partial<TaxSettings>>("plTax") ?? {}) };
}

export function saveTaxSettings(t: TaxSettings) {
  setMeta("plTax", t);
}

/** Effective decimal price after the stake tax, for Polish books when the tax setting is on. */
export function effectivePrice(book: string, dec: number, tax = getTaxSettings()): number {
  if (!tax.enabled || !isPolishBook(book) || tax.exempt.includes(book.toLowerCase())) return dec;
  return dec * (1 - tax.rate);
}

/**
 * Wynik w jednostkach PO PODATKU (12% od stawki): wygrana = stawka × (kurs × 0,88 − 1), przegrana = −stawka.
 * Liczone zawsze (niezależnie od przełącznika podatku) — chyba że bukmacher jest na liście „bez podatku” w ustawieniach.
 * Kupon płaci podatek raz, od stawki całego kuponu: `rawOdds` to iloczyn kursów bez podatku.
 */
export function netFactor(book: string, tax = getTaxSettings()): number {
  return tax.exempt.includes(book.toLowerCase()) ? 1 : 1 - tax.rate;
}
export function netProfit(stake: number, rawOdds: number, won: boolean, book: string, tax = getTaxSettings()): number {
  return won ? stake * (rawOdds * netFactor(book, tax) - 1) : -stake;
}
