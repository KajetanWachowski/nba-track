import { describe, expect, it } from "vitest";
import { buildCoupon, buildCouponSet, COUPON_TARGETS } from "@/lib/coupons";

const leg = (id: string, gameId: string, price: number, p: number, book = "Superbet", subjectId = id) => ({ id, gameId, price, modelProb: p, book, subjectId });
const T = (key: string) => COUPON_TARGETS.find((t) => t.key === key)!;

describe("kupony dnia — nowy system", () => {
  it("bez Petardy; kurs każdego kuponu co najmniej 2,5", () => {
    expect(COUPON_TARGETS.some((t) => t.key === "petarda")).toBe(false);
    for (const t of COUPON_TARGETS) expect(t.min).toBeGreaterThanOrEqual(2.5);
  });
  it("Pewniaczek: 2 nogi, kurs od 2,5 (bez górnej granicy), każda noga z przewagą (EV ≥ 3%) i szansą ≥ 55%", () => {
    const c = buildCoupon([leg("a", "g1", 1.8, 0.6), leg("b", "g2", 1.75, 0.62), leg("c", "g3", 1.7, 0.56)], T("pewniaczek"))!;
    expect(c.legs).toHaveLength(2);
    expect(c.odds).toBeGreaterThanOrEqual(2.5);
    expect(Number.isFinite(T("pewniaczek").max)).toBe(false);
    for (const l of c.legs) expect(l.modelProb * l.price - 1).toBeGreaterThanOrEqual(0.03);
  });
  it("nogi bez przewagi nad kursem nie wchodzą (lepiej brak kuponu niż kupon na siłę)", () => {
    // 0.55 × 1.85 = 1.0175 → EV 1,75% < 3%
    expect(buildCoupon([leg("a", "g1", 1.85, 0.55), leg("b", "g2", 1.85, 0.55)], T("pewniaczek"))).toBeNull();
  });
  it("wybór wg najwyższej łącznej szansy, nie najwyższego kursu", () => {
    const c = buildCoupon([leg("hi1", "g1", 1.62, 0.66), leg("hi2", "g2", 1.6, 0.66), leg("lo1", "g3", 1.95, 0.55), leg("lo2", "g4", 1.9, 0.56)], T("pewniaczek"))!;
    expect(c.legs.map((l) => l.id).sort()).toEqual(["hi1", "hi2"]);
  });
  it("z kilku zakładów na zawodnika bierze ten z największą przewagą, nie z najniższym kursem", async () => {
    const { couponCandidates } = await import("@/lib/coupons");
    const bet = (id: string, market: string, price: number, p: number) => ({
      id, gameId: "g1", subjectId: "s1", kind: "player", market, price, priceRaw: price, modelProb: p, playable: true, book: "Superbet",
      assessment: { category: "obserwuj", risks: [], stats: null, rankScore: 1 },
    }) as never;
    // Zb+As: kurs 1.70, szansa 63% → EV 7,1%; PRA: kurs 1.80, szansa 61% → EV 9,8%
    const c = couponCandidates([bet("ra", "ra", 1.7, 0.63), bet("pra", "pra", 1.8, 0.61)]);
    expect(c.map((x) => x.id)).toEqual(["pra"]);
  });
  it("zablokowany („Postawiłem”) kupon: jego rodzaj i nogi nie są używane przy budowaniu pozostałych", async () => {
    const { buildCouponsFrom } = await import("@/lib/coupons");
    const legs = Array.from({ length: 10 }, (_, i) => leg(`l${i}`, `g${i}`, 1.7 + (i % 3) * 0.08, 0.6 + (i % 2) * 0.02));
    const set = buildCouponsFrom(legs, { skipKinds: new Set(["kupon-pewniaczek"]), used: new Set(["l1", "l3"]) });
    expect(set.map((c) => c.kind)).not.toContain("kupon-pewniaczek");
    expect(set.flatMap((c) => c.legs.map((l) => l.id))).not.toEqual(expect.arrayContaining(["l1"]));
    expect(set.flatMap((c) => c.legs.map((l) => l.id))).not.toEqual(expect.arrayContaining(["l3"]));
  });
  it("jeden bukmacher i różne mecze w kuponie", () => {
    const c = buildCoupon([leg("a", "g1", 1.8, 0.62, "Superbet"), leg("b", "g2", 1.8, 0.62, "Betclic"), leg("c", "g3", 1.8, 0.6, "Superbet"), leg("d", "g1", 1.9, 0.6, "Superbet")], T("pewniaczek"))!;
    expect(new Set(c.legs.map((l) => l.book)).size).toBe(1);
    expect(new Set(c.legs.map((l) => l.gameId)).size).toBe(c.legs.length);
  });
  it("zestaw dnia: Pewniaczek, Celny dublet i Perełka bez powtórek nóg, stałe stawki 3/2/1 j.", () => {
    const legs = Array.from({ length: 10 }, (_, i) => leg(`l${i}`, `g${i}`, 1.7 + (i % 3) * 0.08, 0.6 + (i % 2) * 0.02));
    const set = buildCouponSet(legs);
    const ids = set.flatMap((c) => c.legs.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(set.map((c) => c.kind)).toEqual(["kupon-pewniaczek", "kupon-dublet", "kupon-perelka"]);
    expect(set.map((c) => c.stake)).toEqual([3, 2, 1]);
    for (const c of set) expect(c.legs).toHaveLength(2);
  });
});

import { baseStakeOf, legacyCouponStake } from "@/lib/daily-picks";
describe("stawki starszych kuponów (zapisanych bez stawki) — bez zmian w archiwum", () => {
  it("dawne stawki bazowe i reguła Kelly'ego", () => {
    expect(baseStakeOf("kupon-pewniaczek")).toBe(5);
    expect(baseStakeOf("kupon-bezpieczny")).toBe(5);
    expect(baseStakeOf("kupon-zloty")).toBe(3);
    expect(baseStakeOf("kupon-petarda")).toBe(1.5);
    expect(legacyCouponStake(0.34, 3, 5)).toBe(2.5);
    expect(legacyCouponStake(0.5, 3, 5)).toBe(7.5);
  });
});
