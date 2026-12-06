// Fælles kontrol for de to sider, Viva sender gæsten tilbage til efter
// betaling: /success og /afbrudt.
//
// Baggrund (december 2026): flere gæster blev sendt til /afbrudt eller fik
// "kunne ikke bekræfte" på /success, selv om betalingen var gået igennem og
// billetten var sendt. Begge sider spørger derfor nu først vores egen
// betalingsliste (ticket_payments), som webhooken opdaterer, og først derefter
// Viva. Siderne er stadig ren læsning: her oprettes eller ændres aldrig noget.
//
// Bookingnummeret vises kun, når betalingen er bekræftet hos Viva med
// transaktions-id. Er betalingen kun kendt fra vores egen liste (via orderCode
// alene), vises en generel bekræftelse uden bookingnummer.

import type { Queryable } from "@/lib/db";
import { getTicketPayment, type TicketPaymentRow } from "@/lib/ticket-payments";
import type { VerifiedPayment } from "@/lib/payments/types";

export type ReturStatus =
  | { state: "paid"; bookingNo: string | null; isReorder: boolean }
  | { state: "pending" }
  | { state: "unknown" };

export interface ReturDeps {
  db: Queryable;
  /** Slår transaktionen op hos Viva. Må kaste; det behandles som "ikke bekræftet". */
  verify: (lookup: { paymentRef: string; transactionId: string }) => Promise<VerifiedPayment | null>;
  /** Pause mellem forsøg. Kan erstattes i tests. */
  vent?: (ms: number) => Promise<void>;
  /** Antal ekstra forsøg, hvis betalingen endnu ikke er registreret. */
  forsoeg?: number;
  pauseMs?: number;
}

const ORDER_CODE = /^\d{10,20}$/;

function standardVent(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function hentRaekke(db: Queryable, orderCode: string): Promise<TicketPaymentRow | null> {
  try {
    return await getTicketPayment(db, orderCode);
  } catch {
    return null;
  }
}

async function bekraeftHosViva(
  deps: ReturDeps,
  row: TicketPaymentRow,
  transactionId: string
): Promise<boolean> {
  if (!transactionId) return false;
  try {
    const v = await deps.verify({ paymentRef: row.paymentRef, transactionId });
    return (
      !!v &&
      v.status === "paid" &&
      v.amountOre === row.expectedTotalOre &&
      v.currency.toLowerCase() === row.currency.toLowerCase()
    );
  } catch {
    return false;
  }
}

/**
 * Finder ud af, om betalingen bag en tilbagevisning fra Viva er gennemført.
 *
 *  - "paid": betalt. bookingNo er kun sat, hvis Viva har bekræftet
 *    transaktionen (beløb og valuta stemmer).
 *  - "pending": ordren findes hos os, men betalingen er ikke registreret endnu
 *    (efter et par forsøg).
 *  - "unknown": ingen gyldig ordre at slå op.
 */
export async function findReturStatus(
  orderCode: string,
  transactionId: string,
  deps: ReturDeps
): Promise<ReturStatus> {
  if (!orderCode || !ORDER_CODE.test(orderCode)) return { state: "unknown" };

  const vent = deps.vent ?? standardVent;
  const forsoeg = deps.forsoeg ?? 3;
  const pauseMs = deps.pauseMs ?? 1500;

  for (let i = 0; i <= forsoeg; i++) {
    const row = await hentRaekke(deps.db, orderCode);
    if (!row) return { state: "unknown" };

    const isReorder = row.flow === "genbestil";

    if (await bekraeftHosViva(deps, row, transactionId)) {
      return { state: "paid", bookingNo: row.bookingNo, isReorder };
    }
    if (row.status === "paid") {
      return { state: "paid", bookingNo: null, isReorder };
    }
    if (row.status === "failed" || row.status === "refunded") {
      return { state: "pending" };
    }
    if (i < forsoeg) await vent(pauseMs);
  }
  return { state: "pending" };
}

/** Én linje til runtime-loggen, uden personoplysninger. */
export function logRetur(side: "success" | "afbrudt", orderCode: string, status: ReturStatus): void {
  const ref = ORDER_CODE.test(orderCode) ? orderCode : "(mangler)";
  const ekstra = status.state === "paid" ? (status.bookingNo ? " (bekræftet hos Viva)" : " (fra egen liste)") : "";
  console.info(`Betalingsretur ${side}: ordre ${ref} → ${status.state}${ekstra}`);
}
