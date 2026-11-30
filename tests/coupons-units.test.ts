import { describe, expect, it } from "vitest";
import { buildCoupon, buildCouponSet, COUPON_TARGETS, couponStake } from "@/lib/coupons";

const leg = (id: string, gameId: string, price: number, p: number, book = "Superbet", subjectId = id) => ({ id, gameId, price, modelProb: p, book, subjectId });

describe("kupony w jednostkach", () => {
  const pew = COUPON_TARGETS[0];
  it("Pewniaczek ma kurs co najmniej 3 i dodatnie EV", () => {
    const c = buildCoupon([leg("a", "g1", 1.8, 0.6), leg("b", "g2", 1.85, 0.6), leg("c", "g3", 1.75, 0.6)], pew)!;
    expect(c.odds).toBeGreaterThanOrEqual(3);
    expect(c.ev).toBeGreaterThanOrEqual(pew.minEv);
  });
  it("bez dodatniego EV kuponu nie ma (nie gramy na siłę)", () => {
    expect(buildCoupon([leg("a", "g1", 1.8, 0.53), leg("b", "g2", 1.8, 0.53)], pew)).toBeNull();
  });
  it("jeden bukmacher i różne mecze w kuponie", () => {
    const c = buildCoupon([leg("a", "g1", 1.8, 0.62, "Superbet"), leg("b", "g2", 1.8, 0.62, "Betclic"), leg("c", "g3", 1.8, 0.6, "Superbet"), leg("d", "g1", 1.9, 0.6, "Superbet")], pew)!;
    expect(new Set(c.legs.map((l) => l.book)).size).toBe(1);
    expect(new Set(c.legs.map((l) => l.gameId)).size).toBe(c.legs.length);
  });
  it("stawka rośnie z przewagą i trzyma się granic 0,5–1,5 × bazowej", () => {
    expect(couponStake(0.34, 3, 5)).toBe(2.5); // mała przewaga (Kelly 1%) → minimum
    expect(couponStake(0.36, 3, 5)).toBe(4); // Kelly 4% → 0,8 × bazowej
    expect(couponStake(0.5, 3, 5)).toBe(7.5); // duża → maksimum
    expect(couponStake(0.4, 3, 5)).toBeGreaterThan(couponStake(0.36, 3, 5) - 0.01);
  });
  it("zestaw: bez powtórek nóg, kupony dodatkowe tylko przy dobrej ofercie", () => {
    const legs = Array.from({ length: 8 }, (_, i) => leg(`l${i}`, `g${i}`, 1.8 + (i % 3) * 0.1, 0.6));
    const set = buildCouponSet(legs);
    const ids = set.flatMap((c) => c.legs.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of set) expect(c.ev).toBeGreaterThan(0);
  });
});

import { baseStakeOf } from "@/lib/daily-picks";
describe("stawki starszych kuponów (bez zapisanej stawki)", () => {
  it("rodzaje mapowane na obecne odpowiedniki", () => {
    expect(baseStakeOf("kupon-pewniaczek")).toBe(5);
    expect(baseStakeOf("kupon-bezpieczny")).toBe(5);
    expect(baseStakeOf("kupon-zloty")).toBe(3);
    expect(baseStakeOf("kupon-sredni")).toBe(3);
    expect(baseStakeOf("kupon-petarda")).toBe(1.5);
    expect(baseStakeOf("kupon-odwazny")).toBe(1.5);
  });
});
