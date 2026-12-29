import type { Metadata } from "next";
import { listRecords, TABLES, FIELDS, priceGroupName } from "@/lib/airtable";
import { kategoriFraAirtable } from "@/lib/kapacitet";
import { listShowDates } from "@/lib/events";
import { getDb } from "@/lib/db";
import { hentLedigeForShows } from "@/lib/ledige-billetter";
import { onlineDiscountActive } from "@/lib/genbestil";
import BookingClient from "../components/BookingClient";
import BookingShell from "../components/BookingShell";
import JsonLd from "../components/JsonLd";
import { pageMetadata, eventsJsonLd, breadcrumbs } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = pageMetadata("billetter");

export default async function Page() {
  // Kun kommende datoer vises i billetkøbet — afholdte forestillinger filtreres
  // fra i den fælles kilde (lib/events).
  const [alleShows, ticketTypes, addOns] = await Promise.all([
    listShowDates(),
    listRecords(TABLES.ticketTypes),
    listRecords(TABLES.addOns),
  ]);

  // Kan tallene ikke hentes, vises oversigten uden dem. Billetkøbet tjekker
  // selv pladserne igen.
  let ledige = new Map<string, number>();
  try {
    ledige = await hentLedigeForShows(getDb(), alleShows);
  } catch (err) {
    console.error("Kunne ikke hente ledige billetter til datooversigten", err);
  }

  // Er alle billetter væk, er datoen udsolgt, også uden flueben i Airtable.
  const shows = alleShows.map((s) => ({
    ...s,
    soldOut: s.soldOut || ledige.get(s.id) === 0,
  }));

  const showDates = shows.map((s) => ({
    ...s,
    ledige: ledige.get(s.id) ?? null,
    // Onlinerabatten på drikkevarer er kun aktiv indtil kl. 12.00 dansk tid
    // på forestillingsdagen. Beregnes serverside (per request, da siden er
    // force-dynamic), så visningen matcher det checkout håndhæver.
    discountActive: s.date ? onlineDiscountActive(s.date) : false,
  }));

  const tickets = ticketTypes.map((r) => ({
    id: r.id,
    category: String(r.fields[FIELDS.ticketType.category] ?? ""),
    price: Number(r.fields[FIELDS.ticketType.price] ?? 0),
    fee: Number(r.fields[FIELDS.ticketType.fee] ?? 0),
    maxCount: Number(r.fields[FIELDS.ticketType.maxCount] ?? 0),
    priceGroup: priceGroupName(r.fields[FIELDS.ticketType.priceGroup]),
    // Afgør hvilken pladskategori billettypen tæller fra, så "(12 tilbage)"
    // kan vises ud for netop den kategori.
    kapacitetskategori: kategoriFraAirtable(
      r.fields[FIELDS.ticketType.kapacitetskategori]
    ),
  }));

  const addons = addOns.map((r) => ({
    id: r.id,
    name: String(r.fields[FIELDS.addOn.name] ?? ""),
    price: Number(r.fields[FIELDS.addOn.price] ?? 0),
    category: String(r.fields[FIELDS.addOn.category] ?? "Andet"),
  }));

  return (
    <BookingShell>
      {/* Event-structured data bygges af PRÆCIS samme forestillingsliste som
          datovælgeren herunder (lib/events.ts) — synligt indhold og schema kan
          derfor aldrig være uenige om datoer eller udsolgt-status. */}
      <JsonLd
        data={[
          ...eventsJsonLd(shows, tickets),
          breadcrumbs([
            ["Forside", "/"],
            ["Billetter", "/book"],
          ]),
        ]}
      />
      <BookingClient showDates={showDates} tickets={tickets} addons={addons} />
    </BookingShell>
  );
}
