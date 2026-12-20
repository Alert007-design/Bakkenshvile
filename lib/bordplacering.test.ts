// Tests for manuel bordplacering med højre og venstre side.
//
// Det vigtigste, der bevogtes:
//  - manuelle placeringer gemmes med antal ("11:5, 12H:2") og kan læses igen
//  - gamle tekster ("12", "21+22") og forslagets "12V" er ikke manuelle
//  - ulæselige tekster ("fx 1", "Ekstra bord 1") smides ikke væk, men vises råt
//  - belægningen pr. bord regnes rigtigt, også for forslag uden antal
//  - kontrollen advarer om for mange ved et bord, men nægter ikke

import { describe, it, expect } from "vitest";
import {
  laesPlacering,
  skrivManuel,
  visPlacering,
  fordelPaaBorde,
  belaegning,
  kontrollerManuel,
  kontrollerBordtekst,
  erManuel,
  ekstraBorde,
  kanSaettesSomEkstra,
  lavEkstraplads,
} from "./bordplacering";

describe("laesPlacering", () => {
  it("læser en manuel placering med sider og antal", () => {
    const p = laesPlacering("11:5, 12H:2");
    expect(p.manuel).toBe(true);
    expect(p.ulaeselig).toBe(false);
    expect(p.dele).toEqual([
      { bord: 11, side: null, antal: 5 },
      { bord: 12, side: "H", antal: 2 },
    ]);
  });

  it("tåler små bogstaver og mellemrum", () => {
    expect(laesPlacering(" 12 v : 3 ").dele).toEqual([{ bord: 12, side: "V", antal: 3 }]);
  });

  it("læser gamle tekster og forslagets tekster som ikke manuelle", () => {
    expect(laesPlacering("12")).toMatchObject({ manuel: false, ulaeselig: false, dele: [{ bord: 12, side: null, antal: null }] });
    expect(laesPlacering("21+22").dele.map((d) => d.bord)).toEqual([21, 22]);
    expect(laesPlacering("21+22").manuel).toBe(false);
    expect(laesPlacering("12V")).toMatchObject({ manuel: false, dele: [{ bord: 12, side: "V", antal: null }] });
  });

  it("markerer tekster, der ikke kan læses, uden at smide dem væk", () => {
    for (const t of ["fx 1", "Ekstra bord 1", "1", "16", "11:0", "11:abc"]) {
      const p = laesPlacering(t);
      expect(p.ulaeselig, t).toBe(true);
      expect(p.manuel, t).toBe(false);
      expect(p.raa).toBe(t.trim());
    }
  });

  it("tom tekst er ingen placering", () => {
    expect(laesPlacering("")).toMatchObject({ manuel: false, ulaeselig: false, dele: [] });
    expect(laesPlacering(undefined)).toMatchObject({ manuel: false, dele: [] });
  });

  it("en blanding af antal og ikke antal er ikke manuel", () => {
    expect(laesPlacering("11:5, 12").manuel).toBe(false);
  });
});

describe("erManuel", () => {
  it("er kun sand for placeringer med antal", () => {
    expect(erManuel("11:5")).toBe(true);
    expect(erManuel("11")).toBe(false);
    expect(erManuel("")).toBe(false);
    expect(erManuel("Ekstra bord 1")).toBe(false);
  });
});

describe("skrivManuel", () => {
  it("skriver placeringen i salens rækkefølge", () => {
    expect(
      skrivManuel([
        { bord: 12, side: "H", antal: 2 },
        { bord: 11, side: null, antal: 5 },
      ])
    ).toBe("11:5, 12H:2");
  });

  it("lægger samme bord og side sammen og dropper tomme linjer", () => {
    expect(
      skrivManuel([
        { bord: 12, side: "V", antal: 1 },
        { bord: 12, side: "V", antal: 2 },
        { bord: 13, side: null, antal: 0 },
      ])
    ).toBe("12V:3");
  });

  it("kan læses igen", () => {
    const dele = [
      { bord: 101, side: "V" as const, antal: 4 },
      { bord: 94, side: null, antal: 5 },
    ];
    expect(laesPlacering(skrivManuel(dele)).dele).toEqual([dele[1], dele[0]]);
  });
});

describe("visPlacering", () => {
  it("viser placeringen på almindeligt dansk", () => {
    expect(visPlacering("11:5, 12H:2")).toBe("Bord 11 (5) · 12 højre (2)");
    expect(visPlacering("21+22")).toBe("Bord 21 · 22");
    expect(visPlacering("12V")).toBe("Bord 12 venstre");
    expect(visPlacering("Ekstra bord 1")).toBe("Ekstra bord 1");
    expect(visPlacering("")).toBe("");
  });
});

describe("fordelPaaBorde", () => {
  it("bruger antallene i en manuel placering", () => {
    expect(fordelPaaBorde("11:5, 12H:2", 7)).toEqual([
      { bord: 11, side: null, antal: 5 },
      { bord: 12, side: "H", antal: 2 },
    ]);
  });

  it("læser gamle forslag uden antal, som de blev lavet: 5 ved det første bord", () => {
    expect(fordelPaaBorde("21+22", 7)).toEqual([
      { bord: 21, side: null, antal: 5 },
      { bord: 22, side: null, antal: 2 },
    ]);
    expect(fordelPaaBorde("12V", 3)).toEqual([{ bord: 12, side: "V", antal: 3 }]);
  });

  it("giver intet for tomme og ulæselige tekster", () => {
    expect(fordelPaaBorde("", 2)).toEqual([]);
    expect(fordelPaaBorde("fx 1", 2)).toEqual([]);
  });
});

describe("belaegning", () => {
  it("lægger alle bookinger sammen pr. bord og side", () => {
    const b = belaegning([
      { id: "a", tableNumber: "11:5, 12H:2", ticketCount: 7 },
      { id: "b", tableNumber: "12V:3", ticketCount: 3 },
      { id: "c", tableNumber: "21", ticketCount: 4 },
      { id: "d", tableNumber: "", ticketCount: 2 },
    ]);
    expect(b.get(11)).toMatchObject({ iAlt: 5, H: 0, V: 0, hele: 5 });
    expect(b.get(12)).toMatchObject({ iAlt: 5, H: 2, V: 3, hele: 0 });
    expect(b.get(21)).toMatchObject({ iAlt: 4 });
    expect(b.has(13)).toBe(false);
  });

  it("kan se bort fra den booking, der er ved at blive placeret", () => {
    const b = belaegning(
      [
        { id: "a", tableNumber: "12H:2", ticketCount: 2 },
        { id: "b", tableNumber: "12V:3", ticketCount: 3 },
      ],
      "a"
    );
    expect(b.get(12)).toMatchObject({ iAlt: 3, H: 0, V: 3 });
  });
});

describe("kontrollerManuel", () => {
  it("godkender en placering, der passer", () => {
    const k = kontrollerManuel(
      [
        { bord: 11, side: null, antal: 5 },
        { bord: 12, side: "H", antal: 2 },
      ],
      7,
      new Map()
    );
    expect(k).toEqual({ fejl: [], advarsler: [] });
  });

  it("advarer, men nægter ikke, når der bliver for mange ved et bord", () => {
    const andre = belaegning([{ id: "x", tableNumber: "12V:3", ticketCount: 3 }]);
    const k = kontrollerManuel([{ bord: 12, side: "H", antal: 3 }], 3, andre);
    expect(k.fejl).toEqual([]);
    expect(k.advarsler.join(" ")).toMatch(/bord 12.*6/i);
  });

  it("advarer, når antallet ikke passer med reservationen", () => {
    expect(kontrollerManuel([{ bord: 11, side: null, antal: 4 }], 7, new Map()).advarsler.join(" ")).toMatch(
      /4 af 7/
    );
    expect(kontrollerManuel([{ bord: 11, side: null, antal: 5 }, { bord: 12, side: null, antal: 3 }], 7, new Map()).advarsler.join(" ")).toMatch(
      /8.*7/
    );
  });

  it("nægter borde, der ikke findes, og antal under 1", () => {
    expect(kontrollerManuel([{ bord: 16, side: null, antal: 2 }], 2, new Map()).fejl.join(" ")).toMatch(/16/);
    expect(kontrollerManuel([{ bord: 11, side: null, antal: 0 }], 2, new Map()).fejl).not.toEqual([]);
    expect(kontrollerManuel([], 2, new Map()).fejl).not.toEqual([]);
  });
});

describe("kontrollerBordtekst", () => {
  it("godtager tom tekst, gamle tekster og gyldige manuelle placeringer", () => {
    for (const t of ["", "12", "21+22", "12V", "Ekstra bord 1", "11:5, 12H:2"]) {
      expect(kontrollerBordtekst(t), t).toBeNull();
    }
  });

  it("afviser en manuel placering, der ikke kan læses", () => {
    expect(kontrollerBordtekst("16:2")).toMatch(/16/);
    expect(kontrollerBordtekst("11:0")).not.toBeNull();
    expect(kontrollerBordtekst("11:5, 12")).not.toBeNull();
  });

  it("afviser alt for lange tekster og andet end tekst", () => {
    expect(kontrollerBordtekst("1".repeat(201))).not.toBeNull();
    expect(kontrollerBordtekst(42 as unknown as string)).not.toBeNull();
  });
});

describe("forslag med antal i parentes", () => {
  it("læses med antal, men er ikke lavet i hånden", () => {
    expect(erManuel("21(5)+22(4)")).toBe(false);
    expect(fordelPaaBorde("21(5)+22V(4)", 9)).toEqual([
      { bord: 21, side: null, antal: 5 },
      { bord: 22, side: "V", antal: 4 },
    ]);
    expect(visPlacering("21(5)+22(4)")).toBe("Bord 21 (5) · 22 (4)");
    expect(kontrollerBordtekst("21(5)+22(4)")).toBeNull();
  });
});

describe("4 ved et bord, 5 for ét selskab", () => {
  const femte = [{ bord: 11, side: null, antal: 1 }];
  const fire = { id: "a", tableNumber: "11:4", ticketCount: 4 };
  it("advarer ved 5 fra flere selskaber", () => {
    expect(kontrollerManuel(femte, 1, belaegning([fire]), "b").advarsler.join(" ")).toMatch(/bord 11.*5.*4/i);
  });
  it("advarer ikke ved 5 fra samme selskab", () => {
    const andre = belaegning([{ ...fire, selskab: "g" }]);
    expect(kontrollerManuel(femte, 1, andre, "g").advarsler).toEqual([]);
  });
  it("advarer ved 6 fra samme selskab", () => {
    expect(kontrollerManuel([{ bord: 11, side: null, antal: 6 }], 6, new Map()).advarsler.join(" ")).toMatch(/6/);
  });
});

describe("ekstraplads", () => {
  const alle = [
    { id: "a", tableNumber: "21(4)+22(3)", ticketCount: 7 },
    { id: "b", tableNumber: "22", ticketCount: 1 },
    { id: "c", tableNumber: "Ekstra bord 1", ticketCount: 1 },
    { id: "d", tableNumber: "", ticketCount: 2 },
    { id: "e", tableNumber: "31:5", ticketCount: 5 },
    { id: "f", tableNumber: "41", ticketCount: 2 },
  ];
  it("tilbyder kun borde med præcis 4", () => {
    expect(ekstraBorde(alle, "c")).toEqual([21, 22]);
  });
  it("sætter én ekstra ved og låser alle ved bordet", () => {
    const r = lavEkstraplads(alle, "c", 22);
    expect(Array.from(r.entries())).toEqual([["a", "21:4, 22:3"], ["b", "22:1"], ["c", "22:1"]]);
  });
  it("sætter én ad gangen fra et selskab, der mangler plads", () => {
    const r = lavEkstraplads(alle, "d", 21);
    expect(r.get("d")).toBe("21:1");
    const nu = alle.map((x) => ({ ...x, tableNumber: r.get(x.id) ?? x.tableNumber }));
    expect(kanSaettesSomEkstra(nu[3])).toBe(true);
    expect(ekstraBorde(nu, "d")).toEqual([22]);
    const r2 = lavEkstraplads(nu, "d", 22);
    expect(r2.get("d")).toBe("21:1, 22:1");
    expect(kanSaettesSomEkstra({ tableNumber: r2.get("d")!, ticketCount: 2 })).toBe(false);
  });
  it("flytter en enlig, der allerede er placeret", () => {
    const r = lavEkstraplads([...alle, { id: "g", tableNumber: "51", ticketCount: 1 }], "g", 21);
    expect(r.get("g")).toBe("21:1");
  });
  it("nægter et bord, der ikke har præcis 4, og en reservation, der er fuldt placeret", () => {
    expect(() => lavEkstraplads(alle, "c", 31)).toThrow();
    expect(() => lavEkstraplads(alle, "c", 41)).toThrow();
    expect(() => lavEkstraplads(alle, "f", 21)).toThrow();
  });
});
