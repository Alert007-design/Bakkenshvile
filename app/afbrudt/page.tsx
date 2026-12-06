import BookingShell from "../components/BookingShell";
import ReturBesked from "../components/ReturBesked";
import { getDb } from "@/lib/db";
import { vivaProvider } from "@/lib/payments/viva";
import { findReturStatus, logRetur, type ReturStatus } from "@/lib/betalingsretur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

// Vivas fælles failure-URL (sat på tickets-sourcen) for billetkøb og
// genbestilling. Viva hægter ?s, ?t og lang på, og ved gæstens annullering også
// ?cancel.
//
// Viva har sendt gæster hertil, selv om betalingen gik igennem. Siden slår
// derfor altid op, om betalingen er registreret, før den skriver noget. "Der er
// ikke trukket noget" vises kun, når gæsten selv har annulleret, og betalingen
// ikke er registreret. Siden er ren læsning.
export default async function AfbrudtPage({
  searchParams,
}: {
  searchParams: { cancel?: string; s?: string; t?: string };
}) {
  const orderCode = typeof searchParams.s === "string" ? searchParams.s : "";
  const transactionId = typeof searchParams.t === "string" ? searchParams.t : "";
  const annulleret = searchParams.cancel !== undefined;

  let status: ReturStatus;
  try {
    status = await findReturStatus(orderCode, transactionId, {
      db: getDb(),
      verify: (l) => vivaProvider.verifyPayment(l),
      // Ved annullering er betalingen næsten aldrig gået igennem: ét opslag er nok.
      forsoeg: annulleret ? 0 : 3,
    });
  } catch {
    status = { state: "pending" };
  }
  logRetur("afbrudt", orderCode, status);

  return (
    <BookingShell>
      <div className="page">
        <ReturBesked status={status} annulleret={annulleret} />
      </div>
    </BookingShell>
  );
}
