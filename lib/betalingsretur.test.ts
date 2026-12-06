import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";
import { createTicketPayment, markTicketPaidByRef } from "@/lib/ticket-payments";
import { findReturStatus, logRetur, type ReturDeps } from "@/lib/betalingsretur";
import type { VerifiedPayment } from "@/lib/payments/types";

let db: Queryable & { query: PGlite["query"] };
const REF = "1234567890123456";

beforeAll(async () => {
  db = new PGlite() as unknown as Queryable & { query: PGlite["query"] };
  await applyMigrations(db);
});

beforeEach(async () => {
  await db.query("TRUNCATE ticket_payments");
  await createTicketPayment(db, {
    paymentRef: REF,
    flow: "billet",
    bookingId: "recBooking1",
    bookingNo: "BH-12345678",
    customerEmail: "gaest@eksempel.dk",
    customerName: "Test Gæst",
    expectedTotalOre: 52500,
    lineItems: [{ description: "Billet", quantity: 2, amountSubtotalOre: 52500 }],
  });
});

function vivaSvar(over: Partial<VerifiedPayment> = {}): VerifiedPayment {
  return { paymentRef: REF, transactionId: "t1", amountOre: 52500, currency: "dkk", status: "paid", ...over };
}

function deps(over: Partial<ReturDeps> = {}): ReturDeps {
  return {
    db,
    verify: vi.fn(async () => null),
    vent: vi.fn(async () => {}),
    forsoeg: 2,
    pauseMs: 1,
    ...over,
  };
}

describe("findReturStatus", () => {
  it("viser betalt med bookingnummer, når Viva bekræfter transaktionen", async () => {
    const s = await findReturStatus(REF, "t1", deps({ verify: async () => vivaSvar() }));
    expect(s).toEqual({ state: "paid", bookingNo: "BH-12345678", isReorder: false });
  });

  it("viser betalt uden bookingnummer, når kun webhooken har registreret betalingen", async () => {
    await markTicketPaidByRef(db, { paymentRef: REF, amountOre: 52500, currency: "dkk" });
    const s = await findReturStatus(REF, "", deps());
    expect(s).toEqual({ state: "paid", bookingNo: null, isReorder: false });
  });

  it("viser betalt, selv om Viva-opslaget fejler, når betalingen er registreret", async () => {
    await markTicketPaidByRef(db, { paymentRef: REF, amountOre: 52500, currency: "dkk" });
    const s = await findReturStatus(REF, "t1", deps({ verify: async () => { throw new Error("netværk"); } }));
    expect(s.state).toBe("paid");
  });

  it("prøver igen og finder betalingen, når webhooken kommer lidt efter", async () => {
    let kald = 0;
    const vent = vi.fn(async () => {
      kald++;
      if (kald === 1) await markTicketPaidByRef(db, { paymentRef: REF, amountOre: 52500, currency: "dkk" });
    });
    const s = await findReturStatus(REF, "", deps({ vent }));
    expect(s.state).toBe("paid");
    expect(vent).toHaveBeenCalledTimes(1);
  });

  it("melder 'afventer' efter alle forsøg, når betalingen ikke er registreret", async () => {
    const d = deps();
    const s = await findReturStatus(REF, "t1", d);
    expect(s).toEqual({ state: "pending" });
    expect(d.vent).toHaveBeenCalledTimes(2);
  });

  it("godtager ikke et Viva-svar med forkert beløb", async () => {
    const s = await findReturStatus(REF, "t1", deps({ verify: async () => vivaSvar({ amountOre: 100 }) }));
    expect(s.state).toBe("pending");
  });

  it("godtager ikke et Viva-svar, der ikke er betalt", async () => {
    const s = await findReturStatus(REF, "t1", deps({ verify: async () => vivaSvar({ status: "pending" }) }));
    expect(s.state).toBe("pending");
  });

  it("melder 'ukendt' for en ordre, der ikke findes", async () => {
    const s = await findReturStatus("9999999999999999", "t1", deps());
    expect(s).toEqual({ state: "unknown" });
  });

  it("melder 'ukendt' uden opslag ved manglende eller ugyldig ordrekode", async () => {
    const d = deps();
    expect(await findReturStatus("", "", d)).toEqual({ state: "unknown" });
    expect(await findReturStatus("abc'; drop", "", d)).toEqual({ state: "unknown" });
    expect(d.verify).not.toHaveBeenCalled();
  });

  it("markerer genbestilling", async () => {
    await db.query("UPDATE ticket_payments SET flow = 'genbestil'");
    const s = await findReturStatus(REF, "t1", deps({ verify: async () => vivaSvar() }));
    expect(s).toEqual({ state: "paid", bookingNo: "BH-12345678", isReorder: true });
  });
});

describe("logRetur", () => {
  it("skriver én linje uden personoplysninger", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logRetur("afbrudt", REF, { state: "paid", bookingNo: null, isReorder: false });
    expect(spy).toHaveBeenCalledWith(`Betalingsretur afbrudt: ordre ${REF} → paid (fra egen liste)`);
    spy.mockRestore();
  });
});
