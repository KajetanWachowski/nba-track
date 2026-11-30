/**
 * Test historyczny kuponów: dla każdego dnia z części testowej ostatniego backtestu budujemy kupony tymi samymi regułami
 * co dziś (dodatnie EV, stawki w jednostkach, value w Petardzie, kupony dodatkowe; tylko rynki, na których model wygrał
 * z rynkiem), po kursach otwarcia DraftKings, i liczymy wynik w jednostkach.
 */
import { latestBacktest } from "./backtest";
import { buildCouponSet, COUPON_TARGETS, type LegLike } from "./coupons";
import { netProfit } from "./books";
import { getDb } from "./db";

interface Row { game_id: string; day: string; subject_id: string; market: string; line: number; open_price: number; open_under: number | null; cal_prob: number | null; actual: number }

export interface CouponHistory {
  days: number;
  byTarget: { key: string; title: string; coupons: number; won: number; avgOdds: number; avgProb: number; profit: number; roi: number }[];
  legs: { n: number; won: number };
}

export function couponHistory(): CouponHistory | null {
  const bt = latestBacktest();
  const db = getDb();
  const run = db.prepare("SELECT MAX(run_id) AS id FROM backtest_rows").get() as { id: number | null };
  if (!bt || !run.id) return null;
  const rows = db
    .prepare(`SELECT r.game_id, g.day, r.subject_id, r.market, r.line, r.open_price, r.open_under, r.cal_prob, r.actual
      FROM backtest_rows r JOIN games g ON g.id = r.game_id
      WHERE r.run_id = ? AND r.fold = 'test' AND r.market NOT IN ('ml','spread','total') AND r.open_under IS NOT NULL AND r.cal_prob IS NOT NULL`)
    .all(run.id) as unknown as Row[];
  if (!rows.length) return null;
  const proven = (m: string) => {
    const s = bt.byMarket?.[m];
    return !!s && s.n >= 100 && s.logLossCal < s.logLossMarket;
  };
  type Leg = LegLike & { win: boolean };
  const byDay = new Map<string, Leg[]>();
  for (const r of rows) {
    if (!proven(r.market)) continue;
    const over = r.cal_prob! >= 0.5;
    const p = over ? r.cal_prob! : 1 - r.cal_prob!;
    const price = over ? r.open_price : r.open_under!;
    if (p < 0.4 || price < 1.4 || p * price - 1 < 0 || r.actual === r.line) continue;
    const leg: Leg = { id: `${r.game_id}|${r.subject_id}|${r.market}|${r.line}`, gameId: r.game_id, price, modelProb: p, win: over ? r.actual > r.line : r.actual < r.line };
    (byDay.get(r.day) ?? byDay.set(r.day, []).get(r.day)!).push(leg);
  }
  const acc = new Map([...COUPON_TARGETS.map((t) => t.key), "extra"].map((k) => [k, { coupons: 0, won: 0, odds: 0, prob: 0, profit: 0, staked: 0 }]));
  let legsN = 0, legsWon = 0;
  for (const legs of byDay.values()) {
    // jeden zakład na zawodnika: najwyższa szansa
    const best = new Map<string, Leg>();
    for (const l of legs) {
      const k = l.id.split("|").slice(0, 2).join("|");
      const cur = best.get(k);
      if (!cur || l.modelProb > cur.modelProb) best.set(k, l);
    }
    const all = [...best.values()].map((l) => ({ ...l, book: "dk", subjectId: l.id.split("|")[1] }));
    const cands = all.filter((l) => l.modelProb >= 0.52).sort((a, b) => b.modelProb - a.modelProb).slice(0, 30);
    const valueCands = all.filter((l) => l.modelProb * l.price - 1 >= 0.04).sort((a, b) => b.modelProb * b.price - a.modelProb * a.price).slice(0, 30);
    for (const c of buildCouponSet(cands, valueCands)) {
      const a = acc.get(c.kind.startsWith("kupon-extra") ? "extra" : c.target.key)!;
      const won = c.legs.every((l) => l.win);
      a.coupons++;
      a.odds += c.odds;
      a.prob += c.prob;
      if (won) a.won++;
      a.profit += netProfit(c.stake, c.odds, won, "superbet"); // po podatku 12%
      a.staked += c.stake;
      legsN += c.legs.length;
      legsWon += c.legs.filter((l) => l.win).length;
    }
  }
  return {
    days: byDay.size,
    byTarget: [...COUPON_TARGETS.map((t) => ({ key: t.key, title: t.title })), { key: "extra", title: "Kupony dodatkowe" }].map((t) => {
      const a = acc.get(t.key)!;
      return { key: t.key, title: t.title, coupons: a.coupons, won: a.won, avgOdds: a.coupons ? a.odds / a.coupons : 0, avgProb: a.coupons ? a.prob / a.coupons : 0, profit: a.profit, roi: a.staked ? a.profit / a.staked : 0 };
    }),
    legs: { n: legsN, won: legsWon },
  };
}
