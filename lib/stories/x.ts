// Morgenens story som almindeligt opslag på X (@BakkensHvile).
//
// Adgang: OAuth 2.0 med PKCE (X har lukket OAuth 1.0a for nye apps).
// Kontoens ejer forbinder én gang via /admin/stories ("Forbind X-kontoen").
// Adgangsnøglen holder kun kort tid og fornyes automatisk med fornyelses-
// nøglen, som X udskifter ved hver fornyelse. Begge gemmes i x_forbindelse.
// Appens egne nøgler (X_CLIENT_ID, X_CLIENT_SECRET) ligger i Vercel.
//
// Nøgler logges aldrig og kommer aldrig med i fejlbeskeder.

import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "@/lib/db";
import type { StoryIndhold } from "./plan";

export const X_API = "https://api.x.com/2";
export const X_AUTHORIZE = "https://x.com/i/oauth2/authorize";
export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"];
/** Kontoen, der må forbindes. Andre konti afvises. */
export const X_STANDARD_KONTO = "BakkensHvile";
const FRIST = 15_000; // hele X-delen, så kørslen holder sig under 60 sekunder
const MAKS_TEGN = 280;

export type XTilstand = "fra" | "kladde" | "live";

export interface XIndstillinger {
  tilstand: XTilstand;
  clientId: string;
  clientSecret: string;
  konto: string;
}

/** fra er standard. Alt andet end "live" og "kladde" betyder fra. */
export function laesXIndstillinger(env: Record<string, string | undefined>): XIndstillinger {
  const t = String(env.X_TILSTAND ?? "").trim().toLowerCase();
  return {
    tilstand: t === "live" ? "live" : t === "kladde" ? "kladde" : "fra",
    clientId: String(env.X_CLIENT_ID ?? "").trim(),
    clientSecret: String(env.X_CLIENT_SECRET ?? "").trim(),
    konto: String(env.X_KONTO ?? "").trim().replace(/^@/, "") || X_STANDARD_KONTO,
  };
}

export class XFejl extends Error {
  constructor(
    message: string,
    public art: "ikke_opsat" | "ikke_forbundet" | "rettighed" | "kredit" | "graense" | "netvaerk" | "billede" | "x_fejl"
  ) {
    super(message);
  }
}

function artFraStatus(status: number): XFejl["art"] {
  if (status === 401 || status === 403) return "rettighed";
  if (status === 402) return "kredit";
  if (status === 429) return "graense";
  return "x_fejl";
}

/**
 * Teksten til X ud fra dagens morgenstory. Kun nedtælling og "i aften" har en
 * tekst; andre typer lægges ikke på X (null). Intet link: det står i profilen.
 */
export function xTekst(s: StoryIndhold): string | null {
  const hoved = s.hoved.join(" ").replace(/\s+/g, " ").trim();
  let tekst: string;
  if (s.type === "nedtaelling") {
    const jubilaeum = s.overlinje.includes("150");
    tekst = jubilaeum
      ? `${hoved} begynder jubilæumssæsonen i Bakkens Hvile. 150 år med bakkesangerinderne, 1877–2027.`
      : `${hoved} åbner Bakkens Hvile igen.`;
  } else if (s.type === "i-aften") {
    tekst = `${hoved} i Bakkens Hvile. Velkommen.`;
  } else {
    return null;
  }
  tekst = tekst.replace(/—/g, "–");
  return tekst.length > MAKS_TEGN ? tekst.slice(0, MAKS_TEGN - 1).trimEnd() + "…" : tekst;
}

// ---------- PKCE ----------

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function nyPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge, state: b64url(randomBytes(24)) };
}

export function godkendelsesUrl(i: XIndstillinger, redirectUri: string, challenge: string, state: string): string {
  const p = new URLSearchParams({
    response_type: "code",
    client_id: i.clientId,
    redirect_uri: redirectUri,
    scope: X_SCOPES.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${X_AUTHORIZE}?${p.toString()}`;
}

// ---------- Forbindelsen i databasen ----------

export interface XForbindelse {
  konto: string;
  adgang: string;
  adgangUdloeber: Date;
  fornyelse: string;
}

export async function hentForbindelse(db: Queryable): Promise<XForbindelse | null> {
  const r = await db.query<{ konto: string; adgang: string; adgang_udloeber: string | Date; fornyelse: string }>(
    "SELECT konto, adgang, adgang_udloeber, fornyelse FROM x_forbindelse WHERE id = 1"
  );
  const x = r.rows[0];
  return x ? { konto: x.konto, adgang: x.adgang, adgangUdloeber: new Date(x.adgang_udloeber), fornyelse: x.fornyelse } : null;
}

export async function gemForbindelse(db: Queryable, f: XForbindelse): Promise<void> {
  await db.query(
    `INSERT INTO x_forbindelse (id, konto, adgang, adgang_udloeber, fornyelse, opdateret)
     VALUES (1, $1, $2, $3, $4, now())
     ON CONFLICT (id) DO UPDATE SET konto = $1, adgang = $2, adgang_udloeber = $3, fornyelse = $4, opdateret = now()`,
    [f.konto, f.adgang, f.adgangUdloeber.toISOString(), f.fornyelse]
  );
}

// ---------- Kald til X ----------

type Hent = typeof fetch;

async function kaldJson(hent: Hent, url: string, opt: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await hent(url, opt);
  } catch {
    throw new XFejl(opt.signal?.aborted ? "X svarede ikke inden for fristen" : "Kunne ikke nå X", "netvaerk");
  }
  if (!res.ok) {
    let detalje = "";
    try {
      const j = (await res.json()) as Record<string, unknown>;
      detalje = [j.title, j.detail, j.error_description, j.error].filter((v) => typeof v === "string").join(": ");
    } catch {
      /* tomt svar */
    }
    throw new XFejl(`X svarede ${res.status}${detalje ? ` (${detalje})` : ""}`.slice(0, 300), artFraStatus(res.status));
  }
  return (await res.json()) as Record<string, unknown>;
}

function basicAuth(i: XIndstillinger): string {
  return "Basic " + Buffer.from(`${i.clientId}:${i.clientSecret}`).toString("base64");
}

function tilForbindelse(konto: string, j: Record<string, unknown>, nu: Date): XForbindelse {
  const adgang = typeof j.access_token === "string" ? j.access_token : "";
  const fornyelse = typeof j.refresh_token === "string" ? j.refresh_token : "";
  if (!adgang || !fornyelse) throw new XFejl("X gav ikke de forventede nøgler", "x_fejl");
  const sek = typeof j.expires_in === "number" ? j.expires_in : 7200;
  return { konto, adgang, fornyelse, adgangUdloeber: new Date(nu.getTime() + sek * 1000) };
}

/** Bytter koden fra X til nøgler og finder kontonavnet. */
export async function bytKode(
  i: XIndstillinger,
  kode: string,
  verifier: string,
  redirectUri: string,
  { hent = fetch, nu = new Date() }: { hent?: Hent; nu?: Date } = {}
): Promise<XForbindelse> {
  if (!i.clientId || !i.clientSecret) throw new XFejl("X_CLIENT_ID og X_CLIENT_SECRET mangler i Vercel", "ikke_opsat");
  const j = await kaldJson(hent, `${X_API}/oauth2/token`, {
    method: "POST",
    headers: { Authorization: basicAuth(i), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: kode, redirect_uri: redirectUri, code_verifier: verifier }).toString(),
  });
  const f = tilForbindelse("", j, nu);
  const mig = await kaldJson(hent, `${X_API}/users/me`, { headers: { Authorization: `Bearer ${f.adgang}` } });
  const data = mig.data as { username?: unknown } | undefined;
  const konto = data && typeof data.username === "string" ? data.username : "";
  if (!konto) throw new XFejl("X oplyste ikke kontonavnet", "x_fejl");
  return { ...f, konto };
}

/** En gyldig adgangsnøgle. Fornyer og gemmer, hvis den udløber inden for 2 minutter. */
export async function gyldigAdgang(
  db: Queryable,
  i: XIndstillinger,
  { hent = fetch, nu = new Date(), signal }: { hent?: Hent; nu?: Date; signal?: AbortSignal } = {}
): Promise<string> {
  if (!i.clientId || !i.clientSecret) throw new XFejl("X_CLIENT_ID og X_CLIENT_SECRET mangler i Vercel", "ikke_opsat");
  const f = await hentForbindelse(db);
  if (!f) throw new XFejl("X-kontoen er ikke forbundet. Tryk 'Forbind X-kontoen' på /admin/stories", "ikke_forbundet");
  if (f.konto.toLowerCase() !== i.konto.toLowerCase()) {
    throw new XFejl(`Den forbundne konto (@${f.konto}) er ikke @${i.konto}`, "ikke_forbundet");
  }
  if (f.adgangUdloeber.getTime() - nu.getTime() > 120_000) return f.adgang;
  const j = await kaldJson(hent, `${X_API}/oauth2/token`, {
    method: "POST",
    headers: { Authorization: basicAuth(i), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: f.fornyelse }).toString(),
    signal,
  });
  const ny = tilForbindelse(f.konto, { refresh_token: f.fornyelse, ...j }, nu);
  await gemForbindelse(db, ny);
  return ny.adgang;
}

export interface XKlient {
  opslag(a: { billedUrl: string; tekst: string }): Promise<{ id: string }>;
}

/** Henter billedet, lægger det op hos X og laver opslaget. */
export function opretX(
  db: Queryable,
  i: XIndstillinger,
  { hent = fetch, frist = FRIST, nu = () => new Date() }: { hent?: Hent; frist?: number; nu?: () => Date } = {}
): XKlient {
  return {
    async opslag({ billedUrl, tekst }) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), frist);
      try {
        const adgang = await gyldigAdgang(db, i, { hent, nu: nu(), signal: ctrl.signal });
        let billede: string;
        try {
          const r = await hent(billedUrl, { signal: ctrl.signal, cache: "no-store" });
          if (!r.ok) throw new Error(String(r.status));
          billede = Buffer.from(await r.arrayBuffer()).toString("base64");
        } catch {
          throw new XFejl("Kunne ikke hente billedet til X", "billede");
        }
        const auth = { Authorization: `Bearer ${adgang}`, "Content-Type": "application/json" };
        const up = await kaldJson(hent, `${X_API}/media/upload`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ media: billede, media_category: "tweet_image" }),
          signal: ctrl.signal,
        });
        const mediaId = (up.data as { id?: unknown } | undefined)?.id;
        if (!mediaId) throw new XFejl("X gav intet id for billedet", "x_fejl");
        const p = await kaldJson(hent, `${X_API}/tweets`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ text: tekst, media: { media_ids: [String(mediaId)] } }),
          signal: ctrl.signal,
        });
        const id = (p.data as { id?: unknown } | undefined)?.id;
        if (!id) throw new XFejl("X gav intet id for opslaget", "x_fejl");
        return { id: String(id) };
      } finally {
        clearTimeout(t);
      }
    },
  };
}
