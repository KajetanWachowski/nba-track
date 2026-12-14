import { NextResponse } from "next/server";
import { COUPON_TARGETS } from "@/lib/coupons";
import { lockDailySet, type SetKind } from "@/lib/daily-picks";
import { loadSlate } from "@/lib/page-data";

export const dynamic = "force-dynamic";

/** „Postawiłem” — blokuje kupon w postaci, którą widzi użytkownik (id nóg z karty kuponu). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { kind?: string; legIds?: string[] };
  const t = COUPON_TARGETS.find((x) => `kupon-${x.key}` === body.kind);
  if (!t || !Array.isArray(body.legIds) || body.legIds.length < 2) return NextResponse.json({ error: "Nieprawidłowy kupon" }, { status: 400 });
  const { a, error } = await loadSlate();
  if (!a) return NextResponse.json({ error: `Nie udało się wczytać meczów: ${error}` }, { status: 502 });
  const legs = body.legIds.map((id) => a.bets.find((b) => b.id === id));
  if (legs.some((l) => !l)) return NextResponse.json({ error: "Część typów zniknęła z oferty (zmieniła się linia albo kurs) — odśwież stronę i sprawdź aktualny kupon." }, { status: 409 });
  if (legs.some((l) => Date.parse(l!.tipoff) <= Date.now())) return NextResponse.json({ error: "Mecz z tego kuponu już się zaczął." }, { status: 409 });
  lockDailySet(a.day, `kupon-${t.key}` as SetKind, legs as NonNullable<(typeof legs)[number]>[], t.baseStake);
  return NextResponse.json({ message: `Zablokowano: ${t.title} — ten kupon nie będzie się już zmieniał, a wyniki policzą dokładnie te kursy.` });
}
