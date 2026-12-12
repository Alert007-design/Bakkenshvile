import { createHash } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { cookieVaerdi, laesValg, SAMTYKKE_COOKIE } from "./samtykke";
import { sporingFraFelt, sporingFraRequest, sporingTilFelt } from "./sporing";
import { byggKoeb, koebEventId, sendKoeb } from "./capi";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

afterEach(() => {
  for (const k of ["META_PIXEL_ID", "META_CAPI_TOKEN", "META_API_VERSION", "META_TEST_EVENT_CODE"]) delete process.env[k];
});

function saetMeta() {
  process.env.META_PIXEL_ID = "1756737601573953";
  process.env.META_CAPI_TOKEN = "hemmeligtoken";
}

const headers = (cookie: string, ua = "Mozilla/5.0 test") => new Headers({ cookie, "user-agent": ua, referer: "https://bakkenshvile.dk/book" });

describe("samtykke-cookien", () => {
  it("læser ja og nej og ignorerer alt andet", () => {
    expect(laesValg(`a=1; ${SAMTYKKE_COOKIE}=ja; b=2`)).toBe("ja");
    expect(laesValg(`${SAMTYKKE_COOKIE}=nej`)).toBe("nej");
    expect(laesValg(`${SAMTYKKE_COOKIE}=maaske`)).toBeNull();
    expect(laesValg("")).toBeNull();
    expect(laesValg(null)).toBeNull();
  });

  it("finder en cookie, også når der er mellemrum og = i værdien", () => {
    expect(cookieVaerdi("_fbp=fb.1.123.456;  _fbc=fb.1.1.Ab=c", "_fbc")).toBe("fb.1.1.Ab=c");
  });
});

describe("sporing på bookingen", () => {
  it("gemmes kun, når gæsten har sagt ja", () => {
    expect(sporingFraRequest(headers(`${SAMTYKKE_COOKIE}=nej; _fbp=fb.1.1.2`))).toBeNull();
    expect(sporingFraRequest(headers("_fbp=fb.1.1.2"))).toBeNull();
    const s = sporingFraRequest(headers(`${SAMTYKKE_COOKIE}=ja; _fbp=fb.1.1.2; _fbc=fb.1.3.abc`), new Date("2026-12-12T12:00:00Z"))!;
    expect(s).toEqual({ v: 1, fbp: "fb.1.1.2", fbc: "fb.1.3.abc", ua: "Mozilla/5.0 test", url: "https://bakkenshvile.dk/book", tid: "2026-12-12T12:00:00.000Z" });
  });

  it("kan skrives til feltet og læses igen; tomt eller ødelagt felt giver null", () => {
    const s = sporingFraRequest(headers(`${SAMTYKKE_COOKIE}=ja`))!;
    expect(sporingFraFelt(sporingTilFelt(s))).toEqual(s);
    expect(sporingFraFelt("")).toBeNull();
    expect(sporingFraFelt(undefined)).toBeNull();
    expect(sporingFraFelt("ikke json")).toBeNull();
  });
});

describe("køb til Conversions API", () => {
  const sporing = { v: 1 as const, fbp: "fb.1.1.2", ua: "Mozilla/5.0 test", url: "https://bakkenshvile.dk/book", tid: "2026-12-12T12:00:00.000Z" };

  it("bygger Purchase med event_id, beløb i DKK og hashet e-mail", () => {
    const p = byggKoeb({ orderCode: "1234567890123456", beloebKr: 858, email: " Gaest@Eksempel.DK ", sporing, nu: new Date("2026-12-12T12:05:00Z") });
    const e = p.data[0];
    expect(e.event_name).toBe("Purchase");
    expect(e.event_id).toBe(koebEventId("1234567890123456"));
    expect(e.event_id).toBe("billet-1234567890123456");
    expect(e.event_time).toBe(Math.floor(new Date("2026-12-12T12:05:00Z").getTime() / 1000));
    expect(e.action_source).toBe("website");
    expect(e.event_source_url).toBe("https://bakkenshvile.dk/book");
    expect(e.custom_data).toEqual({ currency: "DKK", value: 858, order_id: "1234567890123456" });
    expect(e.user_data.em).toEqual([sha("gaest@eksempel.dk")]);
    expect(e.user_data.fbp).toBe("fb.1.1.2");
    expect(e.user_data.client_user_agent).toBe("Mozilla/5.0 test");
    expect(JSON.stringify(p)).not.toContain("gaest@eksempel.dk");
  });

  it("uden e-mail sendes em ikke", () => {
    const p = byggKoeb({ orderCode: "1", beloebKr: 100, email: null, sporing, nu: new Date() });
    expect(p.data[0].user_data.em).toBeUndefined();
  });

  it("sender til Graph API med token, og testkoden sendes med, når den er sat", async () => {
    saetMeta();
    process.env.META_TEST_EVENT_CODE = "TEST123";
    const kald: { url: string; body: Record<string, unknown> }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      kald.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({ events_received: 1 });
    }) as unknown as typeof fetch;
    expect(await sendKoeb({ orderCode: "42", beloebKr: 100, email: "a@b.dk", sporing }, f)).toBe("sendt");
    expect(kald[0].url).toBe("https://graph.facebook.com/v27.0/1756737601573953/events?access_token=hemmeligtoken");
    expect(kald[0].body.test_event_code).toBe("TEST123");
  });

  it("sender intet uden samtykke eller uden token", async () => {
    const f = (async () => {
      throw new Error("må ikke kaldes");
    }) as unknown as typeof fetch;
    saetMeta();
    expect(await sendKoeb({ orderCode: "1", beloebKr: 1, email: null, sporing: null }, f)).toBe("intet_samtykke");
    delete process.env.META_CAPI_TOKEN;
    expect(await sendKoeb({ orderCode: "1", beloebKr: 1, email: null, sporing }, f)).toBe("slaaet_fra");
  });

  it("en fejl hos Meta kaster aldrig, og token og e-mail står ikke i loggen", async () => {
    saetMeta();
    const log: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => log.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    try {
      const f = (async () => new Response('{"error":{"message":"x"}}', { status: 400 })) as unknown as typeof fetch;
      expect(await sendKoeb({ orderCode: "1", beloebKr: 1, email: "a@b.dk", sporing }, f)).toBe("fejlet");
      const g = (async () => {
        throw new Error("netværk");
      }) as unknown as typeof fetch;
      expect(await sendKoeb({ orderCode: "1", beloebKr: 1, email: "a@b.dk", sporing }, g)).toBe("fejlet");
    } finally {
      console.error = orig;
    }
    expect(log.join("\n")).not.toContain("hemmeligtoken");
    expect(log.join("\n")).not.toContain("a@b.dk");
  });
});

describe("efter bekræftet betaling", () => {
  const betaling = { flow: "billet" as const, bookingId: "rec1", paymentRef: "999", expectedTotalOre: 85800, customerEmail: "a@b.dk" };

  it("melder billetkøb med beløbet i kroner og sporingen fra bookingen", async () => {
    saetMeta();
    const { meldKoebTilMeta } = await import("./koeb");
    const sendt: unknown[] = [];
    const felt = JSON.stringify({ v: 1, tid: "2026-12-12T12:00:00.000Z", ua: "x" });
    const u = await meldKoebTilMeta(betaling, async () => felt, (async (k: unknown) => {
      sendt.push(k);
      return "sendt";
    }) as never);
    expect(u).toBe("sendt");
    expect(sendt[0]).toMatchObject({ orderCode: "999", beloebKr: 858, email: "a@b.dk", sporing: { ua: "x" } });
  });

  it("genbestilling og prisforskel meldes ikke", async () => {
    saetMeta();
    const { meldKoebTilMeta } = await import("./koeb");
    expect(await meldKoebTilMeta({ ...betaling, flow: "genbestil" }, async () => "")).toBe("ikke_billet");
  });

  it("uden pixel-id læses bookingen slet ikke", async () => {
    const { meldKoebTilMeta } = await import("./koeb");
    const u = await meldKoebTilMeta(betaling, async () => {
      throw new Error("må ikke kaldes");
    });
    expect(u).toBe("slaaet_fra");
  });

  it("kan bookingen ikke læses, kaster det ikke", async () => {
    saetMeta();
    const { meldKoebTilMeta } = await import("./koeb");
    const orig = console.error;
    console.error = () => {};
    try {
      expect(await meldKoebTilMeta(betaling, async () => {
        throw new Error("airtable nede");
      })).toBe("fejlet");
    } finally {
      console.error = orig;
    }
  });
});
