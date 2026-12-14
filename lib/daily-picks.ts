/**
 * Archiwum typów dnia: kupony dnia i najlepsze typy zapisywane PRZED meczami.
 * Zestaw może się aktualizować (nowe kursy, linie) aż do rozpoczęcia pierwszego meczu z tego zestawu —
 * wtedy zostaje zamrożony i już się nie zmienia. Wyniki liczone są później z protokołów ESPN (na żywo i po meczu).
 */
import { buildDailyCoupons, couponCandidates } from "./coupons";
import { provenMarkets } from "./proven";
import { getDb } from "./db";
import type { BetEval } from "./engine";

export type SetKind = "typy" | `kupon-${string}`;
export const SET_TITLE: Record<string, string> = {
  typy: "Typy dnia",
  "kupon-pewniaczek": "Pewniaczek",
  "kupon-dublet": "Celny dublet",
  "kupon-perelka": "Perełka",
  // wycofane rodzaje (zostają w archiwum)
  "kupon-zloty": "Złoty środek",
  "kupon-petarda": "Petarda (value)",
  "kupon-extra1": "Kupon dodatkowy",
  "kupon-extra2": "Kupon dodatkowy 2",
  // starsze zestawy w archiwum
  "kupon-bezpieczny": "Kupon bezpieczniejszy (2,5–4)",
  "kupon-sredni": "Kupon średni (6–8)",
  "kupon-odwazny": "Kupon odważny (~10)",
};
/** zestawy zapisywane od teraz */
export const SET_ORDER: SetKind[] = ["typy", "kupon-pewniaczek", "kupon-dublet", "kupon-perelka"];
/** kolejność wyświetlania (także wycofane rodzaje w archiwum) */
export const SET_DISPLAY: string[] = [...SET_ORDER, "kupon-zloty", "kupon-petarda", "kupon-extra1", "kupon-extra2", "kupon-bezpieczny", "kupon-sredni", "kupon-odwazny"];

export interface DailySet {
  day: string;
  kind: SetKind;
  createdAt: number;
  updatedAt: number;
  lockedAt: number | null;
  legs: BetEval[];
  /** stawka w jednostkach (starsze zestawy: 1 j.) */
  stake: number;
}

function ensureTable() {
  getDb().exec(`CREATE TABLE IF NOT EXISTS daily_sets (
    day TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, locked_at INTEGER,
    legs TEXT NOT NULL, PRIMARY KEY (day, kind))`);
  // „Kupon bezpieczniejszy” został zastąpiony przez „Pewniaczka” — jego historia liczy się do Pewniaczka
  getDb().exec(`UPDATE OR IGNORE daily_sets SET kind = 'kupon-pewniaczek' WHERE kind = 'kupon-bezpieczny'`);
  const cols = getDb().prepare("PRAGMA table_info(daily_sets)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "stake")) getDb().exec("ALTER TABLE daily_sets ADD COLUMN stake REAL");
}

/** Najlepsze typy dnia: „Najlepsze”/„Dobre”, potem najwyższa szansa (≥ 60%, kurs ≥ 1.50); jeden typ na zawodnika, maks. 5. */
export function pickTopBets(bets: BetEval[], n = 5): BetEval[] {
  const ok = (b: BetEval) => b.kind === "player" && b.assessment.category !== "odrzucone" && !b.assessment.risks.some((r) => r.severity === "krytyczne") && !b.assessment.stats?.context.roleSwitchAgainst;
  const rec = bets.filter((b) => ok(b) && (b.assessment.category === "najlepsze" || b.assessment.category === "dobre"));
  const high = bets.filter((b) => ok(b) && b.modelProb >= 0.6 && b.price >= 1.5).sort((x, y) => y.modelProb - x.modelProb);
  const out: BetEval[] = [];
  const seen = new Set<string>();
  for (const b of [...rec, ...high]) {
    if (seen.has(b.subjectId)) continue;
    seen.add(b.subjectId);
    out.push(b);
    if (out.length >= n) break;
  }
  return out;
}

/**
 * Stawka STARSZYCH zestawów zapisanych bez stawki (sprzed 30.11): liczona dawną regułą (bazowa × Kelly ÷ 5%,
 * 0,5–1,5 × bazowej; Pewniaczek 5, Złoty 3, Petarda 1,5) — żeby bilans archiwum się nie zmieniał.
 */
export function baseStakeOf(kind: string): number {
  const alias: Record<string, string> = { "kupon-bezpieczny": "pewniaczek", "kupon-sredni": "zloty", "kupon-odwazny": "petarda" };
  const key = alias[kind] ?? kind.replace("kupon-", "");
  return ({ pewniaczek: 5, zloty: 3, petarda: 1.5 } as Record<string, number>)[key] ?? (/extra/.test(kind) ? 0.6 * 3 : 1);
}
export function legacyCouponStake(prob: number, odds: number, base: number): number {
  const kelly = Math.max(0, (prob * odds - 1) / (odds - 1));
  const mult = Math.min(1.5, Math.max(0.5, kelly / 0.05));
  return Math.max(0.5, Math.round(base * mult * 2) / 2);
}

/** Lżejsza kopia zakładu do archiwum (bez listy alternatywnych linii). */
const slim = (b: BetEval): BetEval => ({ ...b, alternatives: undefined });
const firstTip = (legs: BetEval[]) => Math.min(...legs.map((l) => Date.parse(l.tipoff)));

export function recordDailyPicks(day: string, bets: BetEval[], now = Date.now()) {
  ensureTable();
  const db = getDb();
  const proven = provenMarkets();
  const wantPl = couponCandidates(bets, { onlyPlayable: true, proven }).length >= 2;
  const coupons = buildDailyCoupons(bets, wantPl, proven, lockedInfo(day));
  const fresh: Partial<Record<SetKind, BetEval[]>> = { typy: pickTopBets(bets) };
  const stakes: Partial<Record<SetKind, number>> = {};
  for (const c of coupons) {
    fresh[c.kind as SetKind] = c.legs;
    stakes[c.kind as SetKind] = c.stake;
  }

  const get = db.prepare("SELECT * FROM daily_sets WHERE day = ? AND kind = ?");
  const lock = db.prepare("UPDATE daily_sets SET locked_at = ? WHERE day = ? AND kind = ?");
  const up = db.prepare(`INSERT INTO daily_sets(day, kind, created_at, updated_at, locked_at, legs, stake) VALUES(?,?,?,?,NULL,?,?)
    ON CONFLICT(day, kind) DO UPDATE SET updated_at = excluded.updated_at, legs = excluded.legs, stake = excluded.stake`);
  const del = db.prepare("DELETE FROM daily_sets WHERE day = ? AND kind = ? AND locked_at IS NULL");
  // wycofane rodzaje (np. Petarda), jeszcze niezamrożone — usuwamy, żeby nie wisiały w dzisiejszych kuponach
  db.prepare(`DELETE FROM daily_sets WHERE day = ? AND locked_at IS NULL AND kind NOT IN (${SET_ORDER.map(() => "?").join(",")})`).run(day, ...SET_ORDER);
  for (const kind of SET_ORDER) {
    const cur = get.get(day, kind) as { locked_at: number | null; legs: string } | undefined;
    if (cur?.locked_at) continue;
    if (cur) {
      const legs = JSON.parse(cur.legs) as BetEval[];
      if (legs.length && firstTip(legs) <= now) {
        lock.run(now, day, kind); // pierwszy mecz z zestawu już trwa — zamrażamy
        continue;
      }
    }
    const legs = fresh[kind];
    if (!legs?.length) {
      // oferta się zmieniła i kupon nie ma już dodatniego EV — usuwamy niezamrożony (nie gramy na siłę)
      if (cur && kind !== "typy") del.run(day, kind);
      continue;
    }
    if (firstTip(legs) <= now) continue;
    up.run(day, kind, now, now, JSON.stringify(legs.map(slim)), stakes[kind] ?? (kind === "typy" ? 1 : null));
  }
}

export function listDailySets(limitDays = 14): DailySet[] {
  ensureTable();
  const rows = getDb()
    .prepare("SELECT * FROM daily_sets WHERE day IN (SELECT DISTINCT day FROM daily_sets ORDER BY day DESC LIMIT ?) ORDER BY day DESC")
    .all(limitDays) as unknown as { day: string; kind: SetKind; created_at: number; updated_at: number; locked_at: number | null; legs: string; stake: number | null }[];
  return rows.map((r) => {
    const legs = JSON.parse(r.legs) as BetEval[];
    // starsze zestawy (bez zapisanej stawki): stawka liczona tak jak dziś — bazowa typu × przewaga z chwili zapisu kuponu
    const stake = r.stake ?? (r.kind === "typy" ? 1 : legacyCouponStake(legs.reduce((a, l) => a * l.modelProb, 1), legs.reduce((a, l) => a * (l.priceRaw ?? l.price), 1), baseStakeOf(r.kind)));
    return { day: r.day, kind: r.kind, createdAt: r.created_at, updatedAt: r.updated_at, lockedAt: r.locked_at, legs, stake };
  });
}

/** Zapis zakładu sprzed meczu (do „Pełnej analizy” po rozpoczęciu meczu). */
export function findArchivedBet(id: string): { bet: BetEval; savedAt: number } | null {
  ensureTable();
  const rows = getDb().prepare("SELECT updated_at, legs FROM daily_sets WHERE legs LIKE ? ORDER BY day DESC LIMIT 5").all(`%${id}%`) as unknown as { updated_at: number; legs: string }[];
  for (const r of rows) {
    const b = (JSON.parse(r.legs) as BetEval[]).find((x) => x.id === id);
    if (b) return { bet: b, savedAt: r.updated_at };
  }
  return null;
}

/**
 * „Postawiłem” — zapisuje kupon dokładnie w tej postaci (nogi, kursy, stawka) i blokuje go: dalsze zmiany oferty
 * (przesunięte linie, nowe kursy) już go nie przebudują, a wyniki liczą to, co faktycznie zagrano.
 */
export function lockDailySet(day: string, kind: SetKind, legs: BetEval[], stake: number, now = Date.now()) {
  ensureTable();
  getDb()
    .prepare(`INSERT INTO daily_sets(day, kind, created_at, updated_at, locked_at, legs, stake) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(day, kind) DO UPDATE SET updated_at = excluded.updated_at, locked_at = excluded.locked_at, legs = excluded.legs, stake = excluded.stake`)
    .run(day, kind, now, now, now, JSON.stringify(legs.map(slim)), stake);
}

/**
 * Zablokowane kupony dnia — ręcznie („Postawiłem”) albo automatycznie po starcie pierwszego meczu: ich rodzaje, nogi
 * i zawodnicy nie są już używani przy budowaniu pozostałych kuponów.
 */
export function lockedInfo(day: string): { kinds: Set<string>; legIds: Set<string>; subjects: Set<string>; sets: DailySet[] } {
  ensureTable();
  const sets = listDailySets(3).filter((x) => x.day === day && x.lockedAt && x.kind !== "typy");
  return {
    kinds: new Set(sets.map((x) => x.kind)),
    legIds: new Set(sets.flatMap((x) => x.legs.map((l) => l.id))),
    subjects: new Set(sets.flatMap((x) => x.legs.map((l) => l.subjectId))),
    sets,
  };
}
