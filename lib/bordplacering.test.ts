// Tests for manuel bordplacering med højre og venstre side.
//
// Det vigtigste, der bevogtes:
//  - manuelle placeringer gemmes med antal ("11:5, 12H:2") og kan læses igen
//  - gamle tekster ("12", "21+22") og forslagets "12V" er ikke manuelle
//  - ulæselige tekster ("fx 1", "Ekstra bord 1") smides ikke væk, men vises råt
//  - belægningen pr. bord regnes rigtigt, også for forslag uden antal
//  - kontrollen advarer om mere end 5 ved et bord, men nægter ikke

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

  it("fordeler et forslag uden antal med 5 ved det første bord", () => {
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

  it("advarer, men nægter ikke, når der bliver mere end 5 ved et bord", () => {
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
