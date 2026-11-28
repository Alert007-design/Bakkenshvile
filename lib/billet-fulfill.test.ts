// Fuldførelsen af et betalt billetkøb med gavekort (lib/billet-fulfill.ts).

import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";

const db = new PGlite() as unknown as Queryable;
const updateRecord = vi.fn();
const sendMail = vi.fn();

vi.mock("@/lib/db", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return { ...faktisk, getDb: () => db };
});
vi.mock("@/lib/airtable", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/airtable")>("@/lib/airtable");
  return {
    ...faktisk,
    updateRecord: (...a: unknown[]) => updateRecord(...a),
    getRecord: vi.fn(async () => ({ id: "rec1", fields: {} })),
  };
});
vi.mock("@/lib/genbestil", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/genbestil")>("@/lib/genbestil");
  return {
    ...faktisk,
    buildBookingView: vi.fn(async () => ({
      showTitle: "Show",
      showDate: "2027-06-04",
      showTime: "20:00",
      ticketBreakdown: "A+ x4",
      address: "",
      zip: "",
      city: "",
    })),
  };
});
vi.mock("@/lib/resend", () => ({
  sendMail: (...a: unknown[]) => sendMail(...a),
  EMAIL_REPLY_TO: "kontor@eksempel.dk",
}));
vi.mock("@/lib/seat-holds", () => ({
  hentTagne: vi.fn(),
  markerSolgt: vi.fn(async () => ({ linjer: 1, udloebet: false, showId: "recShow" })),
  markerSolgtForBooking: vi.fn(),
}));
vi.mock("@/lib/selskab", () => ({
  hentSelskab: vi.fn(async () => null),
  markerSelskabBetalt: vi.fn(),
  tilvalgstekst: vi.fn(() => ""),
}));

import { fulfillTicketPayment } from "@/lib/billet-fulfill";
import { holdGavekort } from "@/lib/gavekort-brug";
import { getGiftCardByCode } from "@/lib/gift-cards";
import { FIELDS } from "@/lib/airtable";
import type { TicketPaymentRow } from "@/lib/ticket-payments";

function betaling(over: Partial<TicketPaymentRow> = {}): TicketPaymentRow {
  return {
    paymentRef: "7000000000000001",
    flow: "billet",
    bookingId: "rec1",
    bookingNo: "BH-1",
    customerEmail: "gaest@eksempel.dk",
    customerName: "Heidi",
    currency: "dkk",
    expectedTotalOre: 143600,
    discountOre: 0,
    lineItems: [{ description: "Billet", quantity: 4, amountSubtotalOre: 183600, kind: "ticket" }],
    status: "paid",
    giftCardOre: 40000,
    ...over,
  };
}

beforeAll(async () => {
  await applyMigrations(db);
});

beforeEach(async () => {
  vi.clearAllMocks();
  await db.query("TRUNCATE gift_cards");
  await db.query("TRUNCATE gift_card_redemptions");
  await db.query(
    `INSERT INTO gift_cards
       (payment_ref, gift_card_no, code, amount_ore, purchaser_name, purchaser_email,
        recipient_email, status, paid_at, expires_at)
     VALUES ('R1', 'GK-1', '8376-C525', 40000, 'Køber', 'k@eksempel.dk', 'm@eksempel.dk',
             'paid', now(), '2099-01-01')`
  );
  await holdGavekort(db, {
    fradrag: [{ code: "8376-C525", ore: 40000 }],
    bookingId: "rec1",
    bookingNo: "BH-1",
    paymentRef: "7000000000000001",
    holdMinutter: 20,
  });
});

describe("fulfillTicketPayment med gavekort", () => {
  it("gør fradraget endeligt, markerer et brugt-op kort og gemmer hele købets værdi", async () => {
    await fulfillTicketPayment(betaling());
    const { rows } = await db.query<{ status: string }>("SELECT status FROM gift_card_redemptions");
    expect(rows[0].status).toBe("used");
    expect((await getGiftCardByCode(db, "8376-C525"))?.status).toBe("used");
    expect(updateRecord.mock.calls[0][2][FIELDS.booking.totalPaid]).toBe(1836);
    const html = sendMail.mock.calls[0][0].html as string;
    expect(html).toContain("Betalt med gavekort");
    expect(html).toContain("1836 kr.");
  });

  it("uden gavekort røres gavekortene ikke", async () => {
    await fulfillTicketPayment(betaling({ paymentRef: "ANDEN", giftCardOre: 0, expectedTotalOre: 183600 }));
    const { rows } = await db.query<{ status: string }>("SELECT status FROM gift_card_redemptions");
    expect(rows[0].status).toBe("held");
    expect(updateRecord.mock.calls[0][2][FIELDS.booking.totalPaid]).toBe(1836);
  });
});
