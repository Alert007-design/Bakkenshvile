// Gavekort i /api/checkout (plan/SPEC.md). Databasen er en rigtig, indlejret
// Postgres (pglite) med alle migrationer; Airtable, Viva og mails er mocket.

import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";

const pg = new PGlite();
const db = pg as unknown as Queryable;

const createRecord = vi.fn();
const createPayment = vi.fn();
const fulfillTicketPayment = vi.fn();
const meldSalg = vi.fn();
const frigivForBooking = vi.fn();

vi.mock("@/lib/db", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return { ...faktisk, getDb: () => db };
});
vi.mock("@/lib/dobbeltbooking", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/dobbeltbooking")>("@/lib/dobbeltbooking");
  return { ...faktisk, tjekDobbeltbooking: vi.fn(async () => false) };
});
vi.mock("@/lib/airtable", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/airtable")>("@/lib/airtable");
  return {
    ...faktisk,
    cachedListRecords: vi.fn(async () => []),
    createRecord: (...a: unknown[]) => createRecord(...a),
    getRecord: vi.fn(),
  };
});
vi.mock("@/lib/events", () => ({
  getShowDate: vi.fn(async () => ({
    id: "recShow0000000001",
    title: "Show",
    date: "2099-07-03",
    time: "20.00",
    soldOut: false,
    kapacitetsjustering: {},
  })),
}));
vi.mock("@/lib/ticket-checkout", () => ({
  validateTicketCheckout: vi.fn(() => ({
    ok: true,
    totals: { ticketCount: 2, discountKr: 0, totalOre: 100000, discountOre: 0 },
    pladsoensker: [],
    lines: [{ description: "Billet", quantity: 2, amountSubtotalOre: 100000, kind: "ticket" }],
    ticketBreakdown: "A x2",
    addonBreakdown: "",
  })),
}));
vi.mock("@/lib/seat-holds", () => ({
  frigivForBooking: (...a: unknown[]) => frigivForBooking(...a),
  frigivUdloebne: vi.fn(),
  hentTagne: vi.fn(async () => ({ aplusForrest: 0, aplusBagerst: 0, a: 0, b: 0 })),
  knytBetalingsreference: vi.fn(),
  reserverPladser: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/payments", () => ({
  getPaymentProvider: () => ({ createPayment: (...a: unknown[]) => createPayment(...a) }),
}));
vi.mock("@/lib/payments/viva-client", () => ({ vivaSourceCode: () => "1234" }));
vi.mock("@/lib/billet-fulfill", () => ({
  fulfillTicketPayment: (...a: unknown[]) => fulfillTicketPayment(...a),
}));
vi.mock("@/lib/salgsmail", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/salgsmail")>("@/lib/salgsmail");
  return { ...faktisk, meldSalg: (...a: unknown[]) => meldSalg(...a) };
});

import { POST } from "./route";

async function kort(code: string, amountOre: number) {
  await db.query(
    `INSERT INTO gift_cards
       (payment_ref, gift_card_no, code, amount_ore, purchaser_name, purchaser_email,
        recipient_email, status, paid_at, expires_at)
     VALUES ($1, $2, $3, $4, 'Køber', 'k@eksempel.dk', 'm@eksempel.dk', 'paid', now(), '2099-01-01')`,
    [`REF-${code}`, `GK-${code}`, code, amountOre]
  );
}

function kald(gavekort?: string[], ip = "198.51.100.7") {
  return new NextRequest("http://localhost/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({
      customer: { name: "Test Gæst", email: "gaest@eksempel.dk", address: "Vej 1", zip: "2800", city: "Lyngby" },
      showId: "recShow0000000001",
      tickets: [{ ticketTypeId: "recT1", quantity: 2 }],
      addons: [],
      acceptTerms: true,
      ...(gavekort ? { gavekort } : {}),
    }),
  });
}

beforeAll(async () => {
  await applyMigrations(db);
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  await db.query("TRUNCATE gift_cards");
  await db.query("TRUNCATE gift_card_redemptions");
  await db.query("TRUNCATE gift_card_lookup_failures");
  await db.query("TRUNCATE ticket_payments");
  let n = 0;
  createRecord.mockImplementation(async () => ({ id: `rec${String(++n).padStart(14, "0")}` }));
  createPayment.mockResolvedValue({ paymentRef: "7000000000000001", redirectUrl: "https://viva/betal" });
  fulfillTicketPayment.mockResolvedValue(null);
});

describe("POST /api/checkout med gavekort", () => {
  it("uden gavekort betales hele beløbet hos Viva som i dag", async () => {
    const res = await POST(kald());
    expect(res.status).toBe(200);
    expect(createPayment.mock.calls[0][0].totalOre).toBe(100000);
  });

  it("en ukendt kode afvises, før noget oprettes, og tæller som forkert forsøg", async () => {
    const res = await POST(kald(["FINDES-IKKE"]));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("findes ikke");
    expect(createRecord).not.toHaveBeenCalled();
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM gift_card_lookup_failures");
    expect(rows[0].n).toBe(1);
  });

  it("efter for mange forkerte forsøg afvises også en rigtig kode", async () => {
    await kort("A-1", 40000);
    for (let i = 0; i < 10; i++) await POST(kald(["FORKERT"]));
    const res = await POST(kald(["A-1"]));
    expect(res.status).toBe(429);
    expect(createRecord).not.toHaveBeenCalled();
  });

  it("delvis dækning: Viva får resten, og gavekortene holdes på betalingen", async () => {
    await kort("A-1", 40000);
    await kort("8376-C525", 30000);
    const res = await POST(kald(["a-1", "8376-c525"]));
    expect(res.status).toBe(200);
    expect(createPayment.mock.calls[0][0].totalOre).toBe(30000);
    const { rows: tp } = await db.query<{ expected_total_ore: string; gift_card_ore: string }>(
      "SELECT expected_total_ore, gift_card_ore FROM ticket_payments"
    );
    expect(Number(tp[0].expected_total_ore)).toBe(30000);
    expect(Number(tp[0].gift_card_ore)).toBe(70000);
    const { rows: red } = await db.query<{ code: string; payment_ref: string; status: string }>(
      "SELECT code, payment_ref, status FROM gift_card_redemptions ORDER BY code"
    );
    expect(red).toEqual([
      { code: "8376-C525", payment_ref: "7000000000000001", status: "held" },
      { code: "A-1", payment_ref: "7000000000000001", status: "held" },
    ]);
    expect(fulfillTicketPayment).not.toHaveBeenCalled();
  });

  it("fuld dækning: ingen Viva, billetten fuldføres med det samme og der sendes salgsmail", async () => {
    await kort("A-1", 150000);
    const res = await POST(kald(["A-1"]));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.betaltMedGavekort).toBe(true);
    expect(data.bookingNo).toBeTruthy();
    expect(data.restPaaKortKr).toBe(500);
    expect(createPayment).not.toHaveBeenCalled();
    expect(fulfillTicketPayment).toHaveBeenCalledTimes(1);
    expect(fulfillTicketPayment.mock.calls[0][0]).toMatchObject({
      expectedTotalOre: 0,
      giftCardOre: 100000,
      flow: "billet",
    });
    expect(meldSalg).toHaveBeenCalledTimes(1);
    const { rows } = await db.query<{ status: string }>("SELECT status FROM ticket_payments");
    expect(rows[0].status).toBe("paid");
  });

  it("fuld dækning, men fuldførelsen fejler: pladser og gavekort frigives", async () => {
    await kort("A-1", 150000);
    fulfillTicketPayment.mockRejectedValue(new Error("Airtable nede"));
    const res = await POST(kald(["A-1"]));
    expect(res.status).toBe(500);
    expect(frigivForBooking).toHaveBeenCalled();
    const { rows } = await db.query<{ status: string }>("SELECT status FROM gift_card_redemptions");
    expect(rows[0].status).toBe("released");
  });

  it("et gavekort, der ikke skal bruges, fordi købet allerede er dækket, afvises", async () => {
    await kort("A-1", 150000);
    await kort("B-1", 10000);
    const res = await POST(kald(["A-1", "B-1"]));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("B-1");
    expect(createRecord).not.toHaveBeenCalled();
  });

  it("et gavekort brugt online før afvises med henvisning til baren", async () => {
    await kort("A-1", 40000);
    await POST(kald(["A-1"]));
    const res = await POST(kald(["A-1"]));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("baren");
  });
});
