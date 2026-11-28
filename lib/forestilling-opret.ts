// Oprettelse af nye forestillinger fra admin (ejerens ønske 28-11-2026).
//
// En ny forestilling er en ny række i Airtable-tabellen Events, præcis som
// hvis den var oprettet i hånden. Et lukket arrangement (kun selskab) gemmes
// som "Udsolgt", så ingen kan købe billetter på siden; selskabssiden kan
// reservere på udsolgte datoer.
//
// Rene funktioner, så reglerne kan testes uden Airtable.

import { FIELDS } from "@/lib/airtable";
import type { ShowDate } from "@/lib/events";

export interface NyForestilling {
  /** ÅÅÅÅ-MM-DD */
  date: string;
  /** TT:MM */
  time: string;
  priceGroup: string;
  title: string;
  duration: string;
  /** true = til salg på siden; false = lukket arrangement (gemmes som udsolgt). */
  tilSalg: boolean;
}

export type Validering = { ok: true } | { ok: false; fejl: string };

const TITEL_MAX = 120;
const VARIGHED_MAX = 60;

function gyldigDato(d: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.toISOString().slice(0, 10) === d;
}

function gyldigTid(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/** Tjek en ny forestilling, før den gemmes. */
export function validerNyForestilling(
  nf: NyForestilling,
  ctx: { idag: string; eksisterende: ShowDate[]; prisgrupper: string[] }
): Validering {
  if (!gyldigDato(nf.date)) return { ok: false, fejl: "Vælg en gyldig dato." };
  if (nf.date <= ctx.idag) return { ok: false, fejl: "Datoen skal ligge efter i dag." };
  if (!gyldigTid(nf.time)) return { ok: false, fejl: "Skriv klokkeslættet som fx 20:00." };
  if (!ctx.prisgrupper.includes(nf.priceGroup)) {
    return { ok: false, fejl: "Vælg en prisgruppe, der har billetpriser." };
  }
  const titel = nf.title.trim();
  if (!titel) return { ok: false, fejl: "Skriv en titel." };
  if (titel.length > TITEL_MAX) return { ok: false, fejl: `Titlen må højst være ${TITEL_MAX} tegn.` };
  const varighed = nf.duration.trim();
  if (!varighed) return { ok: false, fejl: "Skriv forestillingens varighed." };
  if (varighed.length > VARIGHED_MAX) {
    return { ok: false, fejl: `Varigheden må højst være ${VARIGHED_MAX} tegn.` };
  }
  if (ctx.eksisterende.some((s) => s.date === nf.date && s.time === nf.time)) {
    return { ok: false, fejl: "Der findes allerede en forestilling på den dato og det tidspunkt." };
  }
  return { ok: true };
}

const STANDARD = {
  title: "Bakkens Hvile",
  time: "20:00",
  duration: "2 timer 25 minutter",
  notes: "",
};

function mestBrugt(vaerdier: string[]): string | null {
  const tal = new Map<string, number>();
  for (const v of vaerdier) if (v) tal.set(v, (tal.get(v) ?? 0) + 1);
  let bedst: string | null = null;
  let flest = 0;
  for (const [v, n] of tal) {
    if (n > flest) {
      bedst = v;
      flest = n;
    }
  }
  return bedst;
}

/**
 * Forudfyld formularen ud fra spilleplanen: det mest brugte klokkeslæt, og
 * titel, varighed og bemærkning fra en almindelig aften. En premiere eller
 * forpremiere bruges aldrig som skabelon, så den nye aften ikke får det mærke.
 */
export function standardVaerdier(
  shows: ShowDate[],
  priceGroup: string
): { title: string; time: string; duration: string; notes: string } {
  const almindelige = shows.filter((s) => !/premiere/i.test(s.title));
  const skabelon =
    [...almindelige].reverse().find((s) => s.priceGroup === priceGroup) ??
    [...almindelige].reverse()[0] ??
    null;
  return {
    time: mestBrugt(almindelige.map((s) => s.time)) ?? STANDARD.time,
    title: skabelon?.title || STANDARD.title,
    duration: skabelon?.duration || STANDARD.duration,
    notes: skabelon?.notes || STANDARD.notes,
  };
}

/** Felterne til den nye række i Airtable-tabellen Events. */
export function airtableFelter(nf: NyForestilling, notes: string): Record<string, unknown> {
  return {
    [FIELDS.event.title]: nf.title.trim(),
    [FIELDS.event.date]: nf.date,
    [FIELDS.event.time]: nf.time,
    [FIELDS.event.duration]: nf.duration.trim(),
    [FIELDS.event.notes]: notes,
    [FIELDS.event.priceGroup]: nf.priceGroup,
    [FIELDS.event.soldOut]: !nf.tilSalg,
  };
}
