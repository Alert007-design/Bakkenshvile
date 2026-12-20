import { describe, it, expect } from "vitest";
import { samlSelskaber, type SelskabBooking } from "./samlet-selskab";

const k = (id: string, email: string, extra: Partial<SelskabBooking> = {}): SelskabBooking => ({
  id, email, bookingNo: `BH-${id.toUpperCase()}`, specialRequests: "", ...extra,
});

describe("samlSelskaber", () => {
  it("samler bookinger med samme mail, uanset store bogstaver og mellemrum", () => {
    const m = samlSelskaber([k("a", "Hanne@Example.dk"), k("b", "x@example.dk"), k("c", " hanne@example.dk ")]);
    expect(m.get("a")).toBe("a");
    expect(m.get("c")).toBe("a");
    expect(m.has("b")).toBe(false);
  });
  it("samler ikke bookinger uden mail", () => {
    expect(samlSelskaber([k("a", ""), k("b", "  ")]).size).toBe(0);
  });
  it("samler ikke på husets egne adresser", () => {
    expect(samlSelskaber([k("a", "dot@bakkenshvile.dk"), k("b", "dot@bakkenshvile.dk")]).size).toBe(0);
  });
  it("samler en ekstrabillet med den reservation, den hører til, trods anden mail", () => {
    const m = samlSelskaber([k("a", "a@x.dk"), k("b", "b@x.dk", { specialRequests: "Ekstrabillet – hører til BH-A – note" })]);
    expect(m.get("a")).toBe(m.get("b"));
    expect(m.size).toBe(2);
  });
  it("samler i kæde og tåler et bookingnummer, der ikke findes", () => {
    const m = samlSelskaber([
      k("a", "a@x.dk"), k("b", "b@x.dk", { specialRequests: "Ekstrabillet – hører til BH-A" }),
      k("c", "b@x.dk"), k("d", "d@x.dk", { specialRequests: "Ekstrabillet – hører til BH-FINDESIKKE" }),
    ]);
    expect(new Set([m.get("a"), m.get("b"), m.get("c")]).size).toBe(1);
    expect(m.has("d")).toBe(false);
  });
});
