import { cookieVaerdi, laesValg } from "./samtykke";

/**
 * Det, der gemmes på bookingen (Airtable-feltet Meta-sporing), når gæsten har sagt ja til cookies. Bruges, når Viva
 * har bekræftet betalingen, til at melde købet til Meta fra serveren. Uden samtykke gemmes intet.
 */
export interface MetaSporing {
  v: 1;
  /** Metas egne cookies (_fbp og _fbc), hvis de findes. */
  fbp?: string;
  fbc?: string;
  /** Browserens user-agent. Meta kræver den for hændelser fra en hjemmeside. */
  ua?: string;
  /** Siden, købet blev startet fra. */
  url?: string;
  /** Tidspunktet for samtykket ved købet. */
  tid: string;
}

const kort = (v: string | null | undefined, max: number) => (v ? v.slice(0, max) : undefined);

export function sporingFraRequest(headers: Headers, nu: Date = new Date()): MetaSporing | null {
  const cookie = headers.get("cookie");
  if (laesValg(cookie) !== "ja") return null;
  const s: MetaSporing = { v: 1, tid: nu.toISOString() };
  const fbp = kort(cookieVaerdi(cookie, "_fbp"), 200);
  const fbc = kort(cookieVaerdi(cookie, "_fbc"), 500);
  const ua = kort(headers.get("user-agent"), 500);
  const url = kort(headers.get("referer"), 500);
  if (fbp) s.fbp = fbp;
  if (fbc) s.fbc = fbc;
  if (ua) s.ua = ua;
  if (url) s.url = url;
  return s;
}

export function sporingTilFelt(s: MetaSporing): string {
  return JSON.stringify(s);
}

export function sporingFraFelt(v: unknown): MetaSporing | null {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const s = JSON.parse(v) as MetaSporing;
    return s && s.v === 1 && typeof s.tid === "string" ? s : null;
  } catch {
    return null;
  }
}
