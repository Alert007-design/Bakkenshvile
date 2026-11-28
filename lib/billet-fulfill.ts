// Fuldførelse af en betalt billet-, genbestillings- eller prisforskelsbetaling.
//
// Flyttet hertil fra Viva-webhooken (28-11-2026), så den samme kode bruges,
// både når kunden har betalt hos Viva, og når gavekort dækker hele købet, så
// der slet ikke er en Viva-betaling (app/api/checkout/route.ts).

import { getDb } from "@/lib/db";
import type { TicketPaymentRow } from "@/lib/ticket-payments";
import { getRecord, updateRecord, TABLES, FIELDS } from "@/lib/airtable";
import { buildBookingView } from "@/lib/genbestil";
import { fulfillGenbestilling } from "@/lib/genbestil-fulfill";
import { fulfillPrisforskel } from "@/lib/prisforskel-fulfill";
import type { Forestilling } from "@/lib/salgsmail";
import { ticketEmailHtml, daDateShort, showYear } from "@/lib/ticket-email";
import { orderEmailHtml } from "@/lib/order-email";
import { ADDON_DISCOUNT_LABEL } from "@/lib/pricing";
import { sendMail, EMAIL_REPLY_TO } from "@/lib/resend";
import { hentTagne, markerSolgt, markerSolgtForBooking } from "@/lib/seat-holds";
import { hentSelskab, markerSelskabBetalt, tilvalgstekst } from "@/lib/selskab";
import {
  KAPACITETSKATEGORIER,
  KATEGORI_NAVN,
  kapaciteterFor,
} from "@/lib/kapacitet";
import { getShowDate } from "@/lib/events";
import { brugGavekortForBetaling } from "@/lib/gavekort-brug";

/**
 * Kort advarsel til kontoret, når pladsbogen ikke kunne opdateres for en
 * betalt billet. Kunden har fået sin billet; det er kun tællingen, der
 * mangler, og den kan rettes i hånden på /admin/kapacitet.
 *
 * Må aldrig kaste — den kaldes fra en catch, hvor billetten skal frem uanset.
 */
async function advarOmPladsbogsfejl(bookingNo: string): Promise<void> {
  try {
    await sendMail({
      to: EMAIL_REPLY_TO,
      subject: `Pladsoptællingen mangler en betalt billet — ${bookingNo}`,
      html: orderEmailHtml({
        heading: "Pladsoptællingen kunne ikke opdateres",
        bookingNo,
        lineItems: [
          {
            description: "Billetten er betalt, og kunden har fået sin billet",
            quantity: 1,
            amountSubtotalOre: 0,
          },
        ],
        discountKr: 0,
        totalLabel: "Handling",
        total: "Se efter tallene",
        footerNote:
          "Pladserne blev ikke talt med i pladsbogen. Bookingen og mailen er i orden. Gå ind på /admin/kapacitet og se, om tallene stemmer for forestillingen — ellers vil der kunne sælges flere billetter, end der er plads til.",
      }),
    });
  } catch (err) {
    console.error("Kunne ikke sende advarsel om manglende pladsoptælling");
  }
}

/**
 * Sender en advarsel til kontoret, når en betaling er kommet ind EFTER at
 * reservationen var udløbet. Kunden har betalt og får sin billet, men det kan
 * have gjort en kategori oversolgt — og det skal huset kunne nå at reagere på.
 *
 * Best-effort: en fejl her må aldrig vælte billetten. Mailen sendes kun, hvis
 * en kategori faktisk er kommet over loftet.
 */
async function advarOmSenBetaling(
  showId: string,
  bookingNo: string
): Promise<void> {
  try {
    const show = await getShowDate(showId);
    if (!show) return;
    const kapaciteter = kapaciteterFor(show.kapacitetsjustering);
    const tagne = await hentTagne(getDb(), showId);
    const over = KAPACITETSKATEGORIER.filter(
      (k) => tagne[k] > kapaciteter[k]
    ).map(
      (k) =>
        `${KATEGORI_NAVN[k]}: ${tagne[k]} solgt mod ${kapaciteter[k]} pladser`
    );
    if (over.length === 0) return;

    await sendMail({
      to: EMAIL_REPLY_TO,
      subject: `Oversolgt forestilling — ${show.title} ${show.date} (booking ${bookingNo})`,
      html: orderEmailHtml({
        heading: "En kategori er blevet oversolgt",
        bookingNo,
        lineItems: over.map((tekst) => ({
          description: tekst,
          quantity: 1,
          amountSubtotalOre: 0,
        })),
        discountKr: 0,
        totalLabel: "Forestilling",
        total: `${show.title} ${show.date} kl. ${show.time}`,
        footerNote:
          "Betalingen kom ind, efter at kundens reservation var udløbet. Kunden har betalt og har fået sin billet. Se efter, om der skal findes en plads, eller om der skal refunderes.",
      }),
    });
  } catch (err) {
    console.error("Kunne ikke sende advarsel om oversalg");
  }
}

/**
 * Opdaterer Airtable og sender bekræftelsesmail for en betalt billet- eller
 * genbestilling. Kaldes KUN af den kalder, der vandt pending → paid-overgangen.
 * Kaster ved fejl, så kalderen kan frigive overgangen igen.
 */
/**
 * Fuldfører en betalt billet- eller genbestilling. Returnerer forestillingens
 * detaljer (til salgsmailen), når de kunne hentes – ellers null.
 */
export async function fulfillTicketPayment(
  payment: TicketPaymentRow
): Promise<Forestilling | null> {
  const paidKr = Math.round(payment.expectedTotalOre / 100);
  const discountKr = Math.round(payment.discountOre / 100);
  const gavekortKr = Math.round((payment.giftCardOre ?? 0) / 100);

  // Billetkøb: gør de holdte pladser til et endeligt salg, FØR Airtable og
  // mailen. Er reservationen nået at udløbe, får kunden alligevel sin billet —
  // de har betalt — og pladserne tages igen. Kan det ikke lade sig gøre, fordi
  // kategorien derved bliver oversolgt, sendes en advarsel til kontoret.
  // Genbestilling af drikkevarer har ingen pladser og røres ikke.
  //
  // Fejler pladsbogen, må det ALDRIG stoppe billetten: kunden har betalt, og
  // bookingen skal opdateres og mailen sendes. Fejlen logges, og kontoret får
  // en kort advarsel, så tallene kan rettes bagefter.
  if (payment.flow === "billet") {
    try {
      let salg = await markerSolgt(getDb(), payment.paymentRef);
      // Står betalingens reference ikke på pladserne (et stort selskab, der
      // har startet flere betalinger og betaler en ældre), sælges pladserne
      // via bookingen i stedet.
      if (salg.linjer === 0) {
        salg = await markerSolgtForBooking(getDb(), payment.bookingId);
      }
      if (salg.udloebet && salg.showId) {
        await advarOmSenBetaling(salg.showId, payment.bookingNo);
      }
    } catch (err) {
      console.error("Pladsbogen kunne ikke opdateres for en betalt billet", {
        bookingNo: payment.bookingNo,
      });
      await advarOmPladsbogsfejl(payment.bookingNo);
    }
  }

  if (payment.flow === "prisforskel") {
    // Prisforskel efter en flytning til en dyrere dato (lib/flyt-booking.ts).
    // Pladserne er allerede flyttet, og billetten er sendt. Her lægges beløbet
    // på bookingen, og kunden får en kvittering. Fejler mailen, efter at
    // Airtable er opdateret, kastes der IKKE.
    await fulfillPrisforskel(payment);
    return null;
  }

  if (payment.flow === "genbestil") {
    // Lægger drinks oven i bookingen og sender bekræftelsen. Fejler mailen,
    // efter at Airtable er opdateret, kastes der IKKE (så tælles drinksene ikke
    // dobbelt ved Vivas genforsøg); kontoret får i stedet besked.
    await fulfillGenbestilling(payment);
    return null;
  }

  // Gavekort brugt i købet: fradraget gøres endeligt. Det må aldrig stoppe
  // billetten; kunden har betalt. Fejler det, kan kontoret se det på
  // /admin/gavekort, hvor kortet så stadig står med holdt beløb.
  if (payment.flow === "billet" && (payment.giftCardOre ?? 0) > 0) {
    try {
      await brugGavekortForBetaling(getDb(), payment.paymentRef);
    } catch (err) {
      console.error("Gavekort kunne ikke gøres endeligt", { bookingNo: payment.bookingNo });
    }
  }

  // flow === "billet": markér betalt og send billetten.
  // Store selskaber vælger drikkevarer først på betalingssiden; de gemmes på
  // bookingen her. Almindelige køb har allerede fået dem ved bestillingen.
  // Fejler opslaget (fx hvis migration 007 endnu ikke er kørt), behandles
  // betalingen som et almindeligt billetkøb. Det må aldrig stoppe billetten.
  const selskab = await hentSelskab(getDb(), payment.bookingId).catch(() => null);
  const drikke = selskab ? tilvalgstekst(payment.lineItems) : "";
  await updateRecord(TABLES.bookings, payment.bookingId, {
    [FIELDS.booking.status]: "Betalt",
    // Hele købets værdi, også den del, der er betalt med gavekort.
    [FIELDS.booking.totalPaid]: paidKr + gavekortKr,
    ...(selskab && drikke
      ? { [FIELDS.booking.addons]: drikke, [FIELDS.booking.discount]: discountKr }
      : {}),
  });
  if (selskab) await markerSelskabBetalt(getDb(), payment.bookingId).catch(() => false);
  // Forestillingens detaljer hentes fra bookingen. Fejler opslaget, sendes
  // billetten stadig — blot uden de detaljer, vi ikke kunne hente.
  let showTitle = "";
  let showDateIso = "";
  let showTime = "";
  let seats = "";
  let kundeAdresse = { adresse: "", postnummer: "", by: "" };
  let hentet = false;
  try {
    const bk = await getRecord(TABLES.bookings, payment.bookingId);
    const view = await buildBookingView(bk);
    showTitle = view.showTitle;
    showDateIso = view.showDate;
    showTime = view.showTime;
    seats = view.ticketBreakdown;
    kundeAdresse = { adresse: view.address, postnummer: view.zip, by: view.city };
    hentet = true;
  } catch (e) {
    console.error("Kunne ikke hente forestillingsdata til billet");
  }
  if (payment.customerEmail) {
    const subtotalKr = paidKr + gavekortKr + discountKr;
    await sendMail({
      to: payment.customerEmail,
      subject: showDateIso
        ? `Din billet til Bakkens Hvile ${daDateShort(showDateIso)} — ${payment.bookingNo}`
        : `Din billet til Bakkens Hvile — ${payment.bookingNo}`,
      html: ticketEmailHtml({
        customerName: payment.customerName ?? "",
        bookingNo: payment.bookingNo,
        showTitle,
        showDateIso,
        showTime,
        seats,
        isJubilee: showYear(showDateIso) === 2027,
        lineItems: payment.lineItems,
        subtotalKr,
        discountKr,
        totalKr: paidKr,
        gavekortKr,
        discountLabel: ADDON_DISCOUNT_LABEL,
      }),
    });
  }
  return hentet
    ? { titel: showTitle, datoIso: showDateIso, tid: showTime, pladser: seats, kundeAdresse }
    : null;
}
