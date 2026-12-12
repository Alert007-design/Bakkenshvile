"use client";

import { useEffect } from "react";
import { metaSpor } from "./meta-klient";

/**
 * Gennemført billetkøb til Meta fra kvitteringssiden. Samme event-id som serveren bruger (lib/meta/capi.ts), så Meta
 * kun tæller købet én gang. Gør intet uden samtykke (pixelen er så ikke indlæst).
 */
export default function MetaKoeb({ eventId, beloebKr, orderCode }: { eventId: string; beloebKr: number; orderCode: string }) {
  useEffect(() => {
    // Pixelen indlæses af layoutet; vent et øjeblik, så den er klar.
    const t = setTimeout(() => metaSpor("Purchase", { value: beloebKr, currency: "DKK", order_id: orderCode }, eventId), 600);
    return () => clearTimeout(t);
  }, [eventId, beloebKr, orderCode]);
  return null;
}
