import { NextRequest, NextResponse } from "next/server";
import { metaPixelId } from "@/lib/meta/capi";
import { sporingFraRequest, sporingTilFelt } from "@/lib/meta/sporing";
import { generateBookingNo } from "@/lib/booking-no";
import {
  createRecord,
  cachedListRecords,
  getRecord,
  TABLES,
  FIELDS,
  priceGroupName,
} from "@/lib/airtable";
import { getShowDate, type ShowDate } from "@/lib/events";
import {
  validateTicketCheckout,
  type TicketTypeDef,
  type AddonDef,
} from "@/lib/ticket-checkout";
import { getDb } from "@/lib/db";
import { getPaymentProvider } from "@/lib/payments";
import { vivaSourceCode } from "@/lib/payments/viva-client";
import {
  createTicketPayment,
  markTicketPaidByRef,
  revertTicketPaidByRef,
  type TicketLineItem,
} from "@/lib/ticket-payments";
import {
  erSpaerret,
  fordelFradrag,
  frigivGavekortForBetaling,
  hashIp,
  holdGavekort,
  registrerForkertForsoeg,
  SPAERRET_BESKED,
  vurderGavekortListe,
  type Fordeling,
} from "@/lib/gavekort-brug";
import { fulfillTicketPayment } from "@/lib/billet-fulfill";
import { meldSalg, salgFraBillet } from "@/lib/salgsmail";
import { generateBookingKey, onlineDiscountActive } from "@/lib/genbestil";
import {
  KAPACITETSKATEGORIER,
  KATEGORI_NAVN,
  kapaciteterFor,
  kategoriFraAirtable,
} from "@/lib/kapacitet";
import { laesKundeAdresse } from "@/lib/kunde-adresse";
import { hentBetalteBookingIds, tjekDobbeltbooking } from "@/lib/dobbeltbooking";
import {
  frigivForBooking,
  frigivUdloebne,
  hentTagne,
  knytBetalingsreference,
  reserverPladser,
} from "@/lib/seat-holds";

// Betalingen udløber efter 15 min. Pladserne holdes 20 min., altså 5 minutter
// længere. Den luft gør, at en betaling i sidste øjeblik ikke rammer
// "sen betaling"-undtagelsen, blot fordi Vivas webhook kommer lidt bagefter.
const CHECKOUT_EXPIRY_MINUTES = 15;
const HOLD_MINUTTER = 20;

/** Pæn dansk besked, når en kategori er ved at være udsolgt. */
function ikkeNokBesked(kategoriNavn: string, tilbage: number): string {
  if (tilbage <= 0) {
    return `${kategoriNavn} er desværre udsolgt til denne forestilling.`;
  }
  if (tilbage === 1) {
    return `Der er desværre kun 1 billet tilbage i ${kategoriNavn}.`;
  }
  return `Der er desværre kun ${tilbage} billetter tilbage i ${kategoriNavn}.`;
}

const WEEKDAYS_SHORT = ["søn", "man", "tir", "ons", "tor", "fre", "lør"];
const MONTHS = [
  "januar",
  "februar",
  "marts",
  "april",
  "maj",
  "juni",
  "juli",
  "august",
  "september",
  "oktober",
  "november",
  "december",
];

// Vis-label til billetlinjens navn ("Billet: <kategori> — <showlabel>").
// Bygges serverside (i UTC, så en UTC-server ikke forskyder datoen), da
// browseren ikke længere sender linjenavne.
function showLabelFor(show: ShowDate): string {
  const d = new Date(`${show.date}T00:00:00Z`);
  const datePart = isNaN(d.getTime())
    ? show.date
    : `${WEEKDAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]}`;
  return show.time ? `${datePart} kl. ${show.time}` : datePart;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      customer,
      specialRequests,
      showId,
      matching,
      acceptTerms,
    }: {
      customer: {
        name: string;
        company?: string;
        phone?: string;
        email?: string;
        address?: string;
        zip?: string;
        city?: string;
      };
      specialRequests?: string;
      showId?: string;
      matching?: {
        wantsMatching?: boolean;
        ageGroup?: string;
        location?: string;
        interests?: string;
        drinkPreference?: string;
        note?: string;
      };
      acceptTerms?: boolean;
    } = body;
    if (!customer?.name || (!customer?.phone && !customer?.email)) {
      return NextResponse.json(
        { error: "Navn samt telefon eller email er påkrævet" },
        { status: 400 }
      );
    }
    const adresseSvar = laesKundeAdresse(customer);
    if (!adresseSvar.ok) {
      return NextResponse.json({ error: adresseSvar.fejl }, { status: 400 });
    }
    const kundeAdresse = adresseSvar.adresse;
    // Obligatorisk accept af handelsbetingelser + privatlivspolitik. Håndhæves
    // også serverside, så købet aldrig kan gennemføres uden accept — heller
    // ikke hvis klienten omgås.
    if (acceptTerms !== true) {
      return NextResponse.json(
        {
          error:
            "Du skal acceptere handelsbetingelserne og have læst privatlivspolitikken.",
        },
        { status: 400 }
      );
    }

    // Forestillingen, billettyperne og tilvalgene slås op serverside — aldrig
    // klientens tal. Datoen (og dermed rabatgrænsen) og prisgruppen kommer
    // fra Airtable, så priser og prisgruppe ikke kan manipuleres i browseren.
    const show = showId ? await getShowDate(showId) : null;
    const [ticketTypeRecords, addonRecords] = await Promise.all([
      cachedListRecords(TABLES.ticketTypes, 60_000),
      cachedListRecords(TABLES.addOns, 60_000),
    ]);
    const ticketTypes: TicketTypeDef[] = ticketTypeRecords.map((r) => ({
      id: r.id,
      category: String(r.fields[FIELDS.ticketType.category] ?? ""),
      price: Number(r.fields[FIELDS.ticketType.price] ?? 0),
      fee: Number(r.fields[FIELDS.ticketType.fee] ?? 0),
      maxCount: Number(r.fields[FIELDS.ticketType.maxCount] ?? 0),
      priceGroup: priceGroupName(r.fields[FIELDS.ticketType.priceGroup]),
      kapacitetskategori: kategoriFraAirtable(
        r.fields[FIELDS.ticketType.kapacitetskategori]
      ),
    }));
    const addons: AddonDef[] = addonRecords.map((r) => ({
      id: r.id,
      name: String(r.fields[FIELDS.addOn.name] ?? ""),
      price: Number(r.fields[FIELDS.addOn.price] ?? 0),
    }));

    // Onlinerabatten (10 % på tilvalg) gælder kun indtil kl. 12.00 dansk tid på
    // forestillingsdagen. Uden en kendt dato gives ingen rabat. Beregnes
    // serverside, så browserens tid aldrig kan omgå grænsen.
    const discountActive = show?.date ? onlineDiscountActive(show.date) : false;

    // Al validering og prisberegning ligger i den rene funktion — alle beløb
    // udledes af Airtable-værdierne, aldrig af input.
    const result = validateTicketCheckout(
      { tickets: body.tickets, addons: body.addons },
      {
        show,
        ticketTypes,
        addons,
        discountActive,
        showLabel: show ? showLabelFor(show) : "",
      }
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    // --- Kapacitet: er der overhovedet pladser nok? --------------------------
    //
    // Først et hurtigt tjek, så en kunde, der er for sent på den, får besked
    // UDEN at vi opretter en booking i Airtable. Det egentlige, bindende
    // greb om pladserne sker længere nede, når bookingen findes — dét er det,
    // der gør, at to kunder aldrig kan få den samme sidste plads.
    // Valideringen ovenfor afviser allerede et ukendt show; dette er kun for
    // at gøre det utvetydigt herefter.
    if (!show) {
      return NextResponse.json(
        { error: "Forestillingen findes ikke." },
        { status: 400 }
      );
    }
    const db = getDb();
    const kapaciteter = kapaciteterFor(show.kapacitetsjustering);
    await frigivUdloebne(db, show.id);
    const tagne = await hentTagne(db, show.id);
    for (const oenske of result.pladsoensker) {
      const tilbage = Math.max(
        0,
        kapaciteter[oenske.kategori] - tagne[oenske.kategori]
      );
      if (oenske.antal > tilbage) {
        return NextResponse.json(
          {
            error: ikkeNokBesked(KATEGORI_NAVN[oenske.kategori], tilbage),
            tilbage: Object.fromEntries(
              KAPACITETSKATEGORIER.map((k) => [
                k,
                Math.max(0, kapaciteter[k] - tagne[k]),
              ])
            ),
          },
          { status: 409 }
        );
      }
    }

    // --- Gavekort -------------------------------------------------------------
    //
    // Koderne tjekkes, før noget oprettes. Forkerte koder tæller som forsøg
    // pr. netforbindelse, så koder ikke kan gættes (lib/gavekort-brug.ts).
    // Selve beløbene holdes først, når bookingen findes (længere nede).
    const gavekortKoder: string[] = Array.isArray(body.gavekort)
      ? body.gavekort.filter((k: unknown) => typeof k === "string" && k.trim() !== "")
      : [];
    let fordeling: Extract<Fordeling, { ok: true }> = {
      ok: true,
      fradrag: [],
      gavekortOre: 0,
      tilBetalingOre: result.totals.totalOre,
      restPaaKortOre: 0,
    };
    if (gavekortKoder.length > 0) {
      const ipHash = hashIp(
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "ukendt"
      );
      if (await erSpaerret(db, ipHash)) {
        return NextResponse.json({ error: SPAERRET_BESKED }, { status: 429 });
      }
      const vurdering = await vurderGavekortListe(db, gavekortKoder);
      if (!vurdering.ok) {
        if (vurdering.ukendt) await registrerForkertForsoeg(db, ipHash);
        return NextResponse.json(
          { error: vurdering.besked, gavekort: vurdering.kode },
          { status: 400 }
        );
      }
      const f = fordelFradrag(result.totals.totalOre, vurdering.kort);
      if (!f.ok) {
        return NextResponse.json({ error: f.besked, gavekort: f.kode }, { status: 400 });
      }
      fordeling = f;
    }

    // --- Advarsel om dobbeltbooking ------------------------------------------
    //
    // Lige før der oprettes noget: har samme e-mail inden for den seneste time
    // betalt for samme forestilling med samme antal gæster? Så får kunden en
    // advarsel og vælger selv. Der er oprettet INTET endnu (ingen kunde,
    // booking, reservation eller betaling). "Bestil alligevel" sender samme
    // kald igen med bekraeftDobbeltbooking: true, og så springes tjekket over.
    // Fejler tjekket, sendes kunden videre som i dag (se lib/dobbeltbooking.ts).
    if (body.bekraeftDobbeltbooking !== true && customer.email) {
      let advar = false;
      try {
        advar = await tjekDobbeltbooking(
          {
            hentBetalteBookingIds: (email, fra) => hentBetalteBookingIds(db, email, fra),
            hentBooking: (id) => getRecord(TABLES.bookings, id),
            nu: () => new Date(),
            log: (besked, ctx) => console.error(besked, ctx),
          },
          { email: customer.email, showId: show.id, antal: result.totals.ticketCount }
        );
      } catch {
        console.error("Dobbeltbooking-tjek fejlede, kunden sendes videre til betaling");
      }
      if (advar) {
        // Kun ja/nej. Intet om den første booking.
        return NextResponse.json({ dobbeltbooking: true }, { status: 409 });
      }
    }

    const customerRecord = await createRecord(TABLES.customers, {
      [FIELDS.customer.name]: customer.name,
      [FIELDS.customer.company]: customer.company || "",
      [FIELDS.customer.phone]: customer.phone || "",
      [FIELDS.customer.email]: customer.email || "",
      [FIELDS.customer.address]: kundeAdresse.adresse,
      [FIELDS.customer.zip]: kundeAdresse.postnummer,
      [FIELDS.customer.city]: kundeAdresse.by,
    });
    // Tilfældigt nummer, der ikke kan gættes ud fra klokkeslættet (se lib/booking-no.ts).
    const bookingNo = generateBookingNo();

    const bookingFields: Record<string, unknown> = {
      [FIELDS.booking.bookingNo]: bookingNo,
      [FIELDS.booking.ticketCount]: result.totals.ticketCount,
      [FIELDS.booking.specialRequests]: specialRequests || "",
      [FIELDS.booking.status]: "Afventer betaling",
      [FIELDS.booking.discount]: result.totals.discountKr,
      [FIELDS.booking.customer]: [customerRecord.id],
      [FIELDS.booking.ticketBreakdown]: result.ticketBreakdown,
      // Tilvalg gemmes på bookingen (én linje pr. vare), så en senere
      // genbestilling kan lægges oven i dem.
      [FIELDS.booking.addons]: result.addonBreakdown,
      // Ugættelig nøgle til genbestilling (/genbestil?ref=<nr>&n=<nøgle>).
      [FIELDS.booking.key]: generateBookingKey(),
    };
    if (showId) {
      bookingFields[FIELDS.booking.show] = [showId];
    }
    if (matching?.wantsMatching) {
      bookingFields[FIELDS.booking.wantsMatching] = true;
      if (matching.ageGroup) bookingFields[FIELDS.booking.ageGroup] = matching.ageGroup;
      if (matching.location) bookingFields[FIELDS.booking.location] = matching.location;
      if (matching.interests) bookingFields[FIELDS.booking.interests] = matching.interests;
      if (matching.drinkPreference)
        bookingFields[FIELDS.booking.drinkPreference] = matching.drinkPreference;
      if (matching.note) bookingFields[FIELDS.booking.matchNote] = matching.note;
    }
    // Kun ved samtykke i cookie-banneret: det, der skal til for at melde købet
    // til Meta, når Viva har bekræftet betalingen (lib/meta). Ellers intet.
    if (metaPixelId()) {
      const sporing = sporingFraRequest(req.headers);
      if (sporing) bookingFields[FIELDS.booking.metaSporing] = sporingTilFelt(sporing);
    }
    const bookingRecord = await createRecord(TABLES.bookings, bookingFields);
    const origin = req.nextUrl.origin;

    // --- Det bindende greb om pladserne -------------------------------------
    //
    // Ét SQL-greb tager alle kategoriernes pladser på én gang, eller ingen af
    // dem. Nåede en anden kunde at tage den sidste plads i mellemtiden, bliver
    // det afvist HER — før kunden sendes til betaling. Bookingen bliver stående
    // som "Afventer betaling", præcis som en forladt bestilling gør i dag.
    const reservation = await reserverPladser(db, {
      showId: show.id,
      bookingId: bookingRecord.id,
      oensker: result.pladsoensker,
      kapaciteter,
      holdMinutter: HOLD_MINUTTER,
      kilde: "checkout",
    });
    if (!reservation.ok) {
      return NextResponse.json(
        {
          error: ikkeNokBesked(
            KATEGORI_NAVN[reservation.mangler.kategori],
            reservation.mangler.tilbage
          ),
          tilbage: reservation.tilbage,
        },
        { status: 409 }
      );
    }

    // Ledger-linjer og forventet total kommer direkte fra de validerede linjer
    // (fuld pris pr. linje; rabatten er trukket fra i totalen). Præcis dette
    // beløb oprettes betalingen på, så det trukne stemmer med det viste.
    const ledgerLines: TicketLineItem[] = result.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      amountSubtotalOre: l.amountSubtotalOre,
      kind: l.kind,
    }));
    const discountOre = result.totals.discountOre;

    // Pladserne er nu holdt. Går noget galt herfra og indtil gæsten er sendt
    // til betaling, skal de gives tilbage med det samme — ellers ville de stå
    // og blokere i 20 minutter for en bestilling, der aldrig blev til noget.
    //
    // Med gavekort holdes beløbene på kortene under en foreløbig reference,
    // før Viva-betalingen oprettes, så to samtidige køb aldrig kan bruge samme
    // kort. Referencen skiftes til betalingens, når den findes.
    const giftCardOre = fordeling.gavekortOre;
    const tilBetalingOre = fordeling.tilBetalingOre;
    const foreloebigRef = `GAVEKORT-${bookingNo}`;
    if (giftCardOre > 0) {
      const hold = await holdGavekort(db, {
        fradrag: fordeling.fradrag,
        bookingId: bookingRecord.id,
        bookingNo,
        paymentRef: foreloebigRef,
        holdMinutter: HOLD_MINUTTER,
      });
      if (!hold.ok) {
        await frigivForBooking(db, bookingRecord.id);
        return NextResponse.json(
          {
            error: `Gavekortet ${hold.kode} er netop blevet brugt i et andet køb.`,
            gavekort: hold.kode,
          },
          { status: 409 }
        );
      }
    }

    // Gavekortene dækker hele købet: ingen Viva-betaling. Bookingen gøres
    // betalt og billetten sendes med det samme, med præcis den samme kode,
    // som Viva-webhooken bruger.
    if (giftCardOre > 0 && tilBetalingOre === 0) {
      try {
        await createTicketPayment(db, {
          paymentRef: foreloebigRef,
          flow: "billet",
          bookingId: bookingRecord.id,
          bookingNo,
          customerEmail: customer.email || null,
          customerName: customer.name,
          expectedTotalOre: 0,
          discountOre,
          lineItems: ledgerLines,
          giftCardOre,
        });
        await knytBetalingsreference(db, bookingRecord.id, foreloebigRef);
        const betalt = await markTicketPaidByRef(db, {
          paymentRef: foreloebigRef,
          amountOre: 0,
          currency: "dkk",
        });
        if (betalt.status !== "paid") throw new Error("Gavekortkøbet kunne ikke markeres betalt");
        let forestilling = null;
        try {
          forestilling = await fulfillTicketPayment(betalt.payment);
        } catch (err) {
          await revertTicketPaidByRef(db, foreloebigRef);
          throw err;
        }
        await meldSalg(salgFraBillet(betalt.payment, forestilling));
      } catch (err) {
        await frigivGavekortForBetaling(db, foreloebigRef).catch(() => 0);
        await frigivForBooking(db, bookingRecord.id);
        throw err;
      }
      return NextResponse.json({
        betaltMedGavekort: true,
        bookingNo,
        restPaaKortKr: Math.round(fordeling.restPaaKortOre / 100),
      });
    }

    let payment;
    try {
      // Betaling oprettes hos den valgte udbyder (Viva) på tickets-sourcen.
      // tags[0] dirigerer webhooken; tags[1] bærer bookingId, så referencen kan
      // læses tilbage fra en verificeret transaktion — aldrig fra payloaden.
      const provider = getPaymentProvider("tickets");
      payment = await provider.createPayment({
        orderId: bookingRecord.id,
        orderNumber: bookingNo,
        eventId: showId ?? "",
        totalOre: tilBetalingOre,
        currency: "dkk",
        description: `Bakkens Hvile · billetter · ${bookingNo}`,
        origin,
        expiresInMinutes: CHECKOUT_EXPIRY_MINUTES,
        sourceCode: vivaSourceCode("tickets"),
        tags: ["billet", bookingRecord.id],
        merchantTrns: `${bookingNo} · billetter`,
      });
      // Gem det forventede beløb (til beløbskontrol) + linjer (til mailen) FØR
      // gæsten sendes til betaling. Fejler dette, sendes gæsten ikke afsted.
      // Med gavekort er det forventede beløb resten efter fradraget.
      await createTicketPayment(db, {
        paymentRef: payment.paymentRef,
        flow: "billet",
        bookingId: bookingRecord.id,
        bookingNo,
        customerEmail: customer.email || null,
        customerName: customer.name,
        expectedTotalOre: tilBetalingOre,
        discountOre,
        lineItems: ledgerLines,
        giftCardOre,
      });
      if (giftCardOre > 0) {
        await db.query(
          `UPDATE gift_card_redemptions SET payment_ref = $2
            WHERE payment_ref = $1 AND status = 'held'`,
          [foreloebigRef, payment.paymentRef]
        );
      }
      // Knyt betalingens reference til reservationen, så webhooken kan finde
      // pladserne igen — både når betalingen lykkes og når den fejler.
      await knytBetalingsreference(db, bookingRecord.id, payment.paymentRef);
    } catch (err) {
      await frigivForBooking(db, bookingRecord.id);
      if (giftCardOre > 0) {
        await frigivGavekortForBetaling(db, foreloebigRef).catch(() => 0);
        if (payment) await frigivGavekortForBetaling(db, payment.paymentRef).catch(() => 0);
      }
      throw err;
    }

    return NextResponse.json({ url: payment.redirectUrl });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Booking kunne ikke oprettes. Prøv igen." },
      { status: 500 }
    );
  }
}
