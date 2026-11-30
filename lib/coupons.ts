/**
 * Kupony dnia — cel: jak najwięcej jednostek na plusie (ten sam system co w CS EDGE).
 *  - Każdy kupon musi mieć dodatnie EV według modelu (powyżej progu) — przy słabej ofercie kuponu nie ma (nie gramy na siłę).
 *  - Nogi z różnych meczów i u jednego bukmachera (kupon gra się w jednym miejscu); jeden zakład na zawodnika.
 *      Pewniaczek      kurs 3–4,2  · 2–3 pewne nogi              · stawka bazowa 5 j.
 *      Złoty środek    kurs 4,5–7  · 2–3 nogi                    · stawka bazowa 3 j.
 *      Petarda (value) kurs 7–16   · 3–4 nogi, także value       · stawka bazowa 1,5 j.
 *    Przy naprawdę dobrej ofercie dochodzą do 2 kupony dodatkowe z nieużytych nóg (EV ≥ 1,5 × próg + 3 pp).
 *  - Stawka = bazowa × (ułamek Kelly'ego ÷ 5%), w granicach 0,5–1,5 × bazowej, krok 0,5 j.
 *  - Wybór kombinacji: największy oczekiwany przyrost kapitału (ćwierć-Kelly), a nie sama szansa.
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
  /** minimalne EV całego kuponu (wg modelu) */
  minEv: number;
  /** stawka bazowa w jednostkach */
  baseStake: number;
  /** nogi z value (niższa szansa, ale EV ≥ 4%) */
  value?: boolean;
  /** krótki opis dla użytkownika */
  blurb?: string;
}

export const COUPON_TARGETS: CouponTarget[] = [
  { key: "pewniaczek", title: "Pewniaczek", min: 3.0, max: 4.2, minLegs: 2, maxLegs: 3, minLegPrice: 1.4, minLegP: 0.55, minEv: 0.02, baseStake: 5, blurb: "kurs 3–4 · najpewniejsze nogi" },
  { key: "zloty", title: "Złoty środek", min: 4.5, max: 7, minLegs: 2, maxLegs: 3, minLegPrice: 1.5, minLegP: 0.52, minEv: 0.04, baseStake: 3, blurb: "kurs 4,5–7 · 2–3 typy" },
  { key: "petarda", title: "Petarda (value)", min: 7, max: 16, minLegs: 3, maxLegs: 4, minLegPrice: 1.6, minLegP: 0.4, minEv: 0.08, baseStake: 1.5, value: true, blurb: "kurs 7–16 · typy z value" },
];

/** Stawka w jednostkach: bazowa × (Kelly ÷ 5%), w granicach 0,5–1,5 × bazowej, krok 0,5 j. */
export function couponStake(prob: number, odds: number, base: number): number {
  const kelly = Math.max(0, (prob * odds - 1) / (odds - 1));
  const mult = Math.min(1.5, Math.max(0.5, kelly / 0.05));
  return Math.max(0.5, Math.round(base * mult * 2) / 2);
}

/** Oczekiwany przyrost kapitału przy ćwierć-Kellym — kryterium wyboru kombinacji. */
export function growth(p: number, o: number): number {
  const f = Math.max(0, (p * o - 1) / (o - 1)) / 4;
  return f > 0 ? p * Math.log(1 + f * (o - 1)) + (1 - p) * Math.log(1 - f) : -1;
}

export interface LegLike { id: string; gameId: string; price: number; modelProb: number; book?: string; subjectId?: string }

export interface Coupon<L extends LegLike = BetEval> {
  target: CouponTarget;
  /** rodzaj zestawu: kupon-pewniaczek / … / kupon-extra1 */
  kind: string;
  legs: L[];
  odds: number;
  prob: number;
  ev: number;
  stake: number;
  allPlayable: boolean;
}

/** Kandydaci na nogi: zakłady zawodników z kategorii „Najlepsze”/„Dobre”/„Warte obserwacji”, bez ryzyk krytycznych. */
export function couponCandidates(bets: BetEval[], opts: { onlyPlayable?: boolean; minProb?: number; minOdds?: number; minEv?: number; value?: boolean } = {}): BetEval[] {
  // tryb value (Petarda): słabsza szansa (≥ 40%), ale EV ≥ 4%; zwykły: szansa ≥ 52%, EV ≥ 0 (noga z ujemnym EV tylko psuje kupon)
  const minProb = opts.minProb ?? (opts.value ? 0.4 : 0.52);
  const minOdds = opts.minOdds ?? 1.4;
  const byKey = new Map<string, BetEval>();
  for (const b of bets) {
    if (b.kind !== "player" || b.assessment.category === "odrzucone") continue;
    if (b.assessment.risks.some((r) => r.severity === "krytyczne")) continue;
    // zawodnik właśnie zmienił rolę (np. wszedł do piątki) w stronę przeciw zakładowi — za duża niepewność na kupon
    if (b.assessment.stats?.context.roleSwitchAgainst) continue;
    if (b.modelProb < minProb || b.price < minOdds) continue;
    if (b.ev < (opts.minEv ?? (opts.value ? 0.04 : 0))) continue;
    if (opts.onlyPlayable && !b.playable) continue;
    // jeden zakład na zawodnika (najwyższa ocena)
    const k = b.subjectId;
    const cur = byKey.get(k);
    if (!cur || b.assessment.rankScore > cur.assessment.rankScore) byKey.set(k, b);
  }
  return [...byKey.values()].sort((a, b) => b.modelProb * 2 + b.ev - (a.modelProb * 2 + a.ev)).slice(0, 30);
}

export function buildCoupon<L extends LegLike>(cands: L[], target: CouponTarget, exclude = new Set<string>(), minEv = target.minEv): Omit<Coupon<L>, "allPlayable" | "kind"> | null {
  const pool = cands.filter((b) => !exclude.has(b.id) && b.price >= target.minLegPrice && b.modelProb >= target.minLegP);
  let best: { legs: L[]; odds: number; prob: number; ev: number } | null = null;
  const legs: L[] = [];
  const games = new Set<string>();
  const subjects = new Set<string>();
  const dfs = (start: number, odds: number, prob: number) => {
    if (odds >= target.min && odds <= target.max && legs.length >= target.minLegs) {
      const ev = prob * odds - 1;
      if (ev >= minEv && (!best || growth(prob, odds) > growth(best.prob, best.odds))) best = { legs: [...legs], odds, prob, ev };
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
  const b = best as { legs: L[]; odds: number; prob: number; ev: number };
  return { target, legs: b.legs, odds: b.odds, prob: b.prob, ev: b.ev, stake: couponStake(b.prob, b.odds, target.baseStake) };
}

/**
 * Kupony dnia (bez powtórek nóg). Liczymy osobno dla każdego bukmachera i bierzemy lepszy; potem do 2 kuponów dodatkowych,
 * jeśli z pozostałych nóg da się złożyć kupon z wyraźnie wyższym EV. `candsOf(value)` daje kandydatów (zwykłych / value).
 */
export function buildCouponsFrom<L extends LegLike>(candsOf: (value: boolean) => L[]): Omit<Coupon<L>, "allPlayable">[] {
  const used = new Set<string>();
  const out: Omit<Coupon<L>, "allPlayable">[] = [];
  const bestOf = (t: CouponTarget, minEv: number) => {
    const all = [...new Map([...candsOf(false), ...(t.value ? candsOf(true) : [])].map((l) => [l.id, l])).values()];
    const books = [...new Set(all.map((l) => l.book ?? ""))];
    let best: Omit<Coupon<L>, "allPlayable" | "kind"> | null = null;
    for (const bk of books) {
      const c = buildCoupon(all.filter((l) => (l.book ?? "") === bk), t, used, minEv);
      if (c && (!best || growth(c.prob, c.odds) > growth(best.prob, best.odds))) best = c;
    }
    return best;
  };
  for (const t of COUPON_TARGETS) {
    const c = bestOf(t, t.minEv);
    if (!c) continue;
    out.push({ ...c, kind: `kupon-${t.key}` });
    for (const l of c.legs) used.add(l.id);
  }
  let extra = 0;
  for (const t of [...COUPON_TARGETS, ...COUPON_TARGETS]) {
    if (extra >= 2) break;
    const c = bestOf(t, t.minEv * 1.5 + 0.03);
    if (!c) continue;
    extra++;
    out.push({ ...c, kind: `kupon-extra${extra}`, stake: Math.max(0.5, Math.round(c.stake * 0.6 * 2) / 2) });
    for (const l of c.legs) used.add(l.id);
  }
  return out;
}

/** Kupony dnia z wycenionych zakładów. */
export function buildDailyCoupons(bets: BetEval[], onlyPlayable: boolean): Coupon[] {
  return buildCouponsFrom((value) => couponCandidates(bets, { onlyPlayable, value })).map((c) => ({ ...c, allPlayable: c.legs.every((l) => l.playable) }));
}

/** To samo z prostych nóg (test historyczny). */
export function buildCouponSet<L extends LegLike>(cands: L[], valueCands: L[] = []): Omit<Coupon<L>, "allPlayable">[] {
  return buildCouponsFrom((value) => (value ? valueCands : cands));
}
