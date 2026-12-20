// Forslag til bordplacering på /admin. Det er KUN et forslag: personalet
// flytter frit rundt på dagen, fordi den endelige placering afhænger af,
// hvordan selskaberne faktisk ser ud.
//
// Regler (besluttet af ejeren 31-10-2026, ændret 01-11-2026 og 20-12-2026):
//  - Højst 4 personer ved ét bord. Ét samlet selskab må dog sidde 5.
//  - 5 bruges kun, når det sparer et bord: 5, 9 = 5+4, 10 = 5+5. Ellers
//    4 ad gangen: 6 = 4+2, 7 = 4+3, 8 = 4+4.
//  - Er der under 4 ved selskabets sidste bord, kan andre sættes ved det.
//  - Reservationer fra samme selskab (feltet selskab, se
//    lib/samlet-selskab.ts) placeres som én inden for samme kategori. Er en
//    del af selskabet placeret i hånden, sættes resten ved samme bord eller
//    så tæt på som muligt.
//  - Enlige sættes sammen med andre enlige i samme kategori ved et bord med
//    et selskab på 2 (højst 2 enlige), ellers på 3 (højst 1 enlig). Er der
//    hverken par eller selskaber på 3, får de en ledig plads ved et andet
//    bord, ellers sidder de enlige sammen.
//  - Mindre selskaber kan dele bord, hvis de passer ind; matchsvarene
//    (alder, egn, drikkevarer, interesser) afgør, hvem der sidder sammen.
//  - Borde tildeles med salens rigtige numre (lib/tables.ts) inden for den
//    del af salen, billetkategorien hører til: A+ forrest = række 1-3,
//    A+ bagerst = række 4-6, A = række 7-9, B = række 10 og bord 94.
//  - Reservationer, personalet selv har placeret (30-11-2026), er faste:
//    forslaget flytter dem ikke, og deres pladser er optaget. Er der ledige
//    pladser ved et manuelt bord, kan forslaget sætte et selskab ved den
//    ledige side, men aldrig over 4 ved et bord med flere selskaber.

import { TABLES, getTable, type TableDef } from "@/lib/tables";
import type { Side } from "@/lib/bordplacering";

/** Højst ved et bord med flere selskaber. */
export const MAKS_PR_BORD = 4;
/** Højst ved et bord, når alle er fra samme selskab. */
export const MAKS_SAMME_SELSKAB = 5;

export interface ForslagBooking {
  id: string;
  ticketCount: number;
  wantsMatching: boolean;
  ageGroup: string;
  location: string;
  interests: string;
  drinkPreference: string;
  /** Fælles id for reservationer i samme selskab; tom = kun denne. */
  selskab?: string | null;
}

export interface BordIForslag<R extends ForslagBooking> {
  /** Salens bordnummer, eller null hvis salen er løbet tør for borde. */
  table: number | null;
  /** Vises i forslaget, fx "Bord 21" eller "Ekstra bord 1". */
  label: string;
  category: string;
  /** Hvem sidder her, og hvor mange fra hvert selskab. */
  pladser: Plads<R>[];
}

export interface Plads<R> {
  row: R;
  antal: number;
  /** Placeret i hånden af personalet; forslaget rører den ikke. */
  fast?: boolean;
  /** Side ved bordet; kun sat ved borde, hvor nogen er placeret i hånden. */
  side?: Side | null;
}

/** En reservation, personalet selv har placeret ved et bord. */
export interface FastPlads<R> {
  bord: number;
  side: Side | null;
  antal: number;
  row: R;
  /** Reservationens priskategorier; så kan resten af selskabet finde bordet. */
  kategorier?: string[];
}

function normalize(s: string): string {
  return s.trim().toLowerCase();
}

function interestTokens(s: string): string[] {
  return normalize(s)
    .split(/[,;/]| og /)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Hvor godt to selskaber passer sammen ved ét bord (kun ved ja til match). */
export function affinity(a: ForslagBooking, b: ForslagBooking): number {
  if (!a.wantsMatching || !b.wantsMatching) return 0;
  let score = 0;
  if (a.ageGroup && a.ageGroup === b.ageGroup) score += 3;
  if (a.location && normalize(a.location) === normalize(b.location)) score += 2;
  if (a.drinkPreference && a.drinkPreference === b.drinkPreference) score += 2;
  const bi = interestTokens(b.interests);
  score += Math.min(interestTokens(a.interests).filter((t) => bi.includes(t)).length, 3);
  return score;
}

function matchNoegle(r: ForslagBooking): string {
  // Bookinger uden ja til match sorteres sidst.
  if (!r.wantsMatching) return "~";
  return [r.ageGroup, normalize(r.location), r.drinkPreference].join("|");
}

/**
 * Deler et selskab på borde: 4 ad gangen, og 5 ved nogle af bordene, når det
 * sparer et bord. Det største bord kommer først.
 */
export function delIBorde(antal: number): number[] {
  if (antal <= 0) return [];
  const medFire = Math.ceil(antal / MAKS_PR_BORD);
  const medFem = Math.ceil(antal / MAKS_SAMME_SELSKAB);
  if (medFem < medFire) {
    const femmere = antal - medFem * MAKS_PR_BORD;
    return Array.from({ length: medFem }, (_, i) => (i < femmere ? MAKS_SAMME_SELSKAB : MAKS_PR_BORD));
  }
  return Array.from({ length: medFire }, (_, i) => Math.min(MAKS_PR_BORD, antal - i * MAKS_PR_BORD));
}

/** Selskabet, en reservation hører til; ellers reservationen selv. */
export function selskabsNoegle(r: { id: string; selskab?: string | null }): string {
  return r.selskab || r.id;
}

/** Et selskab, der placeres samlet: én eller flere reservationer. */
interface Enhed<R> extends ForslagBooking {
  noegle: string;
  /** Hvem der mangler en plads, i rækkefølge. */
  mangler: { row: R; antal: number }[];
}

function samlEnheder<R extends ForslagBooking>(rows: R[]): Enhed<R>[] {
  const ud = new Map<string, Enhed<R>>();
  for (const r of rows) {
    if (r.ticketCount <= 0) continue;
    const noegle = selskabsNoegle(r);
    const e = ud.get(noegle);
    if (!e) {
      ud.set(noegle, {
        id: r.id,
        ticketCount: r.ticketCount,
        wantsMatching: r.wantsMatching,
        ageGroup: r.ageGroup,
        location: r.location,
        interests: r.interests,
        drinkPreference: r.drinkPreference,
        noegle,
        mangler: [{ row: r, antal: r.ticketCount }],
      });
      continue;
    }
    // Matchsvarene kommer fra den første reservation, der har svaret.
    if (!e.wantsMatching && r.wantsMatching) {
      e.wantsMatching = true;
      e.ageGroup = r.ageGroup;
      e.location = r.location;
      e.interests = r.interests;
      e.drinkPreference = r.drinkPreference;
    }
    e.ticketCount += r.ticketCount;
    e.mangler.push({ row: r, antal: r.ticketCount });
  }
  return Array.from(ud.values());
}

/** Hvilke rækker en billetkategori hører til. Null = ukendt kategori. */
export function raekkerFor(kategori: string): ((t: TableDef) => boolean) | null {
  const k = kategori.trim();
  if (k.startsWith("A+ (1")) return (t) => t.row >= 1 && t.row <= 3;
  if (k.startsWith("A+ (4")) return (t) => t.row >= 4 && t.row <= 6;
  if (k.startsWith("A+")) return (t) => t.row >= 1 && t.row <= 6;
  if (k.startsWith("A (") || k === "A") return (t) => t.category === "A";
  if (k.startsWith("B")) return (t) => t.category === "B";
  return null;
}

/**
 * Laver forslaget. `grupper` er bookingerne pr. billetkategori i den
 * rækkefølge, salen skal fyldes (dyreste først).
 */
export function lavBordforslag<R extends ForslagBooking>(
  grupper: [string, R[]][],
  faste: FastPlads<R>[] = []
): BordIForslag<R>[] {
  const brugt = new Set<number>();
  let ekstra = 0;
  const resultat: BordIForslag<R>[] = [];

  // Borde med manuelle placeringer står fast fra start.
  const manuelle = new Map<number, BordIForslag<R>>();
  for (const f of faste) {
    brugt.add(f.bord);
    let bord = manuelle.get(f.bord);
    if (!bord) {
      bord = { table: f.bord, label: `Bord ${f.bord}`, category: "Placeret i hånden", pladser: [] };
      manuelle.set(f.bord, bord);
      resultat.push(bord);
    }
    bord.pladser.push({ row: f.row, antal: f.antal, fast: true, side: f.side });
  }

  // Den side, et nyt selskab skal sidde ved et manuelt bord.
  function ledigSide(b: BordIForslag<R>): Side | null {
    const sider = new Set(b.pladser.filter((p) => p.fast).map((p) => p.side ?? null));
    if (sider.size === 1 && sider.has("H")) return "V";
    if (sider.size === 1 && sider.has("V")) return "H";
    return null;
  }

  // Sætter `antal` fra selskabet ved bordet, én reservation ad gangen.
  function saet(b: BordIForslag<R>, e: Enhed<R>, antal: number) {
    const manuelt = b.table !== null && manuelle.has(b.table);
    const egen = b.pladser.find((p) => p.fast && selskabsNoegle(p.row) === e.noegle);
    const side = egen ? egen.side ?? null : ledigSide(b);
    let rest = antal;
    for (const m of e.mangler) {
      const n = Math.min(rest, m.antal);
      if (n <= 0) continue;
      m.antal -= n;
      rest -= n;
      b.pladser.push(manuelt ? { row: m.row, antal: n, side } : { row: m.row, antal: n });
    }
  }

  // Ledige pladser for selskabet: 5 i alt, hvis kun det sidder ved bordet, ellers 4.
  function ledigeFor(b: BordIForslag<R>, noegle: string): number {
    const alene = b.pladser.every((p) => selskabsNoegle(p.row) === noegle);
    return (alene ? MAKS_SAMME_SELSKAB : MAKS_PR_BORD) - optaget(b);
  }

  // Næste ledige bord i kategoriens del af salen. Findes der ingen, bruges et
  // ledigt bord hvor som helst; er salen fuld, laves et "ekstra bord".
  function ledigeBorde(kategori: string): TableDef[] {
    const filter = raekkerFor(kategori);
    const egne = TABLES.filter((t) => !brugt.has(t.number) && (!filter || filter(t)));
    return egne.length > 0 ? egne : TABLES.filter((t) => !brugt.has(t.number));
  }

  function nytBord(kategori: string): BordIForslag<R> {
    const t = ledigeBorde(kategori)[0];
    if (t) {
      brugt.add(t.number);
      return { table: t.number, label: `Bord ${t.number}`, category: kategori, pladser: [] };
    }
    ekstra++;
    return { table: null, label: `Ekstra bord ${ekstra}`, category: kategori, pladser: [] };
  }

  // k borde ved siden af hinanden: helst i samme række og i træk.
  function nabobord(kategori: string, k: number): BordIForslag<R>[] {
    const ledige = ledigeBorde(kategori);
    for (let i = 0; i + k <= ledige.length; i++) {
      const run = ledige.slice(i, i + k);
      const sammeRaekke = run.every((t) => t.row === run[0].row);
      const iTraek = run.every((t, j) => j === 0 || t.position === run[j - 1].position + 1);
      if (sammeRaekke && iTraek) {
        run.forEach((t) => brugt.add(t.number));
        return run.map((t) => ({ table: t.number, label: `Bord ${t.number}`, category: kategori, pladser: [] }));
      }
    }
    // Ingen hel række ledig: tag de næste i salens rækkefølge.
    return Array.from({ length: k }, () => nytBord(kategori));
  }

  // k ledige borde så tæt på et bestemt bord som muligt: helst samme række.
  function naermeste(kategori: string, anker: number, k: number): BordIForslag<R>[] {
    const a = getTable(anker);
    return Array.from({ length: k }, () => {
      const ledige = ledigeBorde(kategori);
      if (!a || ledige.length === 0) return nytBord(kategori);
      const afstand = (t: TableDef) => Math.abs(t.row - a.row) * 10 + Math.abs(t.position - a.position);
      const t = ledige.reduce((x, y) => (afstand(y) < afstand(x) ? y : x));
      brugt.add(t.number);
      return { table: t.number, label: `Bord ${t.number}`, category: kategori, pladser: [] };
    });
  }

  function optaget(b: BordIForslag<R>): number {
    return b.pladser.reduce((s, p) => s + p.antal, 0);
  }

  // Tager det selskab fra listen, der passer bedst til dem, der allerede
  // sidder ved bordet (matchsvarene). Ved lige godt vinder den første.
  function taBedste(liste: Enhed<R>[], ved: ForslagBooking[]): Enhed<R> | undefined {
    if (liste.length === 0) return undefined;
    let bedst = 0;
    let score = -Infinity;
    liste.forEach((r, i) => {
      const s = ved.reduce((sum, v) => sum + affinity(r, v), 0);
      if (s > score) {
        score = s;
        bedst = i;
      }
    });
    return liste.splice(bedst, 1)[0];
  }

  // Det åbne bord, hvor selskabet passer bedst. Null = hellere et nyt bord.
  function bedsteAabne(aabne: BordIForslag<R>[], r: Enhed<R>): BordIForslag<R> | null {
    let bedst: BordIForslag<R> | null = null;
    // Et selskab, der gerne vil matches, får hellere sit eget bord end at
    // blive sat sammen med nogen, der også vil matches, men intet har til
    // fælles. Andre fylder bare op, hvor der er plads.
    let bedstScore = r.wantsMatching ? -0.5 : -Infinity;
    for (const b of aabne) {
      const o = optaget(b);
      if (o + r.ticketCount > MAKS_PR_BORD) continue;
      let score = 0;
      let uenig = false;
      for (const p of b.pladser) {
        const a = affinity(r, p.row);
        score += a;
        if (a === 0 && r.wantsMatching && p.row.wantsMatching) uenig = true;
      }
      if (uenig && score === 0) score -= 1;
      score += o * 0.01; // let præference for at fylde bordet op
      if (score > bedstScore) {
        bedstScore = score;
        bedst = b;
      }
    }
    return bedst;
  }

  for (const [kategori, rows] of grupper) {
    const del = raekkerFor(kategori);
    // Manuelle borde i kategoriens del af salen med ledige pladser.
    const aabne: BordIForslag<R>[] = Array.from(manuelle.values()).filter((b) => {
      const t = b.table !== null ? getTable(b.table) : null;
      return t !== null && (!del || del(t)) && optaget(b) < MAKS_PR_BORD;
    });

    // Fylder et selskab på ledige borde; er der plads ved det sidste, er det åbent.
    const fyld = (e: Enhed<R>, borde: BordIForslag<R>[], dele: number[]) => {
      borde.forEach((b, i) => saet(b, e, dele[i]));
      resultat.push(...borde);
      if (dele[dele.length - 1] < MAKS_PR_BORD) aabne.push(borde[borde.length - 1]);
    };

    // 1. Er en del af selskabet placeret i hånden, skal resten sidde hos dem:
    //    ved samme bord, hvis alle kan være der, ellers så tæt på som muligt.
    const aktive: Enhed<R>[] = [];
    for (const e of samlEnheder(rows)) {
      const egneBorde = faste
        .filter((f) => selskabsNoegle(f.row) === e.noegle)
        .filter((f) => {
          if (f.kategorier) return f.kategorier.includes(kategori);
          const t = getTable(f.bord);
          return t !== null && (!del || del(t));
        })
        .map((f) => manuelle.get(f.bord)!);
      if (egneBorde.length === 0) {
        aktive.push(e);
        continue;
      }
      const plads = egneBorde.find((b) => ledigeFor(b, e.noegle) >= e.ticketCount);
      if (plads) saet(plads, e, e.ticketCount);
      else {
        const dele = delIBorde(e.ticketCount);
        fyld(e, naermeste(kategori, egneBorde[0].table!, dele.length), dele);
      }
    }

    const store = aktive
      .filter((r) => r.ticketCount > MAKS_PR_BORD)
      .sort((a, b) => b.ticketCount - a.ticketCount);
    const enlige = aktive.filter((r) => r.ticketCount === 1);
    const par = aktive.filter((r) => r.ticketCount === 2);
    const tre = aktive.filter((r) => r.ticketCount === 3);

    // 2. Store selskaber først, så de får borde ved siden af hinanden.
    for (const e of store) {
      const dele = delIBorde(e.ticketCount);
      fyld(e, nabobord(kategori, dele.length), dele);
    }

    // 3. Sidder én alene ved et bord, får bordet et par, ellers tre.
    for (const b of aabne) {
      if (optaget(b) !== 1) continue;
      const ved = b.pladser.map((p) => p.row);
      const gaest = taBedste(par, ved) ?? taBedste(tre, ved);
      if (gaest) saet(b, gaest, gaest.ticketCount);
    }

    // 4. Enlige: ved et bord med et par, ellers med et selskab på 3, ellers
    //    en ledig plads ved et åbent bord, ellers enlige sammen.
    while (enlige.length > 0) {
      const foerste = enlige.shift()!;
      const vaert = taBedste(par, [foerste]) ?? taBedste(tre, [foerste]);
      const ledigt = vaert ? null : bedsteAabne(aabne, foerste);
      if (ledigt) {
        saet(ledigt, foerste, 1);
        continue;
      }
      const bord = nytBord(kategori);
      saet(bord, foerste, 1);
      if (vaert) saet(bord, vaert, vaert.ticketCount);
      while (enlige.length > 0 && optaget(bord) < MAKS_PR_BORD) {
        saet(bord, taBedste(enlige, bord.pladser.map((p) => p.row))!, 1);
      }
      aabne.push(bord);
      resultat.push(bord);
    }

    // 5. Resten (par og selskaber på 3 uden enlige, og selskaber på 4): ved
    //    det bord, hvor de passer bedst, ellers et nyt.
    const smaa = [...par, ...tre, ...aktive.filter((r) => r.ticketCount === MAKS_PR_BORD)]
      // Størst først. Ved lige store kommer selskaber med samme matchsvar
      // lige efter hinanden, så de lander ved samme bord.
      .sort(
        (a, b) =>
          b.ticketCount - a.ticketCount || matchNoegle(a).localeCompare(matchNoegle(b))
      );
    for (const r of smaa) {
      let bord = bedsteAabne(aabne, r);
      if (!bord) {
        bord = nytBord(kategori);
        aabne.push(bord);
        resultat.push(bord);
      }
      saet(bord, r, r.ticketCount);
    }
  }
  return resultat;
}

/**
 * Bordteksten, der gemmes på en booking: "21", eller "21(5)+22(4)" med antal,
 * når gæsterne sidder ved flere borde.
 */
export function bordTekstPrBooking<R extends ForslagBooking>(
  forslag: BordIForslag<R>[]
): Map<string, string> {
  const m = new Map<string, { bord: string; antal: number; tal: boolean }[]>();
  for (const b of forslag) {
    for (const p of b.pladser) {
      if (p.fast) continue;
      const liste = m.get(p.row.id) ?? [];
      liste.push({ bord: b.table === null ? b.label : `${b.table}${p.side ?? ""}`, antal: p.antal, tal: b.table !== null });
      m.set(p.row.id, liste);
    }
  }
  return new Map(
    Array.from(m.entries()).map(([id, l]) => [
      id,
      l.length === 1 ? l[0].bord : l.map((d) => (d.tal ? `${d.bord}(${d.antal})` : d.bord)).join("+"),
    ])
  );
}
