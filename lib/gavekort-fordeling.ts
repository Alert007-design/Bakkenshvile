// Den rene del af gavekort i billetkøbet: fordelingen af gavekortene på
// købet. Ingen database eller node-moduler, så den også kan bruges i
// browseren til at vise beløbet, før kunden går til betaling. Serveren
// regner altid selv efter (lib/gavekort-brug.ts).

export interface BrugbartKort {
  code: string;
  saldoOre: number;
}

function kr(ore: number): string {
  return `${Math.round(ore / 100).toLocaleString("da-DK")} kr.`;
}

export type Fordeling =
  | {
      ok: true;
      fradrag: { code: string; ore: number }[];
      gavekortOre: number;
      tilBetalingOre: number;
      /** Det, der bliver tilbage på kortene, og som kun kan bruges i baren. */
      restPaaKortOre: number;
    }
  | { ok: false; kode: string; besked: string };

/** Trækker kortene fra købets total i rækkefølge. Ren funktion. */
export function fordelFradrag(totalOre: number, kort: BrugbartKort[]): Fordeling {
  let mangler = Math.max(0, totalOre);
  const fradrag: { code: string; ore: number }[] = [];
  let rest = 0;
  for (const k of kort) {
    if (mangler <= 0) {
      return {
        ok: false,
        kode: k.code,
        besked: `Købet er allerede dækket af de andre gavekort. Fjern gavekortet ${k.code}, så du kan bruge det en anden gang.`,
      };
    }
    const ore = Math.min(k.saldoOre, mangler);
    fradrag.push({ code: k.code, ore });
    mangler -= ore;
    rest += k.saldoOre - ore;
  }
  const gavekortOre = fradrag.reduce((s, f) => s + f.ore, 0);
  return { ok: true, fradrag, gavekortOre, tilBetalingOre: mangler, restPaaKortOre: rest };
}

/** Kort tekst til kunden om et restbeløb, der kun kan bruges i baren. */
export function restTekst(restPaaKortOre: number): string {
  return `Der er ${kr(restPaaKortOre)} tilbage på dit gavekort. Det kan kun bruges i baren under forestillingen, så brug det gerne på drikkevarer her.`;
}
