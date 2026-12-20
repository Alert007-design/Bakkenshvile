import { NextRequest, NextResponse } from "next/server";
import {
  cachedListRecords,
  listRecords,
  updateRecord,
  updateRecords,
  TABLES,
  FIELDS,
} from "@/lib/airtable";
import { verifyStaffSession, verifyCsrf, STAFF_COOKIE_NAME } from "@/lib/staff-auth";
import { getDb } from "@/lib/db";
import { frigivUdloebne, hentTagneForShows } from "@/lib/seat-holds";
import { getShowDate } from "@/lib/events";
import { byggOversigt, kapaciteterFor, kategoriFraAirtable } from "@/lib/kapacitet";
import { delEfterBetaling, tildelGaestenumre, type NummerBooking } from "@/lib/gaesteliste";
import { udenAnnullerede } from "@/lib/annuller-booking";
import { kontrollerBordtekst } from "@/lib/bordplacering";
import { samlSelskaber } from "@/lib/samlet-selskab";
import {
  EKSTRA_STATUS_AFVENTER,
  EKSTRA_STATUS_UDLOEBET,
  udloebneEkstrabilletter,
} from "@/lib/ekstrabillet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Felt-id for "Billetkategorier" i Bookings-tabellen (oprettet direkte i
// Airtable). Overvej at tilføje "ticketBreakdown: 'fldXuocW3IneLzwnY'" til
// FIELDS.booking i lib/airtable.ts, og skift referencen herunder til
// FIELDS.booking.ticketBreakdown for konsistens med resten af koden.
const TICKET_BREAKDOWN_FIELD = "fldXuocW3IneLzwnY";

// Adgang via den fælles personalesession (middleware håndhæver den også).
function session(req: NextRequest) {
  return verifyStaffSession(req.cookies.get(STAFF_COOKIE_NAME)?.value);
}
export async function GET(req: NextRequest) {
  if (!session(req)) {
    return NextResponse.json({ error: "Log ind igen." }, { status: 401 });
  }
  const showId = req.nextUrl.searchParams.get("showId");
  if (!showId) {
    return NextResponse.json({ error: "showId mangler" }, { status: 400 });
  }
  const [bookings, customers] = await Promise.all([
    listRecords(TABLES.bookings, { fresh: true }),
    listRecords(TABLES.customers, { fresh: true }),
  ]);
  const customerMap = new Map(customers.map((c) => [c.id, c.fields]));

  // Ekstrabilletter, hvis betalingslink er udløbet uden betaling, markeres
  // "Udløbet" i Airtable. Pladserne er allerede givet tilbage af frigivUdloebne.
  // Fejler det, vises bordplanen alligevel (og der prøves igen næste gang).
  const udloebne = new Set<string>();
  try {
    const db = getDb();
    await frigivUdloebne(db, showId);
    const afventer = bookings
      .filter((b) => {
        const shows = b.fields[FIELDS.booking.show] as string[] | undefined;
        return (
          Array.isArray(shows) &&
          shows.includes(showId) &&
          String(b.fields[FIELDS.booking.status] ?? "") === EKSTRA_STATUS_AFVENTER
        );
      })
      .map((b) => b.id);
    for (const id of await udloebneEkstrabilletter(db, afventer)) {
      await updateRecord(TABLES.bookings, id, {
        [FIELDS.booking.status]: EKSTRA_STATUS_UDLOEBET,
      });
      udloebne.add(id);
    }
  } catch (err) {
    console.error("Bordplan: kunne ikke tjekke udløbne ekstrabilletter");
  }

  const forestillingens = bookings.filter((b) => {
    const shows = b.fields[FIELDS.booking.show] as string[] | undefined;
    return Array.isArray(shows) && shows.includes(showId);
  });

  function kundeFor(b: (typeof bookings)[number]) {
    const customerIds = (b.fields[FIELDS.booking.customer] as string[]) || [];
    return customerMap.get(customerIds[0]) || {};
  }
  function bestiltFor(b: (typeof bookings)[number]): string {
    const felt = b.fields[FIELDS.booking.bestilt];
    if (typeof felt === "string" && felt) return felt;
    return b.createdTime ?? "";
  }
  function statusFor(b: (typeof bookings)[number]): string {
    return udloebne.has(b.id)
      ? EKSTRA_STATUS_UDLOEBET
      : String(b.fields[FIELDS.booking.status] ?? "");
  }

  // Faste gæstenumre: nye numre gemmes i Airtable, så de følger bookingen
  // til showet. Fejler gemningen, vises bordplanen alligevel uden de nye
  // numre, og der prøves igen næste gang siden åbnes.
  const numre = new Map<string, number>();
  for (const b of forestillingens) {
    const n = b.fields[FIELDS.booking.gaestenummer];
    if (typeof n === "number") numre.set(b.id, n);
  }
  let nummerFejl = false;
  try {
    const grundlag: NummerBooking[] = forestillingens.map((b) => ({
      id: b.id,
      email: String(kundeFor(b)[FIELDS.customer.email] ?? ""),
      bestilt: bestiltFor(b),
      gaestenummer: numre.get(b.id) ?? null,
      status: statusFor(b),
    }));
    const nye = tildelGaestenumre(grundlag);
    if (nye.size > 0) {
      await updateRecords(
        TABLES.bookings,
        Array.from(nye.entries()).map(([id, nr]) => ({
          id,
          fields: { [FIELDS.booking.gaestenummer]: nr },
        }))
      );
      nye.forEach((nr, id) => numre.set(id, nr));
    }
  } catch (err) {
    nummerFejl = true;
    console.error("Bordplan: kunne ikke gemme nye gæstenumre");
  }

  // Annullerede bookinger tæller ikke med i bordplan, gæsteliste og gæstetal.
  const alle = udenAnnullerede(forestillingens.map((b) => {
    const customerFields = kundeFor(b);
    return {
      id: b.id,
      bookingNo: String(b.fields[FIELDS.booking.bookingNo] ?? ""),
      gaestenummer: numre.get(b.id) ?? null,
      bestilt: bestiltFor(b),
      ticketCount: Number(b.fields[FIELDS.booking.ticketCount] ?? 0),
      ticketBreakdown: String(b.fields[TICKET_BREAKDOWN_FIELD] ?? ""),
      status: statusFor(b),
      tableNumber: String(b.fields[FIELDS.booking.tableNumber] ?? ""),
      wantsMatching: Boolean(b.fields[FIELDS.booking.wantsMatching]),
      ageGroup: String(b.fields[FIELDS.booking.ageGroup] ?? ""),
      location: String(b.fields[FIELDS.booking.location] ?? ""),
      interests: String(b.fields[FIELDS.booking.interests] ?? ""),
      drinkPreference: String(b.fields[FIELDS.booking.drinkPreference] ?? ""),
      note: String(b.fields[FIELDS.booking.matchNote] ?? ""),
      specialRequests: String(b.fields[FIELDS.booking.specialRequests] ?? ""),
      addons: String(b.fields[FIELDS.booking.addons] ?? ""),
      totalPaid:
        typeof b.fields[FIELDS.booking.totalPaid] === "number"
          ? (b.fields[FIELDS.booking.totalPaid] as number)
          : null,
      customerName: String(customerFields[FIELDS.customer.name] ?? ""),
      customerPhone: String(customerFields[FIELDS.customer.phone] ?? ""),
    };
  }));
  // Køb, der aldrig blev betalt (forladt betaling, afvist kort, udløbet link),
  // er ikke gæster. De sendes for sig, så de hverken står på bordplanen eller
  // tæller med i gæstetallet, men stadig kan ses af personalet.
  const { gaester, ikkeBetalte } = delEfterBetaling(alle);

  // Reservationer fra samme selskab (samme mail) sættes sammen på bordplanen.
  // Kun et fælles id sendes til siden, ikke mailadressen.
  const mails = new Map(
    forestillingens.map((b) => [b.id, String(kundeFor(b)[FIELDS.customer.email] ?? "")])
  );
  const selskaber = samlSelskaber(gaester.map((g) => ({ ...g, email: mails.get(g.id) ?? "" })));
  const rows = gaester.map((g) => ({ ...g, selskab: selskaber.get(g.id) ?? null }));

  // Billetter tilbage pr. billetkategori (samme tal som /admin/kapacitet).
  // Kategorinavnet på bookingen slås op i billettyperne for at finde den
  // priskategori, det trækker fra. Fejler det, vises listen uden tallene.
  let tilbage: Record<string, number> | null = null;
  try {
    const [show, billettyper, tagne] = await Promise.all([
      getShowDate(showId),
      cachedListRecords(TABLES.ticketTypes, 60_000),
      hentTagneForShows(getDb(), [showId]),
    ]);
    if (show) {
      const nul = { aplusForrest: 0, aplusBagerst: 0, a: 0, b: 0 };
      const oversigt = byggOversigt({
        kapaciteter: kapaciteterFor(show.kapacitetsjustering),
        tagne: tagne.get(showId) ?? nul,
        manueltUdsolgt: show.soldOut,
      });
      tilbage = {};
      for (const t of billettyper) {
        const navn = String(t.fields[FIELDS.ticketType.category] ?? "").trim();
        const k = kategoriFraAirtable(t.fields[FIELDS.ticketType.kapacitetskategori]);
        if (navn && k) tilbage[navn] = oversigt[k].tilbage;
      }
    }
  } catch (err) {
    console.error("Bordplan: kunne ikke hente billetter tilbage");
  }

  return NextResponse.json({ rows, ikkeBetalte, tilbage, nummerFejl });
}
export async function PATCH(req: NextRequest) {
  const s = session(req);
  if (!s) {
    return NextResponse.json({ error: "Log ind igen." }, { status: 401 });
  }
  if (!verifyCsrf(s, req.headers.get("x-csrf-token"))) {
    return NextResponse.json({ error: "Ugyldig forespørgsel." }, { status: 403 });
  }
  const body = await req.json();
  const { bookingId, tableNumber } = body as {
    bookingId: string;
    tableNumber: string;
  };
  if (!bookingId) {
    return NextResponse.json({ error: "bookingId mangler" }, { status: 400 });
  }
  const tekst = typeof tableNumber === "string" ? tableNumber.trim() : "";
  const fejl = kontrollerBordtekst(tekst);
  if (fejl) {
    return NextResponse.json({ error: fejl }, { status: 400 });
  }
  await updateRecord(TABLES.bookings, bookingId, {
    [FIELDS.booking.tableNumber]: tekst,
  });
  return NextResponse.json({ ok: true });
}
