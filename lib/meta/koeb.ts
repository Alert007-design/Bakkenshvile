import { getRecord, TABLES, FIELDS } from "@/lib/airtable";
import type { TicketPaymentRow } from "@/lib/ticket-payments";
import { metaPixelId, sendKoeb, type KoebUdfald } from "./capi";
import { sporingFraFelt } from "./sporing";

/**
 * Efter en bekræftet billetbetaling: meld købet til Meta, hvis gæsten sagde ja til cookies ved købet. Kun flowet
 * "billet" (ikke genbestilling eller prisforskel). Kaster aldrig og påvirker aldrig billetten eller mailen.
 */
export async function meldKoebTilMeta(
  payment: Pick<TicketPaymentRow, "flow" | "bookingId" | "paymentRef" | "expectedTotalOre" | "customerEmail">,
  hentSporingsfelt: (bookingId: string) => Promise<unknown> = async (id) =>
    (await getRecord(TABLES.bookings, id)).fields[FIELDS.booking.metaSporing],
  send: typeof sendKoeb = sendKoeb,
): Promise<KoebUdfald | "ikke_billet"> {
  if (payment.flow !== "billet") return "ikke_billet";
  if (!metaPixelId()) return "slaaet_fra";
  try {
    const sporing = sporingFraFelt(await hentSporingsfelt(payment.bookingId));
    return await send({
      orderCode: payment.paymentRef,
      beloebKr: Math.round(payment.expectedTotalOre) / 100,
      email: payment.customerEmail,
      sporing,
    });
  } catch {
    console.error(`Meta: bookingen kunne ikke læses, købet er ikke meldt (ordre ${payment.paymentRef})`);
    return "fejlet";
  }
}
