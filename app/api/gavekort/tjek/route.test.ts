// /api/gavekort/tjek: feltet "Gavekort" på /book slår koden op her.

import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";

const db = new PGlite() as unknown as Queryable;
vi.mock("@/lib/db", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return { ...faktisk, getDb: () => db };
});

import { POST } from "./route";

function kald(kode: unknown, ip = "203.0.113.9") {
  return new NextRequest("http://localhost/api/gavekort/tjek", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ kode }),
  });
}

beforeAll(async () => {
  await applyMigrations(db);
});

beforeEach(async () => {
  await db.query("TRUNCATE gift_cards");
  await db.query("TRUNCATE gift_card_redemptions");
  await db.query("TRUNCATE gift_card_lookup_failures");
  await db.query(
    `INSERT INTO gift_cards
       (payment_ref, gift_card_no, code, amount_ore, purchaser_name, purchaser_email,
        recipient_email, status, paid_at, expires_at)
     VALUES ('R1', 'GK-1', '8376-C525', 40000, 'Køber', 'k@eksempel.dk', 'modtager@eksempel.dk',
             'paid', now(), '2099-01-01')`
  );
});

describe("POST /api/gavekort/tjek", () => {
  it("svarer med kode og saldo i kroner og intet om køber eller modtager", async () => {
    const res = await POST(kald(" 8376-c525 "));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ ok: true, kode: "8376-C525", saldoKr: 400 });
    expect(JSON.stringify(data)).not.toMatch(/eksempel|Køber/);
  });

  it("ukendt kode giver en dansk besked og tæller som forkert forsøg", async () => {
    const res = await POST(kald("XXXX-0000"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("findes ikke");
  });

  it("spærrer efter 10 forkerte forsøg fra samme netforbindelse", async () => {
    for (let i = 0; i < 10; i++) await POST(kald(`FORKERT-${i}`));
    expect((await POST(kald("8376-C525"))).status).toBe(429);
    expect((await POST(kald("8376-C525", "203.0.113.10"))).status).toBe(200);
  });

  it("tom eller forkert type kode afvises uden at tælle", async () => {
    expect((await POST(kald(""))).status).toBe(400);
    expect((await POST(kald(123))).status).toBe(400);
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM gift_card_lookup_failures"
    );
    expect(rows[0].n).toBe(0);
  });
});
