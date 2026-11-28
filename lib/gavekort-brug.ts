// Gavekort i billetkøbet (plan/SPEC.md, godkendt af ejeren 28-11-2026).
//
// Regler:
//  - Både nye koder (BH-XXXX-XXXX) og de gamle, overførte koder virker.
//  - Flere gavekort kan kombineres i ét køb (højst MAKS_GAVEKORT_PR_KOEB).
//  - Et gavekort kan kun bruges ÉN gang på hjemmesiden. Et restbeløb kan
//    derefter kun bruges i baren under forestillingen. Det håndhæves af et
//    unikt indeks i databasen (migration 011), så to samtidige køb aldrig kan
//    bruge samme kort.
//  - Beløbet holdes, mens kunden betaler hos Viva. Lykkes betalingen, bliver
//    fradraget endeligt. Fejler den, frigives det.
//
// Alle beløb er i HELE ØRE. Funktionerne tager en Queryable, så de kan testes
// mod pglite.

import { createHash } from "crypto";
import type { Queryable } from "@/lib/db";
import { getGiftCardByCode } from "@/lib/gift-cards";
import type { BrugbartKort } from "@/lib/gavekort-fordeling";

export {
  fordelFradrag,
  restTekst,
  type BrugbartKort,
  type Fordeling,
} from "@/lib/gavekort-fordeling";

export const MAKS_GAVEKORT_PR_KOEB = 5;
export const MAKS_FORKERTE_FORSOEG = 10;
const SPAERRETID_MS = 60 * 60_000;

export type Vurdering =
  | { ok: true; kort: BrugbartKort[] }
  | { ok: false; kode: string; besked: string; ukendt?: boolean };

export function normaliserKode(kode: string): string {
  return String(kode ?? "").trim().toUpperCase();
}

/** Sætter holdte beløb, hvis tid er udløbet, tilbage. Returnerer antal. */
export async function frigivUdloebneGavekort(db: Queryable, nu = new Date()): Promise<number> {
  const res = await db.query(
    `UPDATE gift_card_redemptions
        SET status = 'released', settled_at = $1
      WHERE status = 'held' AND held_until < $1
      RETURNING id`,
    [nu.toISOString()]
  );
  return res.rows.length;
}

async function erBrugtOnline(db: Queryable, code: string, nu: Date): Promise<boolean> {
  const { rows } = await db.query<{ n: string | number }>(
    `SELECT count(*) AS n FROM gift_card_redemptions
      WHERE code = $1
        AND (status = 'used' OR (status = 'held' AND held_until >= $2))`,
    [code, nu.toISOString()]
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/**
 * Tjekker en liste af koder. Svarer med saldoen på hvert kort i den
 * rækkefølge, kunden skrev dem, eller med en besked om det første kort, der
 * ikke kan bruges.
 */
export async function vurderGavekortListe(
  db: Queryable,
  koder: string[],
  nu = new Date()
): Promise<Vurdering> {
  const normaliserede = koder.map(normaliserKode).filter(Boolean);
  if (normaliserede.length > MAKS_GAVEKORT_PR_KOEB) {
    return {
      ok: false,
      kode: normaliserede[MAKS_GAVEKORT_PR_KOEB],
      besked: `Du kan højst bruge ${MAKS_GAVEKORT_PR_KOEB} gavekort i ét køb.`,
    };
  }
  const set = new Set<string>();
  const kort: BrugbartKort[] = [];
  for (const kode of normaliserede) {
    if (set.has(kode)) {
      return { ok: false, kode, besked: `Gavekortet ${kode} er skrevet ind to gange.` };
    }
    set.add(kode);
    const card = await getGiftCardByCode(db, kode);
    if (!card) {
      return {
        ok: false,
        kode,
        ukendt: true,
        besked: `Gavekortet ${kode} findes ikke. Tjek, at koden er skrevet rigtigt.`,
      };
    }
    if (card.status === "used") {
      return { ok: false, kode, besked: `Gavekortet ${kode} er allerede brugt.` };
    }
    if (card.status === "pending") {
      return { ok: false, kode, besked: `Gavekortet ${kode} er ikke betalt endnu.` };
    }
    if (card.status !== "paid") {
      return {
        ok: false,
        kode,
        besked: `Gavekortet ${kode} kan ikke bruges. Skriv til kontor@bakkenshvile.dk.`,
      };
    }
    if (card.expiresAt && new Date(card.expiresAt).getTime() < nu.getTime()) {
      return { ok: false, kode, besked: `Gavekortet ${kode} er udløbet.` };
    }
    if (await erBrugtOnline(db, kode, nu)) {
      return {
        ok: false,
        kode,
        besked: `Gavekortet ${kode} er allerede brugt på hjemmesiden. Et eventuelt restbeløb kan bruges i baren under forestillingen.`,
      };
    }
    kort.push({ code: kode, saldoOre: card.amountOre });
  }
  return { ok: true, kort };
}

/**
 * Holder beløbene på kortene til et køb. Lykkes det ikke for ét kort (fordi
 * det netop er brugt af et andet køb), frigives de andre igen.
 */
export async function holdGavekort(
  db: Queryable,
  input: {
    fradrag: { code: string; ore: number }[];
    bookingId: string;
    bookingNo: string;
    paymentRef: string;
    holdMinutter: number;
    nu?: Date;
  }
): Promise<{ ok: true } | { ok: false; kode: string }> {
  const nu = input.nu ?? new Date();
  const til = new Date(nu.getTime() + input.holdMinutter * 60_000).toISOString();
  await frigivUdloebneGavekort(db, nu);
  for (const f of input.fradrag) {
    try {
      await db.query(
        `INSERT INTO gift_card_redemptions
           (code, booking_id, booking_no, payment_ref, amount_ore, status, held_until, created_at)
         VALUES ($1, $2, $3, $4, $5, 'held', $6, $7)`,
        [f.code, input.bookingId, input.bookingNo, input.paymentRef, f.ore, til, nu.toISOString()]
      );
    } catch (err) {
      await frigivGavekortForBetaling(db, input.paymentRef);
      if ((err as { code?: string }).code === "23505") return { ok: false, kode: f.code };
      throw err;
    }
  }
  return { ok: true };
}

/**
 * Gør fradragene endelige, når betalingen er gennemført. Også hvis holdet er
 * nået at udløbe: kunden har betalt. Et kort uden restbeløb markeres brugt.
 * Idempotent. Returnerer antal kort, der blev gjort endelige.
 */
export async function brugGavekortForBetaling(
  db: Queryable,
  paymentRef: string,
  nu = new Date()
): Promise<number> {
  const { rows } = await db.query<{ code: string; booking_no: string }>(
    `SELECT code, booking_no FROM gift_card_redemptions
      WHERE payment_ref = $1 AND status IN ('held','released')`,
    [paymentRef]
  );
  let brugt = 0;
  for (const r of rows) {
    try {
      const res = await db.query(
        `UPDATE gift_card_redemptions
            SET status = 'used', settled_at = $3
          WHERE payment_ref = $1 AND code = $2 AND status IN ('held','released')
          RETURNING id`,
        [paymentRef, r.code, nu.toISOString()]
      );
      brugt += res.rows.length;
    } catch (err) {
      // Er kortet i mellemtiden brugt af et andet køb (kun muligt, hvis
      // holdet var udløbet), logges det. Kunden har betalt og skal have sin
      // billet; kontoret ser det på /admin/gavekort.
      console.error("Gavekort brugt af to køb", { bookingNo: r.booking_no });
      continue;
    }
    if ((await restbeloebOre(db, r.code)) <= 0) {
      await db.query(
        `UPDATE gift_cards SET status = 'used', used_at = $2, used_by = $3
          WHERE code = $1 AND status = 'paid'`,
        [r.code, nu.toISOString(), `Billetkøb ${r.booking_no}`]
      );
    }
  }
  return brugt;
}

/** Frigiver holdte beløb, når betalingen fejler. Returnerer antal. */
export async function frigivGavekortForBetaling(db: Queryable, paymentRef: string): Promise<number> {
  const res = await db.query(
    `UPDATE gift_card_redemptions
        SET status = 'released', settled_at = now()
      WHERE payment_ref = $1 AND status = 'held'
      RETURNING id`,
    [paymentRef]
  );
  return res.rows.length;
}

/** Det, der er tilbage på kortet efter brug på hjemmesiden. */
export async function restbeloebOre(db: Queryable, code: string): Promise<number> {
  const { rows } = await db.query<{ amount_ore: string | number; brugt: string | number }>(
    `SELECT g.amount_ore,
            COALESCE((SELECT sum(r.amount_ore) FROM gift_card_redemptions r
                       WHERE r.code = g.code AND r.status = 'used'), 0) AS brugt
       FROM gift_cards g WHERE g.code = $1`,
    [normaliserKode(code)]
  );
  if (!rows[0]) return 0;
  return Math.max(0, Number(rows[0].amount_ore) - Number(rows[0].brugt));
}

export interface GavekortBrug {
  bookingNo: string;
  amountOre: number;
  status: "held" | "used" | "released";
  createdAt: string;
}

/** Brug pr. kort til /admin/gavekort. */
export async function gavekortBrug(
  db: Queryable,
  koder: string[]
): Promise<Map<string, GavekortBrug[]>> {
  const ud = new Map<string, GavekortBrug[]>();
  if (koder.length === 0) return ud;
  const { rows } = await db.query<{
    code: string;
    booking_no: string;
    amount_ore: string | number;
    status: GavekortBrug["status"];
    created_at: string;
  }>(
    `SELECT code, booking_no, amount_ore, status, created_at
       FROM gift_card_redemptions
      WHERE code = ANY($1) AND status <> 'released'
      ORDER BY created_at`,
    [koder]
  );
  for (const r of rows) {
    const liste = ud.get(r.code) ?? [];
    liste.push({
      bookingNo: r.booking_no,
      amountOre: Number(r.amount_ore),
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
    });
    ud.set(r.code, liste);
  }
  return ud;
}

/** Envejs-hash af netforbindelsens adresse. Selve adressen gemmes aldrig. */
export function hashIp(ip: string): string {
  return createHash("sha256").update(`gavekort:${ip}`).digest("hex");
}

export async function erSpaerret(db: Queryable, ipHash: string, nu = new Date()): Promise<boolean> {
  const fra = new Date(nu.getTime() - SPAERRETID_MS).toISOString();
  const { rows } = await db.query<{ n: string | number }>(
    `SELECT count(*) AS n FROM gift_card_lookup_failures
      WHERE ip_hash = $1 AND created_at >= $2 AND created_at <= $3`,
    [ipHash, fra, nu.toISOString()]
  );
  return Number(rows[0]?.n ?? 0) >= MAKS_FORKERTE_FORSOEG;
}

export async function registrerForkertForsoeg(db: Queryable, ipHash: string): Promise<void> {
  await db.query(`INSERT INTO gift_card_lookup_failures (ip_hash) VALUES ($1)`, [ipHash]);
  // Gamle forsøg ryddes løbende, så tabellen ikke vokser.
  await db.query(
    `DELETE FROM gift_card_lookup_failures WHERE created_at < now() - interval '1 day'`
  );
}

export const SPAERRET_BESKED =
  "For mange forkerte forsøg. Prøv igen om en time, eller skriv til kontor@bakkenshvile.dk.";
