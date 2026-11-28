import { describe, it, expect } from "vitest";
import { FIELDS } from "@/lib/airtable";
import type { ShowDate } from "@/lib/events";
import {
  airtableFelter,
  standardVaerdier,
  validerNyForestilling,
  type NyForestilling,
} from "@/lib/forestilling-opret";

function show(over: Partial<ShowDate> = {}): ShowDate {
  return {
    id: "recAAAAAAAAAAAAAA",
    title: "150 års jubilæums show 2027",
    date: "2027-05-14",
    time: "20:00",
    duration: "2 timer 25 minutter",
    notes: "Mulighed for kørestole.",
    priceGroup: "Ordinær",
    soldOut: false,
    kapacitetsjustering: { aplusForrest: null, aplusBagerst: null, a: null, b: null },
    ...over,
  };
}

const SHOWS: ShowDate[] = [
  show({ id: "rec1", title: "Forpremiere — 150 års jubilæums show 2027", date: "2027-05-10", time: "19:30", priceGroup: "Forpremiere 10. maj" }),
  show({ id: "rec2", date: "2027-05-14" }),
  show({ id: "rec3", date: "2027-05-20", priceGroup: "Hverdag" }),
  show({ id: "rec4", date: "2027-05-21" }),
];

const PRISGRUPPER = ["Ordinær", "Hverdag", "Forpremiere 10. maj", "Forpremiere 11. maj"];

const ok: NyForestilling = {
  date: "2027-06-15",
  time: "20:00",
  priceGroup: "Ordinær",
  title: "150 års jubilæums show 2027",
  duration: "2 timer 25 minutter",
  tilSalg: false,
};

const ctx = { idag: "2026-11-28", eksisterende: SHOWS, prisgrupper: PRISGRUPPER };

describe("validering af en ny forestilling", () => {
  it("godtager en gyldig forestilling", () => {
    expect(validerNyForestilling(ok, ctx)).toEqual({ ok: true });
  });

  it("afviser en dato i fortiden og i dag", () => {
    expect(validerNyForestilling({ ...ok, date: "2026-11-01" }, ctx).ok).toBe(false);
    expect(validerNyForestilling({ ...ok, date: "2026-11-28" }, ctx).ok).toBe(false);
  });

  it("afviser en ugyldig dato og et ugyldigt klokkeslæt", () => {
    for (const date of ["", "15-06-2027", "2027-13-01", "2027-02-30"]) {
      expect(validerNyForestilling({ ...ok, date }, ctx).ok, date).toBe(false);
    }
    for (const time of ["", "25:00", "20.00", "8:00x", "20:60"]) {
      expect(validerNyForestilling({ ...ok, time }, ctx).ok, time).toBe(false);
    }
  });

  it("afviser en prisgruppe uden billettyper", () => {
    const r = validerNyForestilling({ ...ok, priceGroup: "Opfundet" }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fejl).toMatch(/prisgruppe/i);
  });

  it("afviser en dublet på samme dato og tid", () => {
    const r = validerNyForestilling({ ...ok, date: "2027-05-14", time: "20:00" }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fejl).toMatch(/findes allerede/i);
  });

  it("tillader to forestillinger samme dag på forskellige tidspunkter", () => {
    expect(validerNyForestilling({ ...ok, date: "2027-05-14", time: "15:00" }, ctx)).toEqual({ ok: true });
  });

  it("kræver titel og varighed og holder dem korte", () => {
    expect(validerNyForestilling({ ...ok, title: "  " }, ctx).ok).toBe(false);
    expect(validerNyForestilling({ ...ok, duration: "" }, ctx).ok).toBe(false);
    expect(validerNyForestilling({ ...ok, title: "x".repeat(121) }, ctx).ok).toBe(false);
  });
});

describe("forudfyldte værdier", () => {
  it("bruger det mest brugte klokkeslæt og en almindelig aftens titel og varighed", () => {
    const v = standardVaerdier(SHOWS, "Ordinær");
    expect(v.time).toBe("20:00");
    expect(v.title).toBe("150 års jubilæums show 2027");
    expect(v.duration).toBe("2 timer 25 minutter");
    expect(v.notes).toBe("Mulighed for kørestole.");
  });

  it("låner aldrig titlen fra en premiere eller forpremiere", () => {
    const v = standardVaerdier(SHOWS, "Forpremiere 10. maj");
    expect(v.title).not.toMatch(/premiere/i);
  });

  it("tåler en tom spilleplan", () => {
    const v = standardVaerdier([], "Ordinær");
    expect(v.time).toBe("20:00");
    expect(v.title.length).toBeGreaterThan(0);
  });
});

describe("rækken i Airtable", () => {
  it("lukket arrangement gemmes som udsolgt", () => {
    const f = airtableFelter({ ...ok, tilSalg: false }, "Kørestole.");
    expect(f[FIELDS.event.soldOut]).toBe(true);
    expect(f[FIELDS.event.date]).toBe("2027-06-15");
    expect(f[FIELDS.event.time]).toBe("20:00");
    expect(f[FIELDS.event.priceGroup]).toBe("Ordinær");
    expect(f[FIELDS.event.notes]).toBe("Kørestole.");
  });

  it("til salg gemmes ikke som udsolgt", () => {
    expect(airtableFelter({ ...ok, tilSalg: true }, "")[FIELDS.event.soldOut]).toBe(false);
  });

  it("trimmer titel og varighed", () => {
    const f = airtableFelter({ ...ok, title: "  Show  ", duration: " 2 timer " }, "");
    expect(f[FIELDS.event.title]).toBe("Show");
    expect(f[FIELDS.event.duration]).toBe("2 timer");
  });
});
