import { createHash } from "crypto";
import type { MetaSporing } from "./sporing";
import { metaPixelId } from "./konfig";

/**
 * Melder et gennemført billetkøb til Meta via Conversions API (fra serveren), når Viva har bekræftet betalingen.
 *
 * Slået fra, medmindre META_PIXEL_ID og META_CAPI_TOKEN begge er sat. Sendes kun, hvis gæsten har sagt ja til
 * cookies (sporing gemt på bookingen). Browseren sender samme køb med samme event_id fra kvitteringssiden, så Meta
 * kun tæller det én gang. E-mailadressen sendes kun hashet (SHA-256). Token og e-mail logges aldrig. Kaster aldrig.
 */

const STANDARD_VERSION = "v27.0";
const TIMEOUT_MS = 8_000;

const env = (navn: string) => (process.env[navn] ?? "").trim();

export { metaPixelId };

/** Samme id i browseren (kvitteringssiden) og på serveren, så Meta kan fjerne dubletter. */
export function koebEventId(orderCode: string): string {
  return `billet-${orderCode}`;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export interface Koeb {
  /** Vivas ordrekode (betalingsreferencen). */
  orderCode: string;
  beloebKr: number;
  email: string | null;
  sporing: MetaSporing | null;
}

export function byggKoeb(k: Koeb & { sporing: MetaSporing; nu: Date }) {
  const user_data: Record<string, unknown> = {};
  const email = (k.email ?? "").trim().toLowerCase();
  if (email) user_data.em = [sha256(email)];
  if (k.sporing.fbp) user_data.fbp = k.sporing.fbp;
  if (k.sporing.fbc) user_data.fbc = k.sporing.fbc;
  if (k.sporing.ua) user_data.client_user_agent = k.sporing.ua;
  return {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(k.nu.getTime() / 1000),
        event_id: koebEventId(k.orderCode),
        action_source: "website",
        event_source_url: k.sporing.url ?? "https://bakkenshvile.dk/book",
        user_data,
        custom_data: { currency: "DKK", value: k.beloebKr, order_id: k.orderCode },
      },
    ],
  };
}

export type KoebUdfald = "sendt" | "slaaet_fra" | "intet_samtykke" | "fejlet";

export async function sendKoeb(k: Koeb, fetchFn: typeof fetch = fetch, nu: Date = new Date()): Promise<KoebUdfald> {
  const pixel = metaPixelId();
  const token = env("META_CAPI_TOKEN");
  if (!pixel || !token) return "slaaet_fra";
  if (!k.sporing) return "intet_samtykke";
  try {
    const body: Record<string, unknown> = byggKoeb({ ...k, sporing: k.sporing, nu });
    const testKode = env("META_TEST_EVENT_CODE");
    if (testKode) body.test_event_code = testKode;
    const version = env("META_API_VERSION") || STANDARD_VERSION;
    const svar = await fetchFn(
      `https://graph.facebook.com/${version}/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!svar.ok) {
      // Svaret tages ikke med: det kan gentage dele af det, vi sendte.
      console.error(`Meta: købet kunne ikke meldes (HTTP ${svar.status}), ordre ${k.orderCode}`);
      return "fejlet";
    }
    return "sendt";
  } catch (e) {
    console.error(`Meta: købet kunne ikke meldes (${e instanceof Error ? e.name : "fejl"}), ordre ${k.orderCode}`);
    return "fejlet";
  }
}
