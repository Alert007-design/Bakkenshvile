// Bordplacering med højre og venstre side (bordplanen på /admin).
//
// Ren regnefil – ingen Airtable, ingen database.
//
// Regler (besluttet af ejeren 30-11-2026, ændret 20-12-2026):
//  - Hvert bord har en højre (H) og en venstre (V) side, set fra salen mod
//    scenen. Højst 4 ved et bord i alt, 5 hvis alle er fra samme selskab.
//  - Personalet må selv sætte flere ved et bord. Skærmen advarer, men nægter
//    ikke. Det automatiske forslag går aldrig over grænsen.
//  - "Sæt ekstra ved et bord" sætter én mere ved et bord med 4 og låser alle
//    ved bordet, så et nyt forslag ikke flytter dem.
//  - Placeringen gemmes i feltet "Bordnummer" på bookingen. En manuel
//    placering skrives med antal, fx "11:5, 12H:2". Forslagets placeringer
//    skrives som "21", "12V" eller, ved flere borde, "21(5)+22(4)". Kolon
//    før antallet viser, at placeringen er lavet i hånden, så forslaget
//    lader den være. Ældre forslag står uden antal ("21+22").

import { isValidTableNumber, row, position } from "@/lib/tables";
import { MAKS_PR_BORD, MAKS_SAMME_SELSKAB, selskabsNoegle } from "@/lib/bordforslag";

export type Side = "H" | "V";

export interface Del {
  bord: number;
  /** null = hele bordet. */
  side: Side | null;
  /** null = antallet er ikke skrevet. */
  antal: number | null;
}

export interface FastDel {
  bord: number;
  side: Side | null;
  antal: number;
}

export interface LaestPlacering {
  /** Sand, når alle dele har antal efter kolon: placeringen er lavet i hånden. */
  manuel: boolean;
  /** Sand, når teksten ikke kan læses som borde (fx "Ekstra bord 1"). */
  ulaeselig: boolean;
  dele: Del[];
  /** Teksten, som den står i feltet (uden mellemrum i enderne). */
  raa: string;
}

export const MAKS_TEKST = 200;

const DEL = /^(\d{1,3})\s*([hv])?\s*(?::\s*(\d{1,2})|\(\s*(\d{1,2})\s*\))?$/i;

export function laesPlacering(tekst: string | null | undefined): LaestPlacering {
  const raa = String(tekst ?? "").trim();
  if (!raa) return { manuel: false, ulaeselig: false, dele: [], raa };
  const dele: Del[] = [];
  let manuel = true;
  for (const stykke of raa.split(/[,+]/)) {
    const s = stykke.trim();
    if (!s) continue;
    const m = s.match(DEL);
    if (!m) return { manuel: false, ulaeselig: true, dele: [], raa };
    const bord = Number(m[1]);
    if (!isValidTableNumber(bord)) return { manuel: false, ulaeselig: true, dele: [], raa };
    if (m[3] === undefined) manuel = false;
    const tal = m[3] ?? m[4];
    const antal = tal === undefined ? null : Number(tal);
    if (antal !== null && antal < 1) return { manuel: false, ulaeselig: true, dele: [], raa };
    dele.push({ bord, side: m[2] ? (m[2].toUpperCase() as Side) : null, antal });
  }
  if (dele.length === 0) return { manuel: false, ulaeselig: true, dele: [], raa };
  return { manuel, ulaeselig: false, dele, raa };
}

/** Er bookingen placeret i hånden? */
export function erManuel(tekst: string | null | undefined): boolean {
  return laesPlacering(tekst).manuel;
}

/** Salens rækkefølge: forfra, nærmest baren først, hele bordet før højre før venstre. */
function sammenlign(a: { bord: number; side: Side | null }, b: { bord: number; side: Side | null }): number {
  const sideOrden = (s: Side | null) => (s === null ? 0 : s === "H" ? 1 : 2);
  return (
    row(a.bord) - row(b.bord) ||
    position(a.bord) - position(b.bord) ||
    sideOrden(a.side) - sideOrden(b.side)
  );
}

/** Skriver en manuel placering til feltet, fx "11:5, 12H:2". */
export function skrivManuel(dele: FastDel[]): string {
  const samlet = new Map<string, FastDel>();
  for (const d of dele) {
    if (!(d.antal > 0)) continue;
    const k = `${d.bord}${d.side ?? ""}`;
    const f = samlet.get(k);
    if (f) f.antal += d.antal;
    else samlet.set(k, { ...d });
  }
  return Array.from(samlet.values())
    .sort(sammenlign)
    .map((d) => `${d.bord}${d.side ?? ""}:${d.antal}`)
    .join(", ");
}

export function sideNavn(side: Side | null): string {
  return side === "H" ? "højre" : side === "V" ? "venstre" : "";
}

/** "Bord 11 (5) · 12 højre (2)". Kan teksten ikke læses, vises den, som den er. */
export function visPlacering(tekst: string | null | undefined): string {
  const p = laesPlacering(tekst);
  if (p.ulaeselig) return p.raa;
  if (p.dele.length === 0) return "";
  return (
    "Bord " +
    p.dele
      .map((d) => `${d.bord}${d.side ? ` ${sideNavn(d.side)}` : ""}${d.antal !== null ? ` (${d.antal})` : ""}`)
      .join(" · ")
  );
}

/**
 * Hvor mange fra bookingen der sidder ved hvert bord. Står antallet ikke i
 * teksten, er det et forslag fra før 20-12-2026: 5 ved det første bord, resten
 * ved det næste.
 */
export function fordelPaaBorde(tekst: string | null | undefined, antalIAlt: number): FastDel[] {
  const p = laesPlacering(tekst);
  if (p.ulaeselig || p.dele.length === 0) return [];
  const udenAntal = p.dele.filter((d) => d.antal === null);
  const kendt = p.dele.reduce((s, d) => s + (d.antal ?? 0), 0);
  const rest = Math.max(0, antalIAlt - kendt);
  let ufordelt = rest;
  const naeste = () => {
    const n = Math.min(5, ufordelt);
    ufordelt -= n;
    return n;
  };
  return p.dele.map((d) => ({
    bord: d.bord,
    side: d.side,
    antal: d.antal ?? (udenAntal.length === 1 ? rest : naeste()),
  }));
}

export interface Bordbelaegning {
  iAlt: number;
  /** Personer ved hele bordet (uden side). */
  hele: number;
  H: number;
  V: number;
  /** Selskaberne ved bordet (se selskabsNoegle). */
  selskaber: string[];
}

export interface PlaceretBooking {
  id: string;
  tableNumber: string;
  ticketCount: number;
  selskab?: string | null;
}

/** Belægningen pr. bord for alle bookinger, evt. uden den, der er ved at blive placeret. */
export function belaegning(
  bookinger: PlaceretBooking[],
  undtagId?: string
): Map<number, Bordbelaegning> {
  const ud = new Map<number, Bordbelaegning>();
  for (const b of bookinger) {
    if (b.id === undtagId) continue;
    for (const d of fordelPaaBorde(b.tableNumber, b.ticketCount)) {
      const x = ud.get(d.bord) ?? { iAlt: 0, hele: 0, H: 0, V: 0, selskaber: [] };
      x.iAlt += d.antal;
      if (d.antal > 0 && !x.selskaber.includes(selskabsNoegle(b))) x.selskaber.push(selskabsNoegle(b));
      if (d.side === "H") x.H += d.antal;
      else if (d.side === "V") x.V += d.antal;
      else x.hele += d.antal;
      ud.set(d.bord, x);
    }
  }
  return ud;
}

/** Hvor mange der må sidde ved bordet, når selskabet `egen` også sidder der. */
export function maksVed(b: Bordbelaegning | undefined, egen: string | undefined): number {
  return (b?.selskaber ?? []).every((s) => s === egen) ? MAKS_SAMME_SELSKAB : MAKS_PR_BORD;
}

/**
 * Kontrol af en manuel placering, før den gemmes. Fejl skal rettes; advarsler
 * må personalet godt se bort fra (fx 6 ved et bord).
 */
export function kontrollerManuel(
  dele: FastDel[],
  antalIAlt: number,
  andre: Map<number, Bordbelaegning>,
  egen?: string
): { fejl: string[]; advarsler: string[] } {
  const fejl: string[] = [];
  const advarsler: string[] = [];
  if (dele.length === 0) fejl.push("Vælg mindst ét bord.");
  for (const d of dele) {
    if (!isValidTableNumber(d.bord)) fejl.push(`Bord ${d.bord} findes ikke.`);
    if (!Number.isInteger(d.antal) || d.antal < 1) fejl.push(`Skriv et antal på mindst 1 ved bord ${d.bord}.`);
  }
  if (fejl.length > 0) return { fejl, advarsler };

  const placeret = dele.reduce((s, d) => s + d.antal, 0);
  if (placeret < antalIAlt) advarsler.push(`Der er kun placeret ${placeret} af ${antalIAlt} gæster.`);
  if (placeret > antalIAlt) advarsler.push(`Der er placeret ${placeret} personer, men reservationen er på ${antalIAlt}.`);

  const prBord = new Map<number, number>();
  for (const d of dele) prBord.set(d.bord, (prBord.get(d.bord) ?? 0) + d.antal);
  for (const [bord, egne] of Array.from(prBord.entries()).sort((a, b) => a[0] - b[0])) {
    const iAlt = egne + (andre.get(bord)?.iAlt ?? 0);
    const maks = maksVed(andre.get(bord), egen);
    if (iAlt > maks) advarsler.push(`Bord ${bord} får ${iAlt} personer. Der er normalt plads til ${maks}.`);
  }
  return { fejl, advarsler };
}

/** Kontrol af teksten, før den gemmes i Airtable. Null = i orden. */
export function kontrollerBordtekst(tekst: unknown): string | null {
  if (typeof tekst !== "string") return "Bordplaceringen mangler.";
  if (tekst.length > MAKS_TEKST) return "Bordplaceringen er for lang.";
  if (!tekst.includes(":")) return null;
  const p = laesPlacering(tekst);
  if (p.manuel) return null;
  const forkert = tekst
    .split(/[,+]/)
    .map((s) => s.trim())
    .find((s) => s && !laesPlacering(s).manuel);
  return `Placeringen kan ikke læses${forkert ? ` ved "${forkert}"` : ""}. Tjek bordnummer og antal.`;
}

// --- Ekstraplads: én mere ved et bord med 4 ---

/** Gæster i reservationen, der endnu ikke har en plads ved et af salens borde. */
export function manglerPlads(r: { tableNumber: string; ticketCount: number }): number {
  const sidder = fordelPaaBorde(r.tableNumber, r.ticketCount).reduce((s, d) => s + d.antal, 0);
  return Math.max(0, r.ticketCount - sidder);
}

/**
 * Kan én fra reservationen sættes som ekstra? Ja for enlige (de flyttes) og
 * for selskaber, hvor nogen mangler en plads.
 */
export function kanSaettesSomEkstra(r: { tableNumber: string; ticketCount: number }): boolean {
  return r.ticketCount === 1 || manglerPlads(r) > 0;
}

/** Bordene, hvor der sidder præcis 4, så Dot kan sætte én mere ved. */
export function ekstraBorde(bookinger: PlaceretBooking[], id: string): number[] {
  const r = bookinger.find((b) => b.id === id);
  const b = belaegning(bookinger, r?.ticketCount === 1 ? id : undefined);
  return Array.from(b.entries())
    .filter(([, x]) => x.iAlt === MAKS_PR_BORD)
    .map(([bord]) => bord)
    .sort((a, c) => sammenlign({ bord: a, side: null }, { bord: c, side: null }));
}

/**
 * Sætter én fra reservationen ved bordet. Returnerer de bordtekster, der skal
 * gemmes: først de andre ved bordet (låst, som de sidder), til sidst den nye.
 */
export function lavEkstraplads(bookinger: PlaceretBooking[], id: string, bord: number): Map<string, string> {
  const r = bookinger.find((b) => b.id === id);
  if (!r || !kanSaettesSomEkstra(r)) throw new Error("Alle i reservationen har allerede en plads.");
  if (!ekstraBorde(bookinger, id).includes(bord)) throw new Error(`Der sidder ikke ${MAKS_PR_BORD} ved bord ${bord}.`);
  const ud = new Map<string, string>();
  for (const b of bookinger) {
    if (b.id === id || erManuel(b.tableNumber)) continue;
    const dele = fordelPaaBorde(b.tableNumber, b.ticketCount);
    if (dele.some((d) => d.bord === bord)) ud.set(b.id, skrivManuel(dele));
  }
  const nu = r.ticketCount === 1 ? [] : fordelPaaBorde(r.tableNumber, r.ticketCount);
  ud.set(id, skrivManuel([...nu, { bord, side: null, antal: 1 }]));
  return ud;
}
