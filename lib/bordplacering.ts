// Bordplacering med højre og venstre side (bordplanen på /admin).
//
// Ren regnefil – ingen Airtable, ingen database.
//
// Regler (besluttet af ejeren 30-11-2026):
//  - Hvert bord har en højre (H) og en venstre (V) side, set fra salen mod
//    scenen. Højst 5 ved et bord i alt, fordelt frit mellem siderne.
//  - Personalet må selv sætte flere end 5 ved et bord. Skærmen advarer, men
//    nægter ikke. Det automatiske forslag går aldrig over 5.
//  - Placeringen gemmes i feltet "Bordnummer" på bookingen. En manuel
//    placering skrives med antal, fx "11:5, 12H:2". Forslagets placeringer
//    skrives uden antal, fx "21+22" eller "12V". Antallet er det, der viser,
//    at placeringen er lavet i hånden, så forslaget lader den være.

import { isValidTableNumber, row, position } from "@/lib/tables";
import { delIBorde } from "@/lib/bordforslag";

export type Side = "H" | "V";

export interface Del {
  bord: number;
  /** null = hele bordet. */
  side: Side | null;
  /** null = antallet er ikke skrevet (forslag og gamle tekster). */
  antal: number | null;
}

export interface FastDel {
  bord: number;
  side: Side | null;
  antal: number;
}

export interface LaestPlacering {
  /** Sand, når alle dele har antal: placeringen er lavet i hånden. */
  manuel: boolean;
  /** Sand, når teksten ikke kan læses som borde (fx "Ekstra bord 1"). */
  ulaeselig: boolean;
  dele: Del[];
  /** Teksten, som den står i feltet (uden mellemrum i enderne). */
  raa: string;
}

export const MAKS_TEKST = 200;

const DEL = /^(\d{1,3})\s*([hv])?\s*(?::\s*(\d{1,2}))?$/i;

export function laesPlacering(tekst: string | null | undefined): LaestPlacering {
  const raa = String(tekst ?? "").trim();
  if (!raa) return { manuel: false, ulaeselig: false, dele: [], raa };
  const dele: Del[] = [];
  for (const stykke of raa.split(/[,+]/)) {
    const s = stykke.trim();
    if (!s) continue;
    const m = s.match(DEL);
    if (!m) return { manuel: false, ulaeselig: true, dele: [], raa };
    const bord = Number(m[1]);
    if (!isValidTableNumber(bord)) return { manuel: false, ulaeselig: true, dele: [], raa };
    const antal = m[3] === undefined ? null : Number(m[3]);
    if (antal !== null && antal < 1) return { manuel: false, ulaeselig: true, dele: [], raa };
    dele.push({ bord, side: m[2] ? (m[2].toUpperCase() as Side) : null, antal });
  }
  if (dele.length === 0) return { manuel: false, ulaeselig: true, dele: [], raa };
  return { manuel: dele.every((d) => d.antal !== null), ulaeselig: false, dele, raa };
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
 * teksten, fordeles gæsterne som i forslaget: 5 ved det første bord, resten
 * ved det næste.
 */
export function fordelPaaBorde(tekst: string | null | undefined, antalIAlt: number): FastDel[] {
  const p = laesPlacering(tekst);
  if (p.ulaeselig || p.dele.length === 0) return [];
  const udenAntal = p.dele.filter((d) => d.antal === null);
  const kendt = p.dele.reduce((s, d) => s + (d.antal ?? 0), 0);
  const rest = Math.max(0, antalIAlt - kendt);
  const fordeling = delIBorde(rest);
  let i = 0;
  return p.dele.map((d) => ({
    bord: d.bord,
    side: d.side,
    antal: d.antal ?? (udenAntal.length === 1 ? rest : fordeling[i++] ?? 0),
  }));
}

export interface Bordbelaegning {
  iAlt: number;
  /** Personer ved hele bordet (uden side). */
  hele: number;
  H: number;
  V: number;
}

/** Belægningen pr. bord for alle bookinger, evt. uden den, der er ved at blive placeret. */
export function belaegning(
  bookinger: { id: string; tableNumber: string; ticketCount: number }[],
  undtagId?: string
): Map<number, Bordbelaegning> {
  const ud = new Map<number, Bordbelaegning>();
  for (const b of bookinger) {
    if (b.id === undtagId) continue;
    for (const d of fordelPaaBorde(b.tableNumber, b.ticketCount)) {
      const x = ud.get(d.bord) ?? { iAlt: 0, hele: 0, H: 0, V: 0 };
      x.iAlt += d.antal;
      if (d.side === "H") x.H += d.antal;
      else if (d.side === "V") x.V += d.antal;
      else x.hele += d.antal;
      ud.set(d.bord, x);
    }
  }
  return ud;
}

export const MAKS_VED_BORD = 5;

/**
 * Kontrol af en manuel placering, før den gemmes. Fejl skal rettes; advarsler
 * må personalet godt se bort fra (fx 6 ved et bord).
 */
export function kontrollerManuel(
  dele: FastDel[],
  antalIAlt: number,
  andre: Map<number, Bordbelaegning>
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
    if (iAlt > MAKS_VED_BORD) advarsler.push(`Bord ${bord} får ${iAlt} personer. Der er normalt plads til ${MAKS_VED_BORD}.`);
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
