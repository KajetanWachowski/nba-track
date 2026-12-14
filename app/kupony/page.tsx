import Link from "next/link";
import { netFactor } from "@/lib/books";
import { DailyResultsView } from "@/components/DailyResultsView";
import { Notice, PageHeader, SourceBar, TeamLogo } from "@/components/ui";
import { couponHistory } from "@/lib/coupon-history";
import { lockedInfo, pickTopBets } from "@/lib/daily-picks";
import { buildDailyCoupons, COUPON_TARGETS, couponCandidates, type Coupon } from "@/lib/coupons";
import { ActionButton } from "@/components/ActionButton";
import { provenMarkets } from "@/lib/proven";
import { dayLabel, tipTime } from "@/lib/format";
import { loadSlate } from "@/lib/page-data";
import { getTeams } from "@/lib/store";

export const dynamic = "force-dynamic";

const pc = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const SHORT: Record<string, { label: string; cls: string }> = {
  najlepsze: { label: "najlepszy", cls: "text-pos" }, dobre: { label: "dobry", cls: "text-pos" }, obserwuj: { label: "obserwuj", cls: "text-warn" }, odrzucone: { label: "odrzucony", cls: "text-neg" },
};
const TONE = { pewniaczek: "border-pos", dublet: "border-warn", perelka: "border-accent" } as Record<string, string>;
const BADGE = { pewniaczek: "bg-pos-soft text-pos", dublet: "bg-warn-soft text-warn", perelka: "bg-surface-2 text-accent" } as Record<string, string>;
const ICON = { pewniaczek: "🛡️", dublet: "🎯", perelka: "💎" } as Record<string, string>;

export default async function CouponsPage({ searchParams }: { searchParams: Promise<{ zrodlo?: string }> }) {
  const sp = await searchParams;
  const { a, error } = await loadSlate();
  if (!a) return <Notice tone="neg">Nie udało się wczytać meczów: {error}</Notice>;
  const proven = provenMarkets();
  const plCands = couponCandidates(a.bets, { onlyPlayable: true, proven });
  const wantPl = sp.zrodlo !== "wszystkie" && plCands.length >= 2;
  // kupony zablokowane („Postawiłem” albo zamrożone po starcie meczu) pokazujemy w zapisanej postaci
  const locked = lockedInfo(a.day);
  const lockedCoupons: (Coupon & { lockedAt: number })[] = locked.sets.flatMap((st) => {
    const t = COUPON_TARGETS.find((x) => `kupon-${x.key}` === st.kind);
    if (!t) return [];
    const odds = st.legs.reduce((x, l) => x * (l.priceRaw ?? l.price), 1);
    const prob = st.legs.reduce((x, l) => x * l.modelProb, 1);
    return [{ target: t, kind: st.kind, legs: st.legs, odds, prob, ev: prob * odds - 1, stake: st.stake, allPlayable: st.legs.every((l) => l.playable), lockedAt: st.lockedAt! }];
  });
  const order = (k: string) => COUPON_TARGETS.findIndex((t) => `kupon-${t.key}` === k);
  const coupons: (Coupon & { lockedAt?: number })[] = [...lockedCoupons, ...buildDailyCoupons(a.bets, wantPl, proven, locked)].sort((x, y) => order(x.kind) - order(y.kind));
  const hist = couponHistory("test");
  const histOld = couponHistory("train");
  const typy = pickTopBets(a.bets.filter((b) => !wantPl || b.playable));
  const teams = [...getTeams().values()];
  const logo = (abbr: string) => teams.find((t) => t.abbr === abbr)?.logo;

  return (
    <>
      <PageHeader eyebrow={`Kupony · ${dayLabel(a.day)}`} title="Kupony" accent="i wyniki" />
      <SourceBar sources={a.sources} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <a href="#typy" className="rounded-lg border border-line px-3 py-1.5 font-semibold text-ink-2 hover:text-ink">Typy dnia</a>
        <a href="#kupony" className="rounded-lg border border-line px-3 py-1.5 font-semibold text-ink-2 hover:text-ink">Kupony dnia</a>
        <a href="#wyniki" className="rounded-lg border border-line px-3 py-1.5 font-semibold text-ink-2 hover:text-ink">Wyniki</a>
      </div>
      <div className="mb-5 max-w-3xl space-y-2 text-sm text-ink-2">
        <p>
          Cel: <b>jak najwięcej jednostek na plusie po podatku 12%</b>. Każdy kupon to <b>dublet</b> — 2 typy z różnych meczów u jednego bukmachera,
          kurs co najmniej 2,5 (bez górnej granicy). Do kuponu trafia tylko typ, który ma <b>przewagę nad kursem</b> (według modelu kurs jest wyższy, niż powinien) i szansę ≥ 55%.
          Z takich typów wybieramy pary o najwyższej łącznej szansie: 🛡️ Pewniaczek <b>3 j.</b>, 🎯 Celny dublet <b>2 j.</b>, 💎 Perełka <b>1 j.</b>
        </p>
        <p className="text-ink-3">
          Dlaczego dublety: podatek 12% od stawki zjada przewagę na singlach, a na kuponie płaci się go raz, podczas gdy przewaga dwóch typów się mnoży.
          Dłuższe kupony (3–4 typy, kursy 7–16) w testach przegrywały. Gdy dziś nie ma dość typów z przewagą — kuponu nie ma (nie gramy na siłę).
        </p>
      </div>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/kupony" className={`rounded-lg border border-line px-3 py-1.5 font-semibold ${wantPl ? "bg-surface-2 text-ink" : "text-ink-3"}`}>Tylko polscy bukmacherzy</Link>
        <Link href="/kupony?zrodlo=wszystkie" className={`rounded-lg border border-line px-3 py-1.5 font-semibold ${!wantPl ? "bg-surface-2 text-ink" : "text-ink-3"}`}>Także kursy orientacyjne (USA)</Link>
      </div>
      {sp.zrodlo !== "wszystkie" && !wantPl && (
        <Notice>Za mało zakładów z kursem polskiego bukmachera — pokazuję kupony po kursach orientacyjnych DraftKings. Pobierz kursy na stronie „Polskie kursy” albo wpisz kursy Superbet.</Notice>
      )}

      {/* typy dnia */}
      <section id="typy" className="mb-8 scroll-mt-4">
        <h2 className="mb-3 text-lg font-black">Typy dnia</h2>
        {typy.length ? (
          <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {typy.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-3">
                <TeamLogo src={logo(l.teamAbbr)} abbr={l.teamAbbr} size={26} />
                <div className="min-w-0 flex-1">
                  <Link href={`/analiza/${encodeURIComponent(l.id)}`} className="block truncate font-bold hover:text-accent">{l.subjectName}</Link>
                  <div className="truncate text-sm text-ink-2">{l.selection}</div>
                  <div className="truncate text-[11px] text-ink-3">{l.teamAbbr} vs {l.oppAbbr} · {tipTime(l.tipoff)}</div>
                </div>
                <div className="text-right">
                  <div className="num text-lg font-black">{l.price.toFixed(2)}</div>
                  <div className="text-[10px] text-ink-3">{l.playable ? l.book : `${l.book}*`}</div>
                </div>
              </li>
            ))}
          </ol>
        ) : <Notice tone="neutral">Dziś brak typów spełniających kryteria.</Notice>}
      </section>

      <h2 id="kupony" className="mb-2 scroll-mt-4 text-lg font-black">Kupony dnia</h2>
      <div className="mb-4 max-w-3xl rounded-xl border border-warn bg-warn-soft px-4 py-3 text-sm text-ink">
        <b>Kiedy stawiać: od razu, gdy kupon się pojawi.</b> W testach ponad połowa typów z kuponów miała do meczu przesuniętą linię
        — prawie zawsze na naszą niekorzyść (rynek „dogania” nasze typy). Dlatego typy czasem znikają, a kupon się przebudowuje.
        Te same kupony postawione rano dały ok. <b>3× więcej jednostek</b> niż postawione tuż przed meczem.
        Po postawieniu kliknij <b>„Postawiłem”</b> — kupon się zablokuje i wyniki policzą dokładnie Twoje kursy.
      </div>
      {coupons.length === 0 ? (
        <Notice tone="neutral">Dziś model nie znalazł dość typów z przewagą nad kursem (z różnych meczów, u jednego bukmachera), żeby złożyć dublet. To też jest odpowiedź — lepiej nie grać na siłę.</Notice>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {coupons.map((c) => <CouponCard key={c.kind} c={c} logo={logo} />)}
        </div>
      )}

      <section id="wyniki" className="mt-10 scroll-mt-4">
        <h2 className="mb-3 text-lg font-black">Wyniki</h2>
        <DailyResultsView current={a.bets} />
      </section>

      {hist && (
        <details className="mt-8 rounded-2xl border border-line bg-surface p-4">
          <summary className="cursor-pointer text-base font-black">Jak takie kupony wypadały w teście na starszych meczach?</summary>
          <p className="mt-1 text-xs text-ink-3">
            Te same reguły co dziś, po kursach otwarcia DraftKings, stawki 3/2/1 j., wynik po podatku 12%. „Dni testowe” to dni, na których model nie był
            dopasowywany — to najuczciwsza miara. Na wcześniejszych dniach kalibracja była dopasowana do tych samych meczów, więc wynik może być zawyżony.
          </p>
          {[["Dni testowe", hist], ["Wcześniejsze dni", histOld]].map(([label, h]) => {
            const hh = h as typeof hist;
            if (!hh) return null;
            const tot = hh.byTarget.reduce((a, t) => a + t.profit, 0);
            return (
              <div key={label as string} className="mt-3 overflow-x-auto">
                <div className="mb-1 text-sm font-bold">{label as string}: {hh.days} dni · razem <span className={tot >= 0 ? "text-pos" : "text-neg"}>{tot >= 0 ? "+" : ""}{tot.toFixed(1)} j.</span> · nogi {hh.legs.won}/{hh.legs.n} ({hh.legs.n ? pc(hh.legs.won / hh.legs.n, 1) : "—"})</div>
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="text-left text-xs text-ink-3">
                    <tr><th className="py-1.5">Kupon</th><th>Kupony</th><th>Weszło</th><th>Śr. kurs</th><th>Model zakładał</th><th>Faktycznie</th><th>Wynik</th></tr>
                  </thead>
                  <tbody className="num">
                    {hh.byTarget.map((t) => (
                      <tr key={t.key} className="border-t border-line">
                        <td className="py-2 font-semibold">{t.title}</td>
                        <td>{t.coupons}</td>
                        <td>{t.won}</td>
                        <td>{t.avgOdds ? t.avgOdds.toFixed(2) : "—"}</td>
                        <td>{t.coupons ? pc(t.avgProb, 1) : "—"}</td>
                        <td>{t.coupons ? pc(t.won / t.coupons, 1) : "—"}</td>
                        <td className={t.profit >= 0 ? "font-bold text-pos" : "font-bold text-neg"}>{t.coupons ? `${t.profit >= 0 ? "+" : ""}${t.profit.toFixed(1)} j. (${t.roi >= 0 ? "+" : ""}${pc(t.roi, 0)})` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
          <p className="mt-2 text-xs text-ink-3">Mała próba — kilka trafień w jedną lub drugą stronę wyraźnie zmienia wynik. Traktuj to jako orientację, nie gwarancję.</p>
        </details>
      )}
    </>
  );
}

function CouponCard({ c, logo }: { c: Coupon & { lockedAt?: number }; logo: (abbr: string) => string | undefined }) {
  const key = c.target.key;
  return (
    <article className={`overflow-hidden rounded-2xl border-2 bg-surface ${TONE[key] ?? "border-line"}`}>
      <div className="flex items-start justify-between gap-2 p-4 pb-3">
        <div>
          <span className={`whitespace-nowrap rounded-md px-2 py-1 text-sm font-black ${BADGE[key] ?? ""}`}>{ICON[key] ?? ""} {c.target.title}</span>
          <div className="mt-1.5 text-xs text-ink-3">{c.target.blurb} · {c.legs[0]?.book}</div>
        </div>
        <div className="text-right">
          <div className="num text-3xl font-black">{c.odds.toFixed(2)}</div>
          <div className="text-[11px] text-ink-3">kurs łączny{c.allPlayable ? "" : " · część orientacyjnie"}</div>
        </div>
      </div>
      <ol className="divide-y divide-line border-y border-line">
        {c.legs.map((l) => (
          <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
            <TeamLogo src={logo(l.oppAbbr)} abbr={l.oppAbbr} size={22} />
            <div className="min-w-0 flex-1">
              <Link href={`/analiza/${encodeURIComponent(l.id)}`} className="block truncate text-sm font-bold hover:text-accent">{l.subjectName}</Link>
              <div className="truncate text-xs text-ink-2">{l.selection}</div>
              <div className="truncate text-[11px] text-ink-3">{l.teamAbbr} vs {l.oppAbbr} · {tipTime(l.tipoff)} · <span className={SHORT[l.assessment.category].cls}>{SHORT[l.assessment.category].label}</span></div>
            </div>
            <div className="text-right">
              <div className="num font-black">{l.price.toFixed(2)}</div>
              <div className="text-[10px] text-ink-3">{l.playable ? l.book : `${l.book}*`}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
        {(() => {
          // po podatku 12% od stawki (kursy nóg bez podatku); bukmacher „bez podatku” z ustawień — bez potrącenia
          const raw = c.legs.reduce((x, l) => x * (l.priceRaw ?? l.price), 1);
          const f = netFactor(c.legs[0]?.book ?? "");
          return (
            <>
              <span className="text-ink-2">oba typy z przewagą nad kursem</span>
              <span className="rounded-md bg-surface-2 px-2 py-1 font-black text-warn">stawka {c.stake} j. → wygrana +{(c.stake * (raw * f - 1)).toFixed(1)} j. po podatku</span>
            </>
          );
        })()}
      </div>
      <div className="px-4 pb-3">
        {c.lockedAt ? (
          <span className="inline-block rounded-md bg-pos-soft px-2 py-1 text-xs font-bold text-pos">
            ✓ Zablokowany {new Date(c.lockedAt).toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" })} — nie będzie się już zmieniał
          </span>
        ) : (
          <ActionButton endpoint="/api/coupon-lock" body={{ kind: c.kind, legIds: c.legs.map((l) => l.id) }} label="✓ Postawiłem — zablokuj kupon" />
        )}
      </div>
      {!c.allPlayable && <p className="px-4 pb-3 text-[11px] text-warn">* kurs DraftKings tylko orientacyjnie — sprawdź kurs w Superbet przed zagraniem.</p>}
    </article>
  );
}
