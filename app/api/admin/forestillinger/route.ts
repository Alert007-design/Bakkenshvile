// Opret forestillinger fra admin. Bag personalelogin (middleware.ts + session).
//
// GET  — kommende forestillinger, prisgrupper og forudfyldte værdier.
// POST — { handling: "opret", date, time, priceGroup, title, duration, tilSalg }
//        { handling: "skift", id, tilSalg }  til salg <-> lukket (Udsolgt)
//
// Forestillingerne ligger i Airtable-tabellen Events. Siden sletter aldrig en
// forestilling.

import { NextRequest, NextResponse } from "next/server";
import { verifyStaffSession, verifyCsrf, STAFF_COOKIE_NAME } from "@/lib/staff-auth";
import {
  clearAirtableCache,
  createRecord,
  listRecords,
  priceGroupName,
  updateRecord,
  FIELDS,
  TABLES,
} from "@/lib/airtable";
import { danishToday, getShowDate, isUpcoming, listShowDates } from "@/lib/events";
import {
  airtableFelter,
  standardVaerdier,
  validerNyForestilling,
  type NyForestilling,
} from "@/lib/forestilling-opret";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function prisgrupper(): Promise<string[]> {
  const records = await listRecords(TABLES.ticketTypes);
  const navne = records
    .map((r) => priceGroupName(r.fields[FIELDS.ticketType.priceGroup]))
    .filter(Boolean);
  return Array.from(new Set(navne)).sort((a, b) => a.localeCompare(b, "da"));
}

export async function GET(req: NextRequest) {
  if (!verifyStaffSession(req.cookies.get(STAFF_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Log ind igen." }, { status: 401 });
  }
  try {
    const [shows, grupper] = await Promise.all([listShowDates({ ttlMs: 0 }), prisgrupper()]);
    return NextResponse.json(
      {
        idag: danishToday(),
        prisgrupper: grupper,
        standard: standardVaerdier(shows, grupper.includes("Ordinær") ? "Ordinær" : grupper[0] ?? ""),
        forestillinger: shows.map((s) => ({
          id: s.id,
          title: s.title,
          date: s.date,
          time: s.time,
          priceGroup: s.priceGroup,
          tilSalg: !s.soldOut,
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    console.error("Forestillinger: listen kunne ikke hentes");
    return NextResponse.json({ error: "Listen kunne ikke hentes." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const s = verifyStaffSession(req.cookies.get(STAFF_COOKIE_NAME)?.value);
  if (!s) return NextResponse.json({ error: "Log ind igen." }, { status: 401 });
  if (!verifyCsrf(s, req.headers.get("x-csrf-token"))) {
    return NextResponse.json({ error: "Ugyldig forespørgsel." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Ugyldig forespørgsel." }, { status: 400 });
  }

  try {
    if (body.handling === "opret") {
      const nf: NyForestilling = {
        date: String(body.date ?? ""),
        time: String(body.time ?? ""),
        priceGroup: String(body.priceGroup ?? ""),
        title: String(body.title ?? ""),
        duration: String(body.duration ?? ""),
        tilSalg: body.tilSalg === true,
      };
      const [shows, grupper] = await Promise.all([listShowDates({ ttlMs: 0 }), prisgrupper()]);
      const tjek = validerNyForestilling(nf, { idag: danishToday(), eksisterende: shows, prisgrupper: grupper });
      if (!tjek.ok) return NextResponse.json({ error: tjek.fejl }, { status: 400 });

      const notes = standardVaerdier(shows, nf.priceGroup).notes;
      const record = (await createRecord(TABLES.events, airtableFelter(nf, notes))) as { id: string };
      clearAirtableCache(TABLES.events);
      console.log(`Forestilling oprettet: ${nf.date} ${nf.time} (${nf.tilSalg ? "til salg" : "lukket"})`);
      return NextResponse.json({ ok: true, id: record.id });
    }

    if (body.handling === "skift") {
      const id = String(body.id ?? "");
      const show = await getShowDate(id);
      if (!show) return NextResponse.json({ error: "Forestillingen findes ikke." }, { status: 404 });
      if (!isUpcoming(show.date, danishToday())) {
        return NextResponse.json({ error: "Forestillingen er afholdt." }, { status: 400 });
      }
      const tilSalg = body.tilSalg === true;
      await updateRecord(TABLES.events, id, { [FIELDS.event.soldOut]: !tilSalg });
      clearAirtableCache(TABLES.events);
      console.log(`Forestilling ${show.date} ${show.time}: ${tilSalg ? "til salg" : "lukket"}`);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Ukendt handling." }, { status: 400 });
  } catch {
    console.error("Forestillinger: handlingen fejlede");
    return NextResponse.json({ error: "Det lykkedes ikke. Prøv igen." }, { status: 500 });
  }
}
