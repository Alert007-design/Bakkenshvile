// Ledige billetter i alt pr. forestilling til datooversigten på /book.
// Samme regler som billetkøbet: kapacitet minus reserveret og solgt, og
// udsolgt-fluebenet i Airtable giver altid nul.

import type { Queryable } from "@/lib/db";
import type { ShowDate } from "@/lib/events";
import { KAPACITETSKATEGORIER, byggOversigt, kapaciteterFor } from "@/lib/kapacitet";
import { frigivUdloebneForShows, hentTagneForShows } from "@/lib/seat-holds";

/** Alle forestillinger hentes samlet, så antallet af datoer ikke giver flere opslag. */
export async function hentLedigeForShows(
  db: Queryable,
  shows: Pick<ShowDate, "id" | "soldOut" | "kapacitetsjustering">[]
): Promise<Map<string, number>> {
  const ids = shows.map((s) => s.id);
  await frigivUdloebneForShows(db, ids);
  const tagne = await hentTagneForShows(db, ids);
  const ud = new Map<string, number>();
  for (const s of shows) {
    const oversigt = byggOversigt({
      kapaciteter: kapaciteterFor(s.kapacitetsjustering),
      tagne: tagne.get(s.id)!,
      manueltUdsolgt: s.soldOut,
    });
    ud.set(
      s.id,
      KAPACITETSKATEGORIER.reduce((sum, k) => sum + oversigt[k].tilbage, 0)
    );
  }
  return ud;
}
