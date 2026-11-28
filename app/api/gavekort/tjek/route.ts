// Slår en gavekortkode op til feltet "Gavekort" på /book.
//
// Svarer kun med koden og saldoen — aldrig køber, modtager eller andet om
// kortet. Forkerte koder tæller som forsøg pr. netforbindelse, så koder ikke
// kan gættes (lib/gavekort-brug.ts). Selve fradraget sker først i
// /api/checkout, som altid tjekker koderne igen.

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  erSpaerret,
  hashIp,
  registrerForkertForsoeg,
  SPAERRET_BESKED,
  vurderGavekortListe,
} from "@/lib/gavekort-brug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const kode = typeof body?.kode === "string" ? body.kode.trim() : "";
    if (!kode || kode.length > 40) {
      return NextResponse.json({ error: "Skriv gavekortets kode." }, { status: 400 });
    }
    const db = getDb();
    const ipHash = hashIp(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "ukendt");
    if (await erSpaerret(db, ipHash)) {
      return NextResponse.json({ error: SPAERRET_BESKED }, { status: 429 });
    }
    const vurdering = await vurderGavekortListe(db, [kode]);
    if (!vurdering.ok) {
      if (vurdering.ukendt) await registrerForkertForsoeg(db, ipHash);
      return NextResponse.json({ error: vurdering.besked }, { status: 400 });
    }
    const kort = vurdering.kort[0];
    return NextResponse.json({
      ok: true,
      kode: kort.code,
      saldoKr: Math.round(kort.saldoOre / 100),
    });
  } catch (err) {
    console.error("Gavekort-opslag fejlede");
    return NextResponse.json(
      { error: "Gavekortet kunne ikke slås op lige nu. Prøv igen om lidt." },
      { status: 500 }
    );
  }
}
