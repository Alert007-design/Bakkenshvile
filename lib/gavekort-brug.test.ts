import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";
import {
  MAKS_GAVEKORT_PR_KOEB,
  MAKS_FORKERTE_FORSOEG,
  vurderGavekortListe,
  fordelFradrag,
  holdGavekort,
  brugGavekortForBetaling,
  frigivGavekortForBetaling,
  frigivUdloebneGavekort,
  restbeloebOre,
  gavekortBrug,
  hashIp,
  erSpaerret,
  registrerForkertForsoeg,
} from "@/lib/gavekort-brug";
import { getGiftCardByCode } from "@/lib/gift-cards";

let db: Queryable & { query: PGlite["query"] };
const NU = new Date("2026-12-01T12:00:00Z");

async function kort(
  code: string,
  amountOre: number,
  status = "paid",
  expires = "2029-01-01T00:00:00Z"
) {
  await db.query(
    `INSERT INTO gift_cards
       (payment_ref, gift_card_no, code, amount_ore, purchaser_name, purchaser_email,
        recipient_email, status, paid_at, expires_at)
     VALUES ($1, $2, $3, $4, 'Køber', 'k@eksempel.dk', 'm@eksempel.dk', $5, now(), $6)`,
    [`REF-${code}`, `GK-${code}`, code, amountOre, status, expires]
  );
}

beforeAll(async () => {
  db = new PGlite() as unknown as Queryable & { query: PGlite["query"] };
  await applyMigrations(db);
});

beforeEach(async () => {
  await db.query("TRUNCATE gift_cards");
  await db.query("TRUNCATE gift_card_redemptions");
  await db.query("TRUNCATE gift_card_lookup_failures");
});

describe("migration 011", () => {
  it("tilføjer gift_card_ore til ticket_payments med 0 som standard", async () => {
    const { rows } = await db.query<{ column_default: string }>(
      `SELECT column_default FROM information_schema.columns
        WHERE table_name = 'ticket_payments' AND column_name = 'gift_card_ore'`
    );
    expect(rows[0]?.column_default).toBe("0");
  });
});

describe("vurderGavekortListe", () => {
  it("godtager både nye og gamle koder, uanset store/små bogstaver og mellemrum", async () => {
    await kort("BH-ABCD-EFGH", 50000);
    await kort("8376-C525", 40000);
    const r = await vurderGavekortListe(db, [" bh-abcd-efgh ", "8376-c525"], NU);
    expect(r).toEqual({
      ok: true,
      kort: [
        { code: "BH-ABCD-EFGH", saldoOre: 50000 },
        { code: "8376-C525", saldoOre: 40000 },
      ],
    });
  });

  it("afviser ukendte, ubetalte, brugte og udløbne gavekort med en dansk besked", async () => {
    await kort("BRUGT-1", 10000, "used");
    await kort("VENTER-1", 10000, "pending");
    await kort("GAMMEL-1", 10000, "paid", "2026-11-01T00:00:00Z");
    for (const [kode, ord] of [
      ["FINDES-IKKE", "findes ikke"],
      ["BRUGT-1", "allerede brugt"],
      ["VENTER-1", "ikke betalt"],
      ["GAMMEL-1", "udløbet"],
    ]) {
      const r = await vurderGavekortListe(db, [kode], NU);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.kode).toBe(kode);
        expect(r.besked).toContain(ord);
        expect(r.besked).not.toContain("—");
      }
    }
  });

  it("afviser samme kode to gange og flere end det tilladte antal", async () => {
    await kort("A-1", 10000);
    const dublet = await vurderGavekortListe(db, ["A-1", "a-1"], NU);
    expect(dublet.ok).toBe(false);
    const mange = await vurderGavekortListe(
      db,
      Array.from({ length: MAKS_GAVEKORT_PR_KOEB + 1 }, (_, i) => `K-${i}`),
      NU
    );
    expect(mange.ok).toBe(false);
  });

  it("afviser et gavekort, der allerede er brugt på hjemmesiden, og nævner baren", async () => {
    await kort("A-1", 50000);
    await holdGavekort(db, {
      fradrag: [{ code: "A-1", ore: 20000 }],
      bookingId: "rec1",
      bookingNo: "BH1",
      paymentRef: "P1",
      holdMinutter: 20,
      nu: NU,
    });
    const r = await vurderGavekortListe(db, ["A-1"], NU);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.besked).toContain("baren");
  });

  it("et udløbet hold spærrer ikke længere", async () => {
    await kort("A-1", 50000);
    await holdGavekort(db, {
      fradrag: [{ code: "A-1", ore: 20000 }],
      bookingId: "rec1",
      bookingNo: "BH1",
      paymentRef: "P1",
      holdMinutter: 20,
      nu: NU,
    });
    const senere = new Date(NU.getTime() + 21 * 60_000);
    expect(await frigivUdloebneGavekort(db, senere)).toBe(1);
    const r = await vurderGavekortListe(db, ["A-1"], senere);
    expect(r.ok).toBe(true);
  });
});

describe("fordelFradrag", () => {
  it("trækker kortene fra i rækkefølge, til købet er dækket", () => {
    const r = fordelFradrag(100000, [
      { code: "A", saldoOre: 40000 },
      { code: "B", saldoOre: 30000 },
    ]);
    expect(r).toEqual({
      ok: true,
      fradrag: [
        { code: "A", ore: 40000 },
        { code: "B", ore: 30000 },
      ],
      gavekortOre: 70000,
      tilBetalingOre: 30000,
      restPaaKortOre: 0,
    });
  });

  it("dækker et gavekort hele købet, er der 0 at betale og en rest på kortet", () => {
    const r = fordelFradrag(30000, [{ code: "A", saldoOre: 50000 }]);
    expect(r).toEqual({
      ok: true,
      fradrag: [{ code: "A", ore: 30000 }],
      gavekortOre: 30000,
      tilBetalingOre: 0,
      restPaaKortOre: 20000,
    });
  });

  it("afviser et gavekort, der ikke skal bruges, fordi købet allerede er dækket", () => {
    const r = fordelFradrag(30000, [
      { code: "A", saldoOre: 50000 },
      { code: "B", saldoOre: 10000 },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kode).toBe("B");
  });

  it("uden gavekort er alt til betaling", () => {
    expect(fordelFradrag(30000, [])).toEqual({
      ok: true,
      fradrag: [],
      gavekortOre: 0,
      tilBetalingOre: 30000,
      restPaaKortOre: 0,
    });
  });
});

describe("hold, brug og frigiv", () => {
  const hold = (paymentRef: string, fradrag: { code: string; ore: number }[]) =>
    holdGavekort(db, {
      fradrag,
      bookingId: "rec1",
      bookingNo: "BH1",
      paymentRef,
      holdMinutter: 20,
      nu: NU,
    });

  it("to samtidige køb kan ikke holde samme gavekort", async () => {
    await kort("A-1", 50000);
    const [r1, r2] = await Promise.all([
      hold("P1", [{ code: "A-1", ore: 10000 }]),
      hold("P2", [{ code: "A-1", ore: 10000 }]),
    ]);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
  });

  it("fejler det andet kort, frigives det første igen", async () => {
    await kort("A-1", 50000);
    await kort("B-1", 50000);
    await hold("P0", [{ code: "B-1", ore: 100 }]);
    const r = await hold("P1", [
      { code: "A-1", ore: 10000 },
      { code: "B-1", ore: 10000 },
    ]);
    expect(r).toEqual({ ok: false, kode: "B-1" });
    const a = await vurderGavekortListe(db, ["A-1"], NU);
    expect(a.ok).toBe(true);
  });

  it("betalt: fradraget bliver endeligt, og et brugt-op kort markeres brugt", async () => {
    await kort("A-1", 30000);
    await kort("B-1", 50000);
    await hold("P1", [
      { code: "A-1", ore: 30000 },
      { code: "B-1", ore: 20000 },
    ]);
    expect(await brugGavekortForBetaling(db, "P1", NU)).toBe(2);
    expect((await getGiftCardByCode(db, "A-1"))?.status).toBe("used");
    const b = await getGiftCardByCode(db, "B-1");
    expect(b?.status).toBe("paid");
    expect(await restbeloebOre(db, "B-1")).toBe(30000);
    expect(await restbeloebOre(db, "A-1")).toBe(0);
    // Idempotent: et genforsøg fra Viva ændrer intet.
    expect(await brugGavekortForBetaling(db, "P1", NU)).toBe(0);
    expect(await restbeloebOre(db, "B-1")).toBe(30000);
  });

  it("betaling efter udløbet hold gør stadig fradraget endeligt", async () => {
    await kort("A-1", 50000);
    await hold("P1", [{ code: "A-1", ore: 10000 }]);
    await frigivUdloebneGavekort(db, new Date(NU.getTime() + 60 * 60_000));
    expect(await brugGavekortForBetaling(db, "P1", NU)).toBe(1);
    expect(await restbeloebOre(db, "A-1")).toBe(40000);
  });

  it("fejlet betaling frigiver kortene", async () => {
    await kort("A-1", 50000);
    await hold("P1", [{ code: "A-1", ore: 10000 }]);
    expect(await frigivGavekortForBetaling(db, "P1")).toBe(1);
    expect(await restbeloebOre(db, "A-1")).toBe(50000);
    expect((await vurderGavekortListe(db, ["A-1"], NU)).ok).toBe(true);
  });

  it("brug pr. kort til admin viser booking og beløb", async () => {
    await kort("A-1", 50000);
    await hold("P1", [{ code: "A-1", ore: 10000 }]);
    await brugGavekortForBetaling(db, "P1", NU);
    const brug = await gavekortBrug(db, ["A-1"]);
    expect(brug.get("A-1")).toEqual([
      expect.objectContaining({ bookingNo: "BH1", amountOre: 10000, status: "used" }),
    ]);
  });
});

describe("forkerte forsøg", () => {
  it("hasher adressen og spærrer efter for mange forkerte forsøg inden for en time", async () => {
    const ip = hashIp("192.0.2.1");
    expect(ip).not.toContain("192");
    for (let i = 0; i < MAKS_FORKERTE_FORSOEG - 1; i++) await registrerForkertForsoeg(db, ip);
    expect(await erSpaerret(db, ip, new Date())).toBe(false);
    await registrerForkertForsoeg(db, ip);
    expect(await erSpaerret(db, ip, new Date())).toBe(true);
    expect(await erSpaerret(db, hashIp("192.0.2.2"), new Date())).toBe(false);
    expect(await erSpaerret(db, ip, new Date(Date.now() + 61 * 60_000))).toBe(false);
  });
});
