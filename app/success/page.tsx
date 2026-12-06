import BookingShell from "../components/BookingShell";
import { getDb } from "@/lib/db";
import { vivaProvider } from "@/lib/payments/viva";
import { findReturStatus, logRetur, type ReturStatus } from "@/lib/betalingsretur";
import ReturBesked from "../components/ReturBesked";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Kvittering — Bakkens Hvile",
  description: "Bekræftelse af din betaling hos Bakkens Hvile.",
  robots: { index: false, follow: false },
};

// Vivas fælles success-URL (sat på tickets-sourcen). Viva hægter selv
// ?s={orderCode}&t={transactionId}&lang=.. på — den bærer IKKE vores bookingnr.
//
// Siden viser kun "Betaling gennemført", når betalingen er bekræftet: enten hos
// Viva (rigtigt orderCode, beløb og valuta) eller i vores egen betalingsliste,
// som webhooken opdaterer. Er betalingen endnu ikke registreret, prøver siden
// igen et par sekunder og viser ellers en rolig besked. Siden er ren læsning.
export default async function SuccessPage({
  searchParams,
}: {
  searchParams: { s?: string; t?: string };
}) {
  const orderCode = typeof searchParams.s === "string" ? searchParams.s : "";
  const transactionId = typeof searchParams.t === "string" ? searchParams.t : "";

  let status: ReturStatus;
  try {
    status = await findReturStatus(orderCode, transactionId, {
      db: getDb(),
      verify: (l) => vivaProvider.verifyPayment(l),
    });
  } catch {
    status = { state: "pending" };
  }
  logRetur("success", orderCode, status);

  return (
    <BookingShell>
      <div className="page">
        <ReturBesked status={status} />
      </div>
    </BookingShell>
  );
}
