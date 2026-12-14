/**
 * Kupony dnia — cel: jak najwięcej jednostek na plusie po podatku 12% od stawki.
 *
 * Wnioski z backtestu (34 dni, kursy otwarcia DraftKings, nogi z różnych meczów; szczegóły w README/docs):
 *  - Podatek 12% zjada przewagę singli; na kuponie płaci się go raz, a przewaga nóg się mnoży — dlatego 2–3 nogi.
 *  - Każda noga musi mieć przewagę nad kursem (EV ≥ 3% wg skalibrowanego modelu), na rynku sprawdzonym w backteście.
 *  - Z kilku zakładów na tego samego zawodnika bierzemy ten z NAJWIĘKSZĄ PRZEWAGĄ nad kursem (EV), nie z najwyższą
 *    szansą: szansa po kalibracji opiera się głównie na kursie, więc „najwyższa szansa” = po prostu najniższy kurs.
 *    W backteście: +53,8 j. zamiast +30,3 j. (lepiej w obu okresach); wybór wg historii trafień był niestabilny.
 *  - Kombinację wybieramy wg NAJWYŻSZEJ ŁĄCZNEJ SZANSY spośród nóg z przewagą (wybór „wg wzrostu kapitału”
 *    brał dłuższe kursy i w teście przegrywał).
 *  - Kupony 4-nogowe za 7–16 (Petarda) przez 34 dni: 2 trafienia na 33, ok. −17 j. — usunięte.
 *  - Trójki (3,5–7) były niestabilne (−6,5 j. łącznie); najlepiej i w obu okresach na plusie wypadły same dublety:
 *    3 dublety 3/2/1 j. → +30,3 j. (dni testowe +18,9 j., wcześniejsze +11,4 j.).
 *
 *      Pewniaczek      2 nogi (szansa ≥ 55%, EV ≥ 3%)  kurs od 2,5    stawka 3 j.
 *      Celny dublet    jak wyżej, z kolejnych nóg               stawka 2 j.
 *      Perełka         jak wyżej, z kolejnych nóg               stawka 1 j.
 *  Gdy nie ma wystarczająco nóg z przewagą, kuponu nie ma (nie gramy na siłę).
 */
import type { BetEval } from "./engine";

export interface CouponTarget {
  key: string;
  title: string;
  min: number;
  max: number;
  minLegs: number;
  maxLegs: number;
  /** minimalny kurs i szansa pojedynczej nogi */
  minLegPrice: number;
  minLegP: number;
  /** minimalne EV pojedynczej nogi (przed podatkiem) */
  minLegEv: number;
  /** stawka w jednostkach */
  baseStake: number;
  /** krótki opis dla użytkownika */
  blurb?: string;
}

export const COUPON_TARGETS: CouponTarget[] = [
  { key: "pewniaczek", title: "Pewniaczek", min: 2.5, max: Infinity, minLegs: 2, maxLegs: 2, minLegPrice: 1.4, minLegP: 0.55, minLegEv: 0.03, baseStake: 3, blurb: "2 najpewniejsze typy z przewagą · kurs od 2,5" },
  { key: "dublet", title: "Celny dublet", min: 2.5, max: Infinity, minLegs: 2, maxLegs: 2, minLegPrice: 1.4, minLegP: 0.55, minLegEv: 0.03, baseStake: 2, blurb: "kolejne 2 typy z przewagą · kurs od 2,5" },
  { key: "perelka", title: "Perełka", min: 2.5, max: Infinity, minLegs: 2, maxLegs: 2, minLegPrice: 1.4, minLegP: 0.55, minLegEv: 0.03, baseStake: 1, blurb: "trzecia para z przewagą · mniejsza stawka" },
];

/** Stawka kuponu w jednostkach (stała dla rodzaju — szacunki szans są zbyt niepewne na zmienne stawki). */
export function couponStake(_prob: number, _odds: number, base: number): number {
  return base;
}

export interface LegLike { id: string; gameId: string; price: number; modelProb: number; book?: string; subjectId?: string }

export interface Coupon<L extends LegLike = BetEval> {
  target: CouponTarget;
  /** rodzaj zestawu: kupon-pewniaczek / kupon-dublet / kupon-perelka */
  kind: string;
  legs: L[];
  odds: number;
  prob: number;
  /** EV przed podatkiem wg modelu */
  ev: number;
  stake: number;
  allPlayable: boolean;
}

/** Kurs bez podatku (podatek liczony raz, od stawki kuponu). */
const rawPrice = (b: BetEval) => b.priceRaw ?? b.price;

/**
 * Kandydaci na nogi: zakłady zawodników z przewagą nad kursem (EV ≥ 3%), bez ryzyk krytycznych, bez zmiany roli przeciw
 * zakładowi, tylko na rynkach sprawdzonych w backteście. Jeden zakład na zawodnika — z największą przewagą (EV).
 */
export function couponCandidates(bets: BetEval[], opts: { onlyPlayable?: boolean; minProb?: number; minOdds?: number; minEv?: number; proven?: (market: string) => boolean } = {}): BetEval[] {
  const minProb = opts.minProb ?? 0.55; // jak próg nóg w kuponach — wybór na zawodnika tylko spośród nóg, które mogą wejść
  const minOdds = opts.minOdds ?? 1.4;
  const minEv = opts.minEv ?? 0.03;
  const byKey = new Map<string, BetEval>();
  for (const b of bets) {
    if (b.kind !== "player" || b.assessment.category === "odrzucone") continue;
    if (b.assessment.risks.some((r) => r.severity === "krytyczne")) continue;
    if (b.assessment.stats?.context.roleSwitchAgainst) continue;
    if (opts.proven && !opts.proven(b.market)) continue;
    const price = rawPrice(b);
    if (b.modelProb < minProb || price < minOdds || b.modelProb * price - 1 < minEv) continue;
    if (opts.onlyPlayable && !b.playable) continue;
    const cur = byKey.get(b.subjectId);
    if (!cur || b.modelProb * price > cur.modelProb * rawPrice(cur)) byKey.set(b.subjectId, b);
  }
  // nogi do kuponów liczymy na kursie bez podatku (podatek — raz, od stawki)
  return [...byKey.values()].map((b) => ({ ...b, price: rawPrice(b) })).sort((a, b) => b.modelProb - a.modelProb).slice(0, 30);
}

export function buildCoupon<L extends LegLike>(cands: L[], target: CouponTarget, exclude = new Set<string>()): Omit<Coupon<L>, "allPlayable" | "kind"> | null {
  const pool = cands.filter((b) => !exclude.has(b.id) && b.price >= target.minLegPrice && b.modelProb >= target.minLegP && b.modelProb * b.price - 1 >= target.minLegEv);
  let best: { legs: L[]; odds: number; prob: number } | null = null;
  const legs: L[] = [];
  const games = new Set<string>();
  const subjects = new Set<string>();
  const dfs = (start: number, odds: number, prob: number) => {
    if (odds >= target.min && odds <= target.max && legs.length >= target.minLegs) {
      // najwyższa łączna szansa; przy remisie — wyższy kurs
      if (!best || prob > best.prob + 1e-9 || (Math.abs(prob - best.prob) <= 1e-9 && odds > best.odds)) best = { legs: [...legs], odds, prob };
    }
    if (legs.length >= target.maxLegs || odds > target.max) return;
    for (let i = start; i < pool.length; i++) {
      const b = pool[i];
      if (games.has(b.gameId)) continue; // nogi z różnych meczów (te z jednego meczu są powiązane)
      if (legs.length && b.book !== legs[0].book) continue; // jeden kupon = jeden bukmacher
      if (b.subjectId && subjects.has(b.subjectId)) continue;
      legs.push(b);
      games.add(b.gameId);
      if (b.subjectId) subjects.add(b.subjectId);
      dfs(i + 1, odds * b.price, prob * b.modelProb);
      legs.pop();
      games.delete(b.gameId);
      if (b.subjectId) subjects.delete(b.subjectId);
    }
  };
  dfs(0, 1, 1);
  if (!best) return null;
  const b = best as { legs: L[]; odds: number; prob: number };
  return { target, legs: b.legs, odds: b.odds, prob: b.prob, ev: b.prob * b.odds - 1, stake: couponStake(b.prob, b.odds, target.baseStake) };
}

/** Kupony dnia (bez powtórek nóg); dla każdego rodzaju wybieramy bukmachera, u którego kupon ma najwyższą szansę. */
export function buildCouponsFrom<L extends LegLike>(cands: L[], opts: { skipKinds?: Set<string>; used?: Set<string> } = {}): Omit<Coupon<L>, "allPlayable">[] {
  // nogi i rodzaje już zablokowanych („postawionych”) kuponów nie są używane ponownie
  const used = new Set<string>(opts.used ?? []);
  const out: Omit<Coupon<L>, "allPlayable">[] = [];
  const books = [...new Set(cands.map((l) => l.book ?? ""))];
  for (const t of COUPON_TARGETS) {
    if (opts.skipKinds?.has(`kupon-${t.key}`)) continue;
    let best: Omit<Coupon<L>, "allPlayable" | "kind"> | null = null;
    for (const bk of books) {
      const c = buildCoupon(cands.filter((l) => (l.book ?? "") === bk), t, used);
      if (c && (!best || c.prob > best.prob)) best = c;
    }
    if (!best) continue;
    out.push({ ...best, kind: `kupon-${t.key}` });
    for (const l of best.legs) used.add(l.id);
  }
  return out;
}

/** Kupony dnia z wycenionych zakładów. */
export function buildDailyCoupons(bets: BetEval[], onlyPlayable: boolean, proven?: (market: string) => boolean, locked?: { kinds: Set<string>; legIds: Set<string>; subjects: Set<string> }): Coupon[] {
  const cands = couponCandidates(bets, { onlyPlayable, proven }).filter((b) => !locked?.subjects.has(b.subjectId));
  return buildCouponsFrom(cands, { skipKinds: locked?.kinds, used: locked?.legIds }).map((c) => ({ ...c, allPlayable: c.legs.every((l) => l.playable) }));
}

/** To samo z prostych nóg (test historyczny). */
export function buildCouponSet<L extends LegLike>(cands: L[]): Omit<Coupon<L>, "allPlayable">[] {
  return buildCouponsFrom(cands);
}
