// Tests for opslag på X.
//
// Det vigtigste, der bevogtes:
//  - kun morgenens story, højst ét opslag om dagen, også hvis cron kører igen
//  - X kaldes kun, når X_TILSTAND=live OG storyen selv er live
//  - i kladde gemmes teksten i loggen, og X kaldes ikke
//  - en fejl hos X påvirker aldrig Facebook og Instagram, og prøves ikke igen
//  - adgangsnøglen fornyes, når den er ved at udløbe, og den nye gemmes
//  - kun den rigtige konto kan bruges, og nøgler står aldrig i fejlbeskeder

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type Queryable } from "@/lib/db";
import { hentLog } from "./log";
import { koerStories, laesIndstillinger, type KoerselDeps } from "./koersel";
import type { StoryIndhold } from "./plan";
import {
  bytKode,
  gemForbindelse,
  godkendelsesUrl,
  gyldigAdgang,
  hentForbindelse,
  laesXIndstillinger,
  nyPkce,
  opretX,
  xTekst,
  XFejl,
  type XIndstillinger,
} from "./x";

let db: Queryable;

beforeAll(async () => {
  const pg = new PGlite();
  db = { query: (t, p) => pg.query(t, p as never[]) as never };
  await applyMigrations(db);
});

beforeEach(async () => {
  await db.query("DELETE FROM story_log");
  await db.query("DELETE FROM x_forbindelse");
});

const IND: XIndstillinger = { tilstand: "live", clientId: "klient", clientSecret: "hemmelig", konto: "BakkensHvile" };

function svar(status: number, data: unknown) {
  return {
    ok: status < 400,
    status,
    json: async () => data,
    arrayBuffer: async () => new TextEncoder().encode("jpeg").buffer,
  } as unknown as Response;
}

function story(over: Partial<StoryIndhold> = {}): StoryIndhold {
  return {
    type: "nedtaelling", slot: "morgen", dato: "2026-12-07", foto: "facade.jpg",
    overlinje: "150 ÅR · 1877–2027", hoved: ["Om 154 dage"], underlinje: "begynder jubilæumssæsonen", bund: "bakkenshvile.dk",
    ...over,
  };
}

describe("xTekst", () => {
  it("skriver nedtællingen til jubilæet uden link og uden lange tankestreger", () => {
    const t = xTekst(story());
    expect(t).toBe("Om 154 dage begynder jubilæumssæsonen i Bakkens Hvile. 150 år med bakkesangerinderne, 1877–2027.");
    expect(t).not.toMatch(/https?:|—/);
  });

  it("skriver en almindelig nedtælling og 'i aften'", () => {
    expect(xTekst(story({ overlinje: "SIDEN 1877", hoved: ["I morgen"] }))).toBe("I morgen åbner Bakkens Hvile igen.");
    expect(xTekst(story({ type: "i-aften", hoved: ["I aften", "kl. 20.00"] }))).toBe("I aften kl. 20.00 i Bakkens Hvile. Velkommen.");
  });

  it("lægger ikke andre typer på X", () => {
    expect(xTekst(story({ type: "gavekort" }))).toBeNull();
    expect(xTekst(story({ type: "pladser" }))).toBeNull();
  });
});

describe("indstillinger og PKCE", () => {
  it("er slået fra som standard, og en tastefejl giver fra", () => {
    expect(laesXIndstillinger({}).tilstand).toBe("fra");
    expect(laesXIndstillinger({ X_TILSTAND: "lieve" }).tilstand).toBe("fra");
    expect(laesXIndstillinger({ X_TILSTAND: " Kladde " }).tilstand).toBe("kladde");
    expect(laesXIndstillinger({ X_TILSTAND: "live" }).tilstand).toBe("live");
    expect(laesXIndstillinger({}).konto).toBe("BakkensHvile");
    expect(laesIndstillinger({}).xTilstand).toBe("fra");
  });

  it("bygger en godkendelsesadresse med PKCE og de nødvendige rettigheder", () => {
    const p = nyPkce();
    expect(p.verifier).not.toBe(p.challenge);
    const u = new URL(godkendelsesUrl(IND, "https://bakkenshvile.dk/api/x/svar", p.challenge, p.state));
    expect(u.origin + u.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("scope")).toContain("media.write");
    expect(u.searchParams.get("scope")).toContain("offline.access");
    expect(u.searchParams.get("state")).toBe(p.state);
  });
});

describe("adgang", () => {
  it("bytter koden og finder kontonavnet", async () => {
    const kald: string[] = [];
    const hent = vi.fn(async (url: string) => {
      kald.push(url);
      if (url.endsWith("/oauth2/token")) return svar(200, { access_token: "A1", refresh_token: "R1", expires_in: 7200 });
      return svar(200, { data: { username: "BakkensHvile" } });
    });
    const f = await bytKode(IND, "kode", "verifier", "https://site/api/x/svar", { hent: hent as never, nu: new Date("2026-12-06T12:00:00Z") });
    expect(f).toMatchObject({ konto: "BakkensHvile", adgang: "A1", fornyelse: "R1" });
    expect(f.adgangUdloeber.toISOString()).toBe("2026-12-06T14:00:00.000Z");
    expect(kald).toEqual(["https://api.x.com/2/oauth2/token", "https://api.x.com/2/users/me"]);
  });

  it("bruger den gemte nøgle, mens den er gyldig", async () => {
    await gemForbindelse(db, { konto: "BakkensHvile", adgang: "A1", fornyelse: "R1", adgangUdloeber: new Date("2026-12-06T14:00:00Z") });
    const hent = vi.fn();
    expect(await gyldigAdgang(db, IND, { hent: hent as never, nu: new Date("2026-12-06T12:00:00Z") })).toBe("A1");
    expect(hent).not.toHaveBeenCalled();
  });

  it("fornyer en nøgle, der er ved at udløbe, og gemmer de nye", async () => {
    await gemForbindelse(db, { konto: "BakkensHvile", adgang: "A1", fornyelse: "R1", adgangUdloeber: new Date("2026-12-06T12:01:00Z") });
    const hent = vi.fn(async () => svar(200, { access_token: "A2", refresh_token: "R2", expires_in: 7200 }));
    expect(await gyldigAdgang(db, IND, { hent: hent as never, nu: new Date("2026-12-06T12:00:00Z") })).toBe("A2");
    expect(await hentForbindelse(db)).toMatchObject({ adgang: "A2", fornyelse: "R2" });
  });

  it("afviser, når kontoen ikke er forbundet, eller er en anden konto", async () => {
    await expect(gyldigAdgang(db, IND, { hent: vi.fn() as never })).rejects.toMatchObject({ art: "ikke_forbundet" });
    await gemForbindelse(db, { konto: "mrmesserschmidt", adgang: "A1", fornyelse: "R1", adgangUdloeber: new Date("2099-01-01") });
    await expect(gyldigAdgang(db, IND, { hent: vi.fn() as never })).rejects.toMatchObject({ art: "ikke_forbundet" });
  });

  it("nægter uden appens nøgler", async () => {
    await expect(gyldigAdgang(db, { ...IND, clientSecret: "" })).rejects.toMatchObject({ art: "ikke_opsat" });
  });
});

describe("opslag", () => {
  beforeEach(async () => {
    await gemForbindelse(db, { konto: "BakkensHvile", adgang: "A1", fornyelse: "R1", adgangUdloeber: new Date("2099-01-01") });
  });

  it("henter billedet, lægger det op og laver opslaget med teksten", async () => {
    const kroppe: Record<string, unknown> = {};
    const hent = vi.fn(async (url: string, opt?: RequestInit) => {
      if (url.startsWith("https://site/")) return svar(200, {});
      if (opt?.body) kroppe[url] = JSON.parse(String(opt.body));
      if (url.endsWith("/media/upload")) return svar(200, { data: { id: "m1" } });
      return svar(201, { data: { id: "t1" } });
    });
    const x = opretX(db, IND, { hent: hent as never });
    expect(await x.opslag({ billedUrl: "https://site/b.jpg", tekst: "Hej" })).toEqual({ id: "t1" });
    expect(kroppe["https://api.x.com/2/media/upload"]).toMatchObject({ media_category: "tweet_image" });
    expect(kroppe["https://api.x.com/2/tweets"]).toEqual({ text: "Hej", media: { media_ids: ["m1"] } });
  });

  it("melder en manglende kredit uden at vise nøglen", async () => {
    const hent = vi.fn(async (url: string) => {
      if (url.startsWith("https://site/")) return svar(200, {});
      if (url.endsWith("/media/upload")) return svar(200, { data: { id: "m1" } });
      return svar(402, { title: "Payment Required" });
    });
    const fejl = await opretX(db, IND, { hent: hent as never }).opslag({ billedUrl: "https://site/b.jpg", tekst: "Hej" }).catch((e) => e);
    expect(fejl).toBeInstanceOf(XFejl);
    expect(fejl.art).toBe("kredit");
    expect(fejl.message).not.toContain("A1");
  });
});

describe("kørsel med X", () => {
  const NOEGLE = "EAAhemmelig123";

  function deps(over: Partial<KoerselDeps> = {}, xTilstand: "fra" | "kladde" | "live" = "live"): KoerselDeps {
    return {
      db,
      now: new Date("2026-11-16T07:25:00Z"), // kl. 8.25 dansk tid
      hentShows: async () => [{ date: "2027-05-10", time: "20:00", tilbage: 300, soldOut: false }],
      meta: {
        facebookStory: vi.fn(async () => ({ id: "fb1" })),
        instagramStory: vi.fn(async () => ({ id: "ig1" })),
        instagramUdgiv: vi.fn(async () => ({ id: "ig-story" })),
      },
      indstillinger: {
        tilstand: "live",
        godkendt: ["nedtaelling", "gavekort", "billetter", "pladser", "i-aften"],
        noegle: NOEGLE,
        sideId: "side",
        instagramId: "ig",
        xTilstand,
      },
      billedUrl: (slot, dato) => `https://site/stories/billede/${slot}/${dato}.jpg`,
      x: { opslag: vi.fn(async () => ({ id: "t1" })) },
      ...over,
    };
  }

  const xLinje = async () => (await hentLog(db, 10)).find((l) => l.platform === "x");

  it("lægger morgenens story op på X i live, med teksten i loggen", async () => {
    const d = deps();
    const r = await koerStories(d);
    expect(d.x!.opslag).toHaveBeenCalledWith({
      billedUrl: "https://site/stories/billede/morgen/2026-11-16.jpg",
      tekst: expect.stringContaining("begynder jubilæumssæsonen"),
    });
    expect(r.platforme.find((p) => p.platform === "x")?.status).toBe("lagt");
    expect(await xLinje()).toMatchObject({ status: "lagt", meta_id: "t1" });
  });

  it("lægger højst ét opslag op om dagen, også hvis cron kører igen", async () => {
    const d = deps();
    await koerStories(d);
    await koerStories(d);
    expect(d.x!.opslag).toHaveBeenCalledTimes(1);
  });

  it("lægger ikke eftermiddagens story på X", async () => {
    const d = deps({ now: new Date("2026-11-16T15:25:00Z") });
    await koerStories(d);
    expect(d.x!.opslag).not.toHaveBeenCalled();
    expect(await xLinje()).toBeUndefined();
  });

  it("kalder ikke X i kladde, men gemmer teksten", async () => {
    const d = deps({}, "kladde");
    await koerStories(d);
    expect(d.x!.opslag).not.toHaveBeenCalled();
    expect(await xLinje()).toMatchObject({ status: "kladde", besked: expect.stringContaining("Bakkens Hvile") });
  });

  it("kalder ikke X, når storyen ikke selv er live", async () => {
    const d = deps();
    d.indstillinger.godkendt = [];
    await koerStories(d);
    expect(d.x!.opslag).not.toHaveBeenCalled();
    expect((await xLinje())?.status).toBe("kladde");
  });

  it("gør intet på X, når X er slået fra", async () => {
    const d = deps({}, "fra");
    await koerStories(d);
    expect(d.x!.opslag).not.toHaveBeenCalled();
    expect(await xLinje()).toBeUndefined();
    expect(d.meta.facebookStory).toHaveBeenCalledTimes(1);
  });

  it("en fejl hos X påvirker ikke Facebook og Instagram, og prøves ikke igen", async () => {
    const d = deps({ x: { opslag: vi.fn(async () => { throw new XFejl("X svarede 402", "kredit"); }) } });
    const r = await koerStories(d);
    expect(r.platforme.map((p) => [p.platform, p.status])).toEqual([["facebook", "lagt"], ["instagram", "lagt"], ["x", "fejl"]]);
    await koerStories(d);
    expect(d.x!.opslag).toHaveBeenCalledTimes(1);
    expect(await xLinje()).toMatchObject({ status: "fejl", besked: "X svarede 402" });
  });

  it("en manglende tabel stopper ikke Facebook og Instagram", async () => {
    const brudt: Queryable = {
      query: ((t: string, p?: unknown[]) =>
        JSON.stringify(p ?? []).includes('"x"') && /INSERT INTO story_log/.test(t)
          ? Promise.reject(new Error("violates check constraint"))
          : db.query(t, p as never)) as Queryable["query"],
    };
    const d = deps({ db: brudt });
    const r = await koerStories(d);
    expect(r.platforme.slice(0, 2).map((p) => p.status)).toEqual(["lagt", "lagt"]);
    expect(r.platforme[2]).toMatchObject({ platform: "x", status: "fejl", besked: expect.stringContaining("migration 012") });
  });
});
