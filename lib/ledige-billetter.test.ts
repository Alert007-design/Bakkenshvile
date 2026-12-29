// Tests for det samlede antal ledige billetter på datooversigten.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";
import { hentLedigeForShows } from "@/lib/ledige-billetter";
import { ledigeTekst } from "@/lib/ledige-tekst";
import { reserverPladser } from "@/lib/seat-holds";
import { STANDARD_KAPACITET } from "@/lib/kapacitet";

let db: Queryable;
const A = "recShow0000000001";
const B = "recShow0000000002";
const show = (id: string, ekstra = {}) => ({
  id,
  soldOut: false,
  kapacitetsjustering: {},
  ...ekstra,
});

const reserver = (showId: string, aplusForrest: number, b: number) =>
  reserverPladser(db, {
    showId,
    bookingId: "recBooking0000001",
    oensker: [
      { kategori: "aplusForrest", antal: aplusForrest },
      { kategori: "b", antal: b },
    ],
    kapaciteter: STANDARD_KAPACITET,
    holdMinutter: 20,
    kilde: "checkout",
  });

beforeAll(async () => {
  db = new PGlite() as unknown as Queryable;
  await applyMigrations(db);
});
beforeEach(async () => {
  await db.query("DELETE FROM seat_holds");
  await db.query("DELETE FROM seat_counters");
});

describe("hentLedigeForShows", () => {
  it("lægger kategorierne sammen og holder forestillingerne adskilt", async () => {
    await reserver(A, 4, 2);
    const ledige = await hentLedigeForShows(db, [show(A), show(B)]);
    expect(ledige.get(A)).toBe(166);
    expect(ledige.get(B)).toBe(172);
  });

  it("bruger den justerede kapacitet og går aldrig under nul i en kategori", async () => {
    await reserver(A, 4, 2);
    const kapacitetsjustering = { aplusForrest: 0, aplusBagerst: 0, a: 2, b: 6 };
    const ledige = await hentLedigeForShows(db, [show(A, { kapacitetsjustering })]);
    expect(ledige.get(A)).toBe(6);
  });

  it("giver nul, når forestillingen er meldt udsolgt", async () => {
    const ledige = await hentLedigeForShows(db, [show(A, { soldOut: true })]);
    expect(ledige.get(A)).toBe(0);
  });

  it("giver udløbne reservationer tilbage", async () => {
    await reserver(A, 4, 2);
    await db.query("UPDATE seat_holds SET expires_at = now() - interval '1 minute'");
    expect((await hentLedigeForShows(db, [show(A)])).get(A)).toBe(172);
  });

  it("tåler en tom liste", async () => {
    expect((await hentLedigeForShows(db, [])).size).toBe(0);
  });
});

describe("ledigeTekst", () => {
  it("bøjer ental og flertal", () => {
    expect(ledigeTekst(1)).toBe("1 billet tilbage");
    expect(ledigeTekst(38)).toBe("38 billetter tilbage");
  });
});
