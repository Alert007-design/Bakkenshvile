import { describe, it, expect } from "vitest";
import { delIBorde, lavBordforslag, bordTekstPrBooking, MAKS_PR_BORD, type ForslagBooking } from "./bordforslag";
import { getTable } from "./tables";

function b(id: string, n: number, extra: Partial<ForslagBooking> = {}): ForslagBooking {
  return { id, ticketCount: n, wantsMatching: false, ageGroup: "", location: "", interests: "", drinkPreference: "", ...extra };
}
const FORREST = "A+ (1.-2.-3. række)";

describe("delIBorde", () => {
  it("bruger kun 5 ved et bord, når det sparer et bord", () => {
    expect(delIBorde(4)).toEqual([4]);
    expect(delIBorde(5)).toEqual([5]);
    expect(delIBorde(6)).toEqual([4, 2]);
    expect(delIBorde(7)).toEqual([4, 3]);
    expect(delIBorde(8)).toEqual([4, 4]);
    expect(delIBorde(9)).toEqual([5, 4]);
    expect(delIBorde(10)).toEqual([5, 5]);
    expect(delIBorde(11)).toEqual([4, 4, 3]);
    expect(delIBorde(13)).toEqual([5, 4, 4]);
    expect(delIBorde(17)).toEqual([5, 4, 4, 4]);
  });
  it("lader aldrig én fra et selskab sidde alene og går aldrig over 5", () => {
    for (let n = 2; n <= 60; n++) {
      const d = delIBorde(n);
      expect(d.reduce((a, x) => a + x, 0)).toBe(n);
      expect(Math.min(...d), String(n)).toBeGreaterThan(1);
      expect(Math.max(...d)).toBeLessThanOrEqual(5);
    }
  });
  it("giver tom liste ved 0", () => {
    expect(delIBorde(0)).toEqual([]);
  });
});

describe("lavBordforslag", () => {
  it("sætter aldrig mere end 4 ved et bord med flere selskaber", () => {
    const f = lavBordforslag([[FORREST, [b("a", 4), b("b", 3), b("c", 2), b("d", 1), b("e", 6)]]]);
    for (const bord of f) {
      expect(bord.pladser.reduce((s, p) => s + p.antal, 0)).toBeLessThanOrEqual(MAKS_PR_BORD);
    }
    const total = f.flatMap((x) => x.pladser).reduce((s, p) => s + p.antal, 0);
    expect(total).toBe(16);
  });

  it("deler et selskab på 7 som 4+3 ved borde ved siden af hinanden i samme række", () => {
    const f = lavBordforslag([[FORREST, [b("syv", 7)]]]);
    expect(f.map((x) => x.pladser[0].antal)).toEqual([4, 3]);
    const [t1, t2] = f.map((x) => getTable(x.table!)!);
    expect(t1.row).toBe(t2.row);
    expect(Math.abs(t1.position - t2.position)).toBe(1);
  });

  it("deler et selskab på 6 som 4+2 ved borde ved siden af hinanden i samme række", () => {
    const f = lavBordforslag([[FORREST, [b("seks", 6)]]]);
    expect(f.map((x) => x.pladser[0].antal)).toEqual([4, 2]);
    const [t1, t2] = f.map((x) => getTable(x.table!)!);
    expect(t1.row).toBe(t2.row);
    expect(Math.abs(t1.position - t2.position)).toBe(1);
    expect(bordTekstPrBooking(f).get("seks")).toBe(`${t1.number}(4)+${t2.number}(2)`);
  });

  it("bruger salens rigtige bordnumre i kategoriens rækker", () => {
    const f = lavBordforslag([
      [FORREST, [b("x", 2)]],
      ["A+ (4.-5.-6. række)", [b("y", 2)]],
      ["A (7.-8.-9. række)", [b("z", 2)]],
      ["B (10. række)", [b("w", 2)]],
    ]);
    const rows = f.map((x) => getTable(x.table!)!);
    expect(rows[0].row).toBeLessThanOrEqual(3);
    expect(rows[1].row).toBeGreaterThanOrEqual(4);
    expect(rows[1].row).toBeLessThanOrEqual(6);
    expect(rows[2].category).toBe("A");
    expect(rows[3].category).toBe("B");
  });

  it("sætter selskaber, der matcher, ved samme bord", () => {
    const f = lavBordforslag([[FORREST, [
      b("a", 2, { wantsMatching: true, ageGroup: "60+" }),
      b("b", 2, { wantsMatching: true, ageGroup: "30-45" }),
      b("c", 2, { wantsMatching: true, ageGroup: "60+" }),
    ]]]);
    const tekst = bordTekstPrBooking(f);
    expect(tekst.get("a")).toBe(tekst.get("c"));
  });

  it("laver ekstra borde i stedet for at fejle, når salen er fuld", () => {
    const mange = Array.from({ length: 50 }, (_, i) => b(`g${i}`, 4));
    const f = lavBordforslag([[FORREST, mange]]);
    expect(f.length).toBe(50);
    expect(f.filter((x) => x.table === null).length).toBe(6);
    expect(new Set(f.filter((x) => x.table !== null).map((x) => x.table)).size).toBe(44);
  });

  it("sætter andre ved det sidste bord i et stort selskab, når der er plads", () => {
    const f = lavBordforslag([[FORREST, [b("seks", 6), b("par", 2), b("fire", 4)]]]);
    const rest = f.find((x) => x.pladser.some((p) => p.row.id === "seks" && p.antal === 2))!;
    expect(rest.pladser.map((p) => p.row.id).sort()).toEqual(["par", "seks"]);
  });

  it("lukker begge borde for andre, når et selskab er på 9", () => {
    const f = lavBordforslag([[FORREST, [b("ni", 9), b("en", 1), b("par", 2)]]]);
    const ni = f.filter((x) => x.pladser.some((p) => p.row.id === "ni"));
    expect(ni.map((x) => x.pladser.map((p) => p.antal))).toEqual([[5], [4]]);
  });

  it("sætter en enlig ved et bord med plads frem for alene", () => {
    const f = lavBordforslag([[FORREST, [b("syv", 7), b("en", 1)]]]);
    expect(f).toHaveLength(2);
    expect(f[1].pladser.map((p) => p.row.id)).toEqual(["syv", "en"]);
  });

  it("sætter enlige sammen ved et bord med et par", () => {
    const f = lavBordforslag([[FORREST, [b("e1", 1), b("e2", 1), b("par", 2), b("tre", 3)]]]);
    const tekst = bordTekstPrBooking(f);
    expect(tekst.get("e1")).toBe(tekst.get("par"));
    expect(tekst.get("e2")).toBe(tekst.get("par"));
    expect(tekst.get("tre")).not.toBe(tekst.get("par"));
  });

  it("sætter enlige ved et bord med et selskab på 3, når der ikke er et par", () => {
    const f = lavBordforslag([[FORREST, [b("e1", 1), b("tre", 3), b("fire", 4)]]]);
    const tekst = bordTekstPrBooking(f);
    expect(tekst.get("e1")).toBe(tekst.get("tre"));
  });

  it("deler mange enlige ud på flere par og fylder aldrig over 4", () => {
    const enlige = Array.from({ length: 4 }, (_, i) => b(`e${i}`, 1));
    const f = lavBordforslag([[FORREST, [...enlige, b("p1", 2), b("p2", 2)]]]);
    for (const bord of f) {
      expect(bord.pladser.reduce((s, p) => s + p.antal, 0)).toBeLessThanOrEqual(MAKS_PR_BORD);
    }
    const tekst = bordTekstPrBooking(f);
    const vedPar = enlige.filter((e) => [tekst.get("p1"), tekst.get("p2")].includes(tekst.get(e.id)));
    expect(vedPar.length).toBe(4);
  });

  it("sætter enlige sammen, når der hverken er par eller selskaber på 3", () => {
    const f = lavBordforslag([[FORREST, [b("e1", 1), b("e2", 1), b("fire", 4)]]]);
    const tekst = bordTekstPrBooking(f);
    expect(tekst.get("e1")).toBe(tekst.get("e2"));
  });
});

describe("lavBordforslag med manuelle placeringer", () => {
  it("rører ikke de faste og bruger ikke et fuldt manuelt bord", () => {
    const fast = b("fast", 5);
    const f = lavBordforslag([[FORREST, [b("a", 4)]]], [{ bord: 11, side: null, antal: 5, row: fast }]);
    const bord11 = f.find((x) => x.table === 11)!;
    expect(bord11.pladser).toEqual([{ row: fast, antal: 5, fast: true, side: null }]);
    const a = f.find((x) => x.pladser.some((p) => p.row.id === "a"))!;
    expect(a.table).not.toBe(11);
    expect(bordTekstPrBooking(f).has("fast")).toBe(false);
  });

  it("sætter et lille selskab ved den ledige side af et manuelt bord", () => {
    const fast = b("fast", 2);
    const f = lavBordforslag([[FORREST, [b("to", 2)]]], [{ bord: 12, side: "H", antal: 2, row: fast }]);
    const bord12 = f.find((x) => x.table === 12)!;
    expect(bord12.pladser.map((p) => p.row.id)).toEqual(["fast", "to"]);
    expect(bordTekstPrBooking(f).get("to")).toBe("12V");
  });

  it("går aldrig over 4 ved et manuelt bord med flere selskaber", () => {
    const fast = b("fast", 3);
    const f = lavBordforslag([[FORREST, [b("tre", 3)]]], [{ bord: 12, side: "H", antal: 3, row: fast }]);
    for (const bord of f) {
      expect(bord.pladser.reduce((s, p) => s + p.antal, 0)).toBeLessThanOrEqual(MAKS_PR_BORD);
    }
    expect(bordTekstPrBooking(f).get("tre")).not.toMatch(/^12/);
  });

  it("lader et manuelt bord over 5 være, som personalet har sat det", () => {
    const fast = b("fast", 6);
    const f = lavBordforslag([[FORREST, [b("en", 1)]]], [{ bord: 11, side: null, antal: 6, row: fast }]);
    expect(f.find((x) => x.table === 11)!.pladser).toHaveLength(1);
  });

  it("vælger det manuelle bord, hvor matchsvarene passer bedst", () => {
    const ung = b("ung", 2, { wantsMatching: true, ageGroup: "20-30", location: "Odense" });
    const gammel = b("gammel", 2, { wantsMatching: true, ageGroup: "60+", location: "Aalborg" });
    const ny = b("ny", 2, { wantsMatching: true, ageGroup: "60+", location: "Aalborg" });
    const f = lavBordforslag(
      [[FORREST, [ny]]],
      [
        { bord: 11, side: "H", antal: 2, row: ung },
        { bord: 12, side: "H", antal: 2, row: gammel },
      ]
    );
    expect(bordTekstPrBooking(f).get("ny")).toBe("12V");
  });

  it("bruger ikke et manuelt bord i en anden del af salen", () => {
    const fast = b("fast", 2);
    const f = lavBordforslag([["B", [b("to", 2)]]], [{ bord: 11, side: "H", antal: 2, row: fast }]);
    expect(bordTekstPrBooking(f).get("to")).not.toMatch(/^11/);
  });

  it("uden manuelle placeringer er forslaget som før", () => {
    const rows = [b("a", 4), b("b", 3), b("c", 2), b("d", 1), b("e", 6)];
    expect(lavBordforslag([[FORREST, rows]], [])).toEqual(lavBordforslag([[FORREST, rows]]));
  });
});

describe("lavBordforslag med samlede selskaber", () => {
  const s = (id: string, n: number, selskab: string | null) => b(id, n, { selskab });
  it("sætter 4 og en senere købt ekstrabillet ved samme bord som 5", () => {
    const f = lavBordforslag([[FORREST, [s("a", 4, "a"), b("x", 2), s("ekstra", 1, "a")]]]);
    const t = bordTekstPrBooking(f);
    expect(t.get("ekstra")).toBe(t.get("a"));
    expect(f.find((x) => x.pladser.some((p) => p.row.id === "a"))!.pladser.map((p) => p.antal)).toEqual([4, 1]);
  });
  it("deler et selskab af to reservationer over 5+4 og mister ingen", () => {
    const f = lavBordforslag([[FORREST, [s("a", 7, "a"), s("c", 2, "a")]]]);
    expect(f.map((x) => x.pladser.reduce((n, p) => n + p.antal, 0))).toEqual([5, 4]);
    const t = bordTekstPrBooking(f);
    expect(t.get("a")).toMatch(/^\d+\(5\)\+\d+\(2\)$/);
    expect(t.get("c")).toMatch(/^\d+$/);
  });
  it("samler ikke på tværs af priskategorier", () => {
    const f = lavBordforslag([[FORREST, [s("a", 2, "a")]], ["B (10. række)", [s("c", 2, "a")]]]);
    const t = bordTekstPrBooking(f);
    expect(getTable(Number(t.get("a")))!.row).toBeLessThanOrEqual(3);
    expect(getTable(Number(t.get("c")))!.category).toBe("B");
  });
  it("sætter den ekstra ved det bord, selskabet er placeret ved i hånden", () => {
    const f = lavBordforslag([[FORREST, [s("ekstra", 1, "a")]]], [{ bord: 14, side: null, antal: 4, row: s("a", 4, "a") }]);
    expect(bordTekstPrBooking(f).get("ekstra")).toBe("14");
  });
  it("vælger nabobordet, når der ikke er plads ved selskabets eget bord", () => {
    const f = lavBordforslag([[FORREST, [b("andre", 4), s("ekstra", 2, "a")]]], [{ bord: 24, side: null, antal: 4, row: s("a", 4, "a") }]);
    expect(["23", "25"]).toContain(bordTekstPrBooking(f).get("ekstra"));
  });
  it("sætter ikke en femte ved, når der også sidder andre ved bordet", () => {
    const f = lavBordforslag([[FORREST, [s("ekstra", 1, "a")]]], [
      { bord: 14, side: "H", antal: 2, row: s("a", 2, "a") },
      { bord: 14, side: "V", antal: 2, row: b("andre", 2) },
    ]);
    expect(bordTekstPrBooking(f).get("ekstra")).not.toMatch(/^14/);
  });
  it("holder reglerne i mange tilfældige aftener", () => {
    let frø = 11;
    const rnd = () => ((frø = (frø * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const rows = Array.from({ length: 5 + Math.floor(rnd() * 60) }, (_, n) =>
        s(`r${n}`, 1 + Math.floor(rnd() * 9), rnd() < 0.3 ? `g${Math.floor(rnd() * 5)}` : null));
      const f = lavBordforslag([[FORREST, rows]]);
      const placeret = new Map<string, number>();
      for (const bord of f) {
        const iAlt = bord.pladser.reduce((n, p) => n + p.antal, 0);
        const hvem = new Set(bord.pladser.map((p) => p.row.selskab || p.row.id));
        expect(iAlt).toBeLessThanOrEqual(hvem.size === 1 ? 5 : 4);
        for (const p of bord.pladser) placeret.set(p.row.id, (placeret.get(p.row.id) ?? 0) + p.antal);
      }
      for (const r of rows) expect(placeret.get(r.id)).toBe(r.ticketCount);
    }
  });
});
