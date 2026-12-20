"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  lavBordforslag,
  bordTekstPrBooking,
  delIBorde,
  MAKS_PR_BORD,
  MAKS_SAMME_SELSKAB,
  selskabsNoegle,
  type BordIForslag,
  type FastPlads,
} from "@/lib/bordforslag";
import {
  belaegning,
  ekstraBorde,
  erManuel,
  fordelPaaBorde,
  kanSaettesSomEkstra,
  kontrollerManuel,
  laesPlacering,
  lavEkstraplads,
  maksVed,
  manglerPlads,
  sideNavn,
  skrivManuel,
  visPlacering,
  type Side,
} from "@/lib/bordplacering";
import {
  delPaaKategorier,
  kundeBemaerkning,
  manglerBetaling,
  kategoriTekst,
  sorterEfterBestilt,
  UKENDT_KATEGORI,
} from "@/lib/gaesteliste";
import { TABLES } from "@/lib/tables";
import { SELSKAB_STATUS } from "@/lib/selskab-konstanter";

type Show = { id: string; title: string; date: string; time: string };

type Row = {
  id: string;
  bookingNo: string;
  ticketCount: number;
  status: string;
  tableNumber: string;
  wantsMatching: boolean;
  ageGroup: string;
  location: string;
  interests: string;
  drinkPreference: string;
  note: string;
  customerName: string;
  customerPhone: string;
  // Nedbrydning af billetter pr. kategori, fx "A+ x2, B x1".
  ticketBreakdown: string;
  /** Aftenens faste gæstenummer; null for forladte kurve m.m. */
  gaestenummer: number | null;
  /** Bestillingstidspunkt (ISO). */
  bestilt: string;
  /** Feltet "Særlige ønsker" som det står i Airtable. */
  specialRequests: string;
  /** Forudbestilte drikkevarer, fx "Øl x2, Husets vin x1". */
  addons: string;
  /** Feltet "Betalt i alt"; null hvis tomt. */
  totalPaid: number | null;
  /** Fælles id for reservationer fra samme selskab (samme mail); ellers null. */
  selskab: string | null;
};

/**
 * Én linje i en kategori. En booking med billetter i flere kategorier står
 * én gang i hver, med det antal, der hører til kategorien.
 */
type Linje = Row & { antalIKategori: number };

// Salens rækker forfra og bagud, med bordene i rækkefølge (lib/tables.ts).
const SALENS_RAEKKER: number[][] = Array.from(
  new Set(TABLES.map((t) => t.row))
).map((r) =>
  TABLES.filter((t) => t.row === r)
    .sort((a, b) => a.position - b.position)
    .map((t) => t.number)
);

function nummerTekst(r: Row): string {
  if (r.gaestenummer === null) return "–";
  return `${r.gaestenummer}${kundeBemaerkning(r.specialRequests) ? "*" : ""}`;
}

/** Beløb, en booking fra det gamle system mangler at betale; null hvis intet. */
function mangler(r: Row): number | null {
  return manglerBetaling(r.specialRequests, r.totalPaid);
}

const KRONER = new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK", maximumFractionDigits: 2 });

const manglerMaerke: React.CSSProperties = {
  marginLeft: 6,
  fontSize: 11,
  background: "#b3261e",
  color: "#fff",
  padding: "1px 6px",
  borderRadius: 10,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

function harDrikkevarer(r: Row): boolean {
  return r.addons.trim().length > 0;
}

const drikMaerke: React.CSSProperties = {
  marginLeft: 6,
  fontSize: 11,
  background: "#0d3b2e",
  color: "#fff",
  padding: "1px 6px",
  borderRadius: 10,
  fontWeight: 600,
  whiteSpace: "nowrap",
};

// En booking er en fribillet, hvis bookingnummeret har fribillet-præfikset
// (sat af /api/admin/comp).
function isComp(bookingNo: string): boolean {
  return bookingNo.startsWith("BH-FRI-");
}

/** Én linje i redigeringen af en manuel placering. */
type UdkastLinje = { bord: number | null; side: Side | null; antal: number };

const PLACERING_KNAP: React.CSSProperties = {
  padding: "4px 10px",
  fontSize: 12,
  background: "#eee",
  color: "#1a1a16",
  border: "1px solid #ccc",
  borderRadius: 3,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

/** Startforslag til redigeringen: den nuværende placering eller bordreglens deling. */
function startUdkast(r: Row): UdkastLinje[] {
  const nu = fordelPaaBorde(r.tableNumber, r.ticketCount);
  if (nu.length > 0) return nu.map((d) => ({ bord: d.bord, side: d.side, antal: d.antal }));
  const dele = delIBorde(r.ticketCount);
  return (dele.length > 0 ? dele : [1]).map((antal) => ({ bord: null, side: null, antal }));
}

export default function AdminClient({
  shows,
  csrf,
  categoryOrder,
  initialShowId,
}: {
  shows: Show[];
  csrf: string;
  categoryOrder: string[];
  /** Aften valgt via ?show= (fx fra Salgsstatus). */
  initialShowId?: string;
}) {
  const [showId, setShowId] = useState(
    initialShowId && shows.some((s) => s.id === initialShowId) ? initialShowId : shows[0]?.id ?? ""
  );
  const [rows, setRows] = useState<Row[]>([]);
  const [ikkeBetalte, setIkkeBetalte] = useState<Row[]>([]);
  const [tilbage, setTilbage] = useState<Record<string, number> | null>(null);
  const [nummerFejl, setNummerFejl] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<BordIForslag<Linje>[] | null>(null);
  const [applying, setApplying] = useState(false);
  // Manuel placering: hvilken booking (og i hvilken kategori) der redigeres.
  const [redigerer, setRedigerer] = useState<{ id: string; kategori: string } | null>(null);
  const [udkast, setUdkast] = useState<UdkastLinje[]>([]);
  const [gemmerPlacering, setGemmerPlacering] = useState(false);
  const [placeringFejl, setPlaceringFejl] = useState("");
  // Ekstraplads: samme slags valg, men kun borde med 4.
  const [ekstraFor, setEkstraFor] = useState<{ id: string; kategori: string } | null>(null);
  // Status pr. booking for "gensend billet"-knappen.
  const [resend, setResend] = useState<Record<string, "sending" | "sent" | "error">>({});

  useEffect(() => {
    if (!showId) return;
    setLoading(true);
    setSuggestion(null);
    fetch(`/api/admin/bookings?showId=${encodeURIComponent(showId)}`)
      .then((r) => r.json())
      .then((data) => {
        setRows(data.rows || []);
        setIkkeBetalte(data.ikkeBetalte || []);
        setTilbage(data.tilbage ?? null);
        setNummerFejl(Boolean(data.nummerFejl));
      })
      .finally(() => setLoading(false));
  }, [showId]);

  async function saveTable(bookingId: string, tableNumber: string): Promise<string | null> {
    try {
      const res = await fetch(`/api/admin/bookings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ bookingId, tableNumber }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return data.error || "Placeringen kunne ikke gemmes.";
      }
    } catch {
      return "Placeringen kunne ikke gemmes. Tjek forbindelsen og prøv igen.";
    }
    setRows((prev) =>
      prev.map((r) => (r.id === bookingId ? { ...r, tableNumber } : r))
    );
    return null;
  }

  function aabnPlacering(r: Row, kategori: string) {
    setEkstraFor(null);
    setRedigerer({ id: r.id, kategori });
    setUdkast(startUdkast(r));
    setPlaceringFejl("");
  }

  async function gemPlacering(r: Row, tekst: string) {
    setGemmerPlacering(true);
    setPlaceringFejl("");
    const fejl = await saveTable(r.id, tekst);
    setGemmerPlacering(false);
    if (fejl) {
      setPlaceringFejl(fejl);
      return;
    }
    setRedigerer(null);
  }

  // Sætter én ekstra ved et bord med 4. De andre ved bordet låses først, så en
  // afbrudt gemning aldrig efterlader den ekstra ved et bord, der ikke er låst.
  async function gemEkstra(r: Row, bord: number) {
    setGemmerPlacering(true);
    setPlaceringFejl("");
    try {
      for (const [id, tekst] of Array.from(lavEkstraplads(rows, r.id, bord).entries())) {
        const fejl = await saveTable(id, tekst);
        if (fejl) {
          setPlaceringFejl(`${fejl} Den ekstra gæst er ikke sat ved bordet.`);
          return;
        }
      }
      setSuggestion(null);
      setEkstraFor(null);
    } catch (err) {
      setPlaceringFejl(err instanceof Error ? err.message : "Placeringen kunne ikke gemmes.");
    } finally {
      setGemmerPlacering(false);
    }
  }

  // Gensender billet-mailen til bookingens kunde (henter email + linjer
  // serverside). Nyttigt hvis gæsten har mistet mailen, eller efter en fribillet.
  async function resendTicket(bookingId: string) {
    setResend((p) => ({ ...p, [bookingId]: "sending" }));
    try {
      const res = await fetch(`/api/admin/resend-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ bookingId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResend((p) => ({ ...p, [bookingId]: "error" }));
        alert(data.error || "Kunne ikke gensende billetten.");
        return;
      }
      setResend((p) => ({ ...p, [bookingId]: "sent" }));
    } catch {
      setResend((p) => ({ ...p, [bookingId]: "error" }));
      alert("Kunne ikke gensende billetten.");
    }
  }

  // Printvenlig plan: ét afsnit pr. bord og side. En booking, der er delt på
  // flere borde, står ved hvert bord med det antal, der sidder dér.
  const byTable = useMemo(() => {
    type Gaest = Row & { antalHer: number };
    const map = new Map<string, { sort: number; gaester: Gaest[] }>();
    const tilfoej = (key: string, sort: number, g: Gaest) => {
      if (!map.has(key)) map.set(key, { sort, gaester: [] });
      map.get(key)!.gaester.push(g);
    };
    for (const r of rows) {
      const p = laesPlacering(r.tableNumber);
      if (p.ulaeselig) {
        tilfoej(p.raa, 10_000, { ...r, antalHer: r.ticketCount });
        continue;
      }
      const dele = fordelPaaBorde(r.tableNumber, r.ticketCount);
      if (dele.length === 0) {
        tilfoej("Ikke tildelt", 20_000, { ...r, antalHer: r.ticketCount });
        continue;
      }
      for (const d of dele) {
        const sideTal = d.side === "H" ? 1 : d.side === "V" ? 2 : 0;
        tilfoej(
          `Bord ${d.bord}${d.side ? ` ${sideNavn(d.side)}` : ""}`,
          d.bord * 10 + sideTal,
          { ...r, antalHer: d.antal }
        );
      }
    }
    return Array.from(map.entries())
      .sort(([a, x], [b, y]) => x.sort - y.sort || a.localeCompare(b, undefined, { numeric: true }))
      .map(([key, v]) => [key, v.gaester] as const);
  }, [rows]);

  // Bookinger grupperet efter billetkategori, i samme rækkefølge som
  // kategorierne er prissat (dyreste først). Ukendte/blandede kategorier
  // havner sidst.
  const byCategory = useMemo(() => {
    const map = new Map<string, Linje[]>();
    for (const r of sorterEfterBestilt(rows)) {
      for (const del of delPaaKategorier(r.ticketBreakdown, r.ticketCount)) {
        if (!map.has(del.kategori)) map.set(del.kategori, []);
        map.get(del.kategori)!.push({ ...r, antalIKategori: del.antal });
      }
    }
    const orderIndex = new Map(categoryOrder.map((c, i) => [c, i]));
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ai = orderIndex.has(a) ? orderIndex.get(a)! : Infinity;
      const bi = orderIndex.has(b) ? orderIndex.get(b)! : Infinity;
      if (ai !== bi) return ai - bi;
      return a.localeCompare(b);
    });
  }, [rows, categoryOrder]);

  // Samlede selskaber: reservationer, personer og antal priskategorier.
  const selskabsInfo = useMemo(() => {
    const m = new Map<string, { reservationer: number; personer: number; kategorier: number }>();
    const kat = new Map<string, Set<string>>();
    for (const r of rows) {
      if (!r.selskab) continue;
      const x = m.get(r.selskab) ?? { reservationer: 0, personer: 0, kategorier: 0 };
      const k = kat.get(r.selskab) ?? new Set<string>();
      for (const d of delPaaKategorier(r.ticketBreakdown, r.ticketCount)) k.add(d.kategori);
      m.set(r.selskab, {
        reservationer: x.reservationer + 1,
        personer: x.personer + r.ticketCount,
        kategorier: k.size,
      });
      kat.set(r.selskab, k);
    }
    return m;
  }, [rows]);

  const udenBord = (suggestion ?? [])
    .filter((g) => g.table === null)
    .reduce((sum, g) => sum + g.pladser.reduce((n, p) => n + p.antal, 0), 0);

  function generateSuggestion() {
    const orderIndex = new Map(categoryOrder.map((c, i) => [c, i]));
    const catsSorted = byCategory.map(([cat]) => cat).sort((a, b) => {
      const ai = orderIndex.has(a) ? orderIndex.get(a)! : Infinity;
      const bi = orderIndex.has(b) ? orderIndex.get(b)! : Infinity;
      if (ai !== bi) return ai - bi;
      return a.localeCompare(b);
    });
    // Hver kategoridel placeres for sig med sit eget antal; en opdelt booking
    // får derfor bordnumre i begge dele af salen ("12+101"). Reservationer,
    // personalet selv har placeret, står fast og er ikke med i forslaget.
    const grupper: [string, Linje[]][] = catsSorted.map((cat) => [
      cat,
      (byCategory.find(([c]) => c === cat)?.[1] ?? [])
        .filter((l) => !erManuel(l.tableNumber))
        .map((l) => ({
          ...l,
          ticketCount: l.antalIKategori,
        })),
    ]);
    const faste: FastPlads<Linje>[] = rows
      .filter((r) => erManuel(r.tableNumber))
      .flatMap((r) =>
        fordelPaaBorde(r.tableNumber, r.ticketCount).map((d) => ({
          ...d,
          row: { ...r, antalIKategori: r.ticketCount },
          kategorier: delPaaKategorier(r.ticketBreakdown, r.ticketCount).map((k) => k.kategori),
        }))
      );
    const result = lavBordforslag(grupper, faste);
    setSuggestion(result);
  }

  async function applySuggestion() {
    if (!suggestion) return;
    setApplying(true);
    try {
      const tekster = bordTekstPrBooking(suggestion);
      let fejl = 0;
      for (const [bookingId, bord] of Array.from(tekster.entries())) {
        if (await saveTable(bookingId, bord)) fejl++;
      }
      if (fejl > 0) alert(`${fejl} placeringer kunne ikke gemmes. Prøv igen.`);
    } finally {
      setApplying(false);
    }
  }

  const totalGuests = rows.reduce((sum, r) => sum + r.ticketCount, 0);
  const suggestionTableCount = suggestion
    ? suggestion.length
    : 0;

  return (
    <div
      style={{
        padding: "32px 40px",
        fontFamily: "sans-serif",
        color: "#1a1a16",
        background: "#fff",
        minHeight: "100vh",
      }}
    >
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white; }
        }
      `}</style>

      <div
        className="no-print"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          fontSize: 14,
        }}
      >
        <a href="/funktioner" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          ← Funktioner
        </a>
        <a href="/admin/opslag" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Slå en booking op
        </a>
        <a href="/admin/salgsstatus" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Salgsstatus
        </a>
        <a href="/admin/kapacitet" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Ret antal billetter
        </a>
        <a href="/admin/forestillinger" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Forestillinger
        </a>
        <a href="/admin/selskab" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Store selskaber
        </a>
        <a href="/admin/stories" style={{ color: "#0d3b2e", fontWeight: 600 }}>
          Stories
        </a>
        <a href="/api/auth/logout" style={{ color: "#8a1f2b", fontWeight: 600 }}>
          Log ud
        </a>
      </div>

      <div className="no-print" style={{ marginBottom: 24 }}>
        <h1 style={{ marginBottom: 4 }}>Bordplan</h1>
        <p style={{ color: "#666", marginTop: 0 }}>
          Vælg en visning, tildel bordnumre, og print planen inden showet.
          Bookingerne herunder står grupperet efter billetkategori, dyreste
          først, og inden for hver kategori med den først bestilte øverst.
          Nummeret foran er gæstens faste nummer for aftenen. En stjerne betyder,
          at gæsten har skrevet en bemærkning; den står under listen.
        </p>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <select
            value={showId}
            onChange={(e) => setShowId(e.target.value)}
            style={{ padding: 8, fontSize: 14 }}
          >
            {shows.map((s) => (
              <option key={s.id} value={s.id}>
                {s.date} kl. {s.time}
              </option>
            ))}
          </select>
          <button
            onClick={generateSuggestion}
            disabled={loading || rows.length === 0}
            style={{
              padding: "8px 16px",
              background: "#c9a227",
              color: "#1a1a16",
              border: "none",
              borderRadius: 3,
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            Foreslå bordplacering
          </button>
          <button
            onClick={() => window.print()}
            style={{
              padding: "8px 16px",
              background: "#0d3b2e",
              color: "white",
              border: "none",
              borderRadius: 3,
              cursor: "pointer",
            }}
          >
            Print bordplan
          </button>
          <span style={{ fontSize: 13, color: "#666" }}>
            {rows.length} bookinger · {totalGuests} gæster
          </span>
        </div>
      </div>

      {loading && <p>Henter...</p>}
      {nummerFejl && (
        <p className="no-print" style={{ color: "#8a1f2b" }}>
          Nye gæstenumre kunne ikke gemmes lige nu. Bookinger uden nummer står med en
          streg. Genindlæs siden om lidt, så prøves der igen.
        </p>
      )}

      {suggestion && (
        <div
          className="no-print"
          style={{
            marginBottom: 32,
            padding: 20,
            background: "#faf7ee",
            border: "1px solid #c9a227",
            borderRadius: 4,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                Forslag: {suggestionTableCount} borde
              </h2>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#666" }}>
                Det er kun et forslag, og alt kan flyttes på dagen. Højst 4
                ved et bord. Kun ét samlet selskab må sidde 5, fx 9 som 5+4.
                Reservationer med samme mailadresse regnes som ét selskab.
                Enlige sættes sammen ved et bord med et par, ellers med et
                selskab på 3. Gæster, der har svaret på
                matchspørgsmålene, sættes sammen efter alder, egn,
                drikkevarer og interesser. Reservationer, I selv har
                placeret, bliver siddende, og forslaget kan sætte et selskab
                ved den ledige side af deres bord. Bruger du forslaget,
                overskrives de øvrige bordnumre for denne forestilling.
              </p>
              {udenBord > 0 && (
                <p style={{ margin: "8px 0 0", fontSize: 13, color: "#b3261e", fontWeight: 600 }}>
                  {udenBord === 1 ? "1 gæst mangler" : `${udenBord} gæster mangler`} et bord og står
                  under &quot;Ekstra bord&quot; nederst i forslaget. Brug forslaget, og sæt dem
                  derefter med knappen &quot;Sæt ekstra ved et bord&quot;.
                </p>
              )}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={applySuggestion}
                disabled={applying}
                style={{
                  padding: "8px 16px",
                  background: "#0d3b2e",
                  color: "white",
                  border: "none",
                  borderRadius: 3,
                  cursor: "pointer",
                }}
              >
                {applying ? "Gemmer..." : "Brug dette forslag"}
              </button>
              <button
                onClick={() => setSuggestion(null)}
                style={{
                  padding: "8px 16px",
                  background: "transparent",
                  color: "#666",
                  border: "1px solid #ccc",
                  borderRadius: 3,
                  cursor: "pointer",
                }}
              >
                Kassér
              </button>
            </div>
          </div>
          {(() => {
            // Forslaget vises som salen: én linje pr. række, bordene i
            // rækkefølge (11-15, 21-25 ... 101-102). Tomme borde står som
            // tomme felter, så rækkerne flugter. Ekstra borde står til sidst.
            const prBord = new Map<number, BordIForslag<Linje>>();
            for (const g of suggestion) if (g.table !== null) prBord.set(g.table, g);
            const ekstra = suggestion.filter((g) => g.table === null);
            const kort = (g: BordIForslag<Linje>) => {
              const used = g.pladser.reduce((s, p) => s + p.antal, 0);
              return (
                <div
                  key={g.label}
                  style={{
                    background: "white",
                    border: "1px solid #e5e0d0",
                    borderRadius: 4,
                    padding: 10,
                    fontSize: 12,
                    minWidth: 0,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>
                    {g.label}
                    <span style={{ color: "#999", fontWeight: 400 }}>
                      {" "}
                      ({used}/
                      {new Set(g.pladser.map((p) => selskabsNoegle(p.row))).size === 1 && used > MAKS_PR_BORD
                        ? MAKS_SAMME_SELSKAB
                        : MAKS_PR_BORD}
                      )
                    </span>
                  </div>
                  {g.pladser.map(({ row: r, antal, fast, side }, i) => (
                    <div key={`${r.id}-${i}`} style={{ color: "#555", marginBottom: 2 }}>
                      {side ? <span style={{ color: "#0d3b2e" }}>{sideNavn(side)}: </span> : null}
                      <strong>{nummerTekst(r)}</strong> {r.customerName} – {antal} pers.
                      {fast ? <em style={{ color: "#999" }}> (placeret i hånden)</em> : null}
                      {antal < r.antalIKategori ? ` (af ${r.antalIKategori})` : ""}
                      {harDrikkevarer(r) ? " · drikkevarer" : ""}
                      {mangler(r) !== null && (
                        <strong style={{ color: "#b3261e" }}> · mangler betaling</strong>
                      )}
                    </div>
                  ))}
                </div>
              );
            };
            const tomt = (nr: number) => (
              <div
                key={`tom-${nr}`}
                style={{
                  border: "1px dashed #e5e0d0",
                  borderRadius: 4,
                  padding: 10,
                  fontSize: 12,
                  color: "#bbb",
                }}
              >
                Bord {nr}
              </div>
            );
            return (
              <div style={{ overflowX: "auto" }}>
                {SALENS_RAEKKER.map((raekke, i) => (
                  <div
                    key={i}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(5, minmax(150px, 1fr))",
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    {raekke.map((nr) => {
                      const g = prBord.get(nr);
                      return g ? kort(g) : tomt(nr);
                    })}
                  </div>
                ))}
                {ekstra.length > 0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(5, minmax(150px, 1fr))",
                      gap: 8,
                    }}
                  >
                    {ekstra.map(kort)}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      <div className="no-print">
        <h2>Tildel borde</h2>
        {byCategory.map(([category, categoryRows]) => (
          <div key={category} style={{ marginBottom: 28 }}>
            <h3
              style={{
                marginBottom: 8,
                fontSize: 15,
                color: "#0d3b2e",
                borderBottom: "2px solid #c9a227",
                paddingBottom: 4,
                display: "inline-block",
              }}
            >
              {category}
            </h3>
            {tilbage && tilbage[category] !== undefined && (
              <span style={{ marginLeft: 12, fontSize: 13, color: "#555" }}>
                {tilbage[category] === 0
                  ? "Udsolgt"
                  : `${tilbage[category]} ${tilbage[category] === 1 ? "billet" : "billetter"} tilbage`}
              </span>
            )}
            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
                  <th style={{ padding: 8 }}>Nr.</th>
                  <th style={{ padding: 8 }}>Booking</th>
                  <th style={{ padding: 8 }}>Kunde</th>
                  <th style={{ padding: 8 }}>Billetter</th>
                  <th style={{ padding: 8 }}>Antal gæster</th>
                  <th style={{ padding: 8 }}>Match-info</th>
                  <th style={{ padding: 8 }}>Bord</th>
                  <th style={{ padding: 8 }}>Billet</th>
                </tr>
              </thead>
              <tbody>
                {categoryRows.map((r) => (
                  <Fragment key={r.id}>
                  <tr style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: 8, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {nummerTekst(r)}
                    </td>
                    <td style={{ padding: 8 }}>
                      <a
                        href={`/admin/opslag?nr=${encodeURIComponent(r.bookingNo)}`}
                        target="_blank"
                        rel="noopener"
                        style={{ color: "#0d3b2e" }}
                      >
                        {r.bookingNo}
                      </a>
                      {r.status === "Ekstra – afventer betaling" && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            background: "#8a1f2b",
                            color: "#fff",
                            padding: "1px 6px",
                            borderRadius: 10,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                          }}
                        >
                          Ekstra – afventer betaling
                        </span>
                      )}
                      {r.status === SELSKAB_STATUS && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            background: "#8a1f2b",
                            color: "#fff",
                            padding: "1px 6px",
                            borderRadius: 10,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                          }}
                        >
                          Selskab – afventer betaling
                        </span>
                      )}
                      {r.status === "Udløbet" && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            background: "#999",
                            color: "#fff",
                            padding: "1px 6px",
                            borderRadius: 10,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                          }}
                        >
                          Udløbet – ikke betalt
                        </span>
                      )}
                      {isComp(r.bookingNo) && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            background: "#c9a227",
                            color: "#1a1a16",
                            padding: "1px 6px",
                            borderRadius: 10,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                          }}
                        >
                          Fribillet
                        </span>
                      )}
                    </td>
                    <td style={{ padding: 8 }}>
                      {r.customerName}
                      {harDrikkevarer(r) && <span style={drikMaerke}>Drikkevarer</span>}
                      {r.selskab && selskabsInfo.get(r.selskab) && (
                        <div style={{ fontSize: 12, color: "#0d3b2e", fontWeight: 600 }}>
                          Samlet selskab: {selskabsInfo.get(r.selskab)!.reservationer} reservationer,{" "}
                          {selskabsInfo.get(r.selskab)!.personer} personer
                          {selskabsInfo.get(r.selskab)!.kategorier > 1 && (
                            <div style={{ color: "#8a5a00", fontWeight: 400 }}>
                              Billetter i flere priskategorier. De sættes ikke sammen automatisk.
                            </div>
                          )}
                        </div>
                      )}
                      {mangler(r) !== null && (
                        <span style={manglerMaerke}>Mangler betaling · {KRONER.format(mangler(r)!)}</span>
                      )}
                      {(!r.selskab || mangler(r) !== null) && <br />}
                      <span style={{ color: "#999", fontSize: 12 }}>
                        {r.customerPhone}
                      </span>
                    </td>
                    <td style={{ padding: 8, fontSize: 12, color: "#555" }}>
                      {r.ticketBreakdown || "—"}
                    </td>
                    <td style={{ padding: 8 }}>
                      {r.antalIKategori}
                      {r.antalIKategori < r.ticketCount && (
                        <span style={{ color: "#999", fontSize: 12 }}> af {r.ticketCount}</span>
                      )}
                    </td>
                    <td style={{ padding: 8, fontSize: 12, color: "#555" }}>
                      {r.wantsMatching ? (
                        <>
                          {r.ageGroup && <div>Alder: {r.ageGroup}</div>}
                          {r.location && <div>Fra: {r.location}</div>}
                          {r.drinkPreference && <div>Drik: {r.drinkPreference}</div>}
                          {r.interests && <div>Interesser: {r.interests}</div>}
                          {r.note && <div>Note: {r.note}</div>}
                        </>
                      ) : (
                        <span style={{ color: "#bbb" }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: 8, fontSize: 13 }}>
                      <div style={{ marginBottom: 4 }}>
                        {visPlacering(r.tableNumber) || <span style={{ color: "#bbb" }}>Ikke placeret</span>}
                        {erManuel(r.tableNumber) && (
                          <span style={{ color: "#999", fontSize: 11 }}> · i hånden</span>
                        )}
                        {r.tableNumber.trim() && manglerPlads(r) > 0 && (
                          <div style={{ color: "#b3261e", fontWeight: 600 }}>
                            Mangler plads til {manglerPlads(r)}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() =>
                          redigerer?.id === r.id && redigerer.kategori === category
                            ? setRedigerer(null)
                            : aabnPlacering(r, category)
                        }
                        style={PLACERING_KNAP}
                      >
                        {redigerer?.id === r.id && redigerer.kategori === category ? "Luk" : "Placér"}
                      </button>
                      {kanSaettesSomEkstra(r) && (
                        <button
                          onClick={() => {
                            const aaben = ekstraFor?.id === r.id && ekstraFor.kategori === category;
                            setRedigerer(null);
                            setPlaceringFejl("");
                            setEkstraFor(aaben ? null : { id: r.id, kategori: category });
                          }}
                          style={{ ...PLACERING_KNAP, display: "block", marginTop: 4 }}
                        >
                          {ekstraFor?.id === r.id && ekstraFor.kategori === category
                            ? "Luk"
                            : "Sæt ekstra ved et bord"}
                        </button>
                      )}
                    </td>
                    <td style={{ padding: 8 }}>
                      <button
                        onClick={() => resendTicket(r.id)}
                        disabled={resend[r.id] === "sending"}
                        style={{
                          padding: "4px 10px",
                          fontSize: 12,
                          background: resend[r.id] === "sent" ? "#0d3b2e" : "#eee",
                          color: resend[r.id] === "sent" ? "white" : "#1a1a16",
                          border: "1px solid #ccc",
                          borderRadius: 3,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {resend[r.id] === "sending"
                          ? "Sender…"
                          : resend[r.id] === "sent"
                          ? "Sendt ✓"
                          : "Gensend billet"}
                      </button>
                    </td>
                  </tr>
                  {ekstraFor?.id === r.id && ekstraFor.kategori === category && (
                    <tr style={{ background: "#faf7ee", borderBottom: "1px solid #eee" }}>
                      <td colSpan={8} style={{ padding: 12 }}>
                        <EkstraValg
                          r={r}
                          rows={rows}
                          gemmer={gemmerPlacering}
                          fejl={placeringFejl}
                          onGem={(bord) => gemEkstra(r, bord)}
                          onLuk={() => setEkstraFor(null)}
                        />
                      </td>
                    </tr>
                  )}
                  {redigerer?.id === r.id && redigerer.kategori === category && (
                    <tr style={{ background: "#faf7ee", borderBottom: "1px solid #eee" }}>
                      <td colSpan={8} style={{ padding: 12 }}>
                        <PlaceringsRedigering
                          r={r}
                          udkast={udkast}
                          setUdkast={setUdkast}
                          optaget={belaegning(rows, r.id)}
                          gemmer={gemmerPlacering}
                          fejl={placeringFejl}
                          onGem={(tekst) => gemPlacering(r, tekst)}
                          onLuk={() => setRedigerer(null)}
                        />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      {ikkeBetalte.length > 0 && (
        <div className="no-print" style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 18, marginBottom: 4 }}>
            Ikke betalt ({ikkeBetalte.length})
          </h2>
          <p style={{ fontSize: 13, color: "#666", marginTop: 0 }}>
            Køb, der blev påbegyndt, men aldrig betalt. Kunden har forladt betalingen, kortet
            blev afvist, eller betalingen udløb. De har ingen pladser og tæller ikke med i
            gæstetallet ovenfor.
          </p>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                <th style={{ padding: 6 }}>Booking</th>
                <th style={{ padding: 6 }}>Kunde</th>
                <th style={{ padding: 6 }}>Billetter</th>
                <th style={{ padding: 6 }}>Påbegyndt</th>
              </tr>
            </thead>
            <tbody>
              {sorterEfterBestilt(ikkeBetalte).map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid #eee", color: "#666" }}>
                  <td style={{ padding: 6 }}>{r.bookingNo}</td>
                  <td style={{ padding: 6 }}>
                    {r.customerName}
                    {r.customerPhone && (
                      <span style={{ color: "#999" }}> · {r.customerPhone}</span>
                    )}
                  </td>
                  <td style={{ padding: 6 }}>{r.ticketBreakdown || `${r.ticketCount} stk.`}</td>
                  <td style={{ padding: 6 }}>
                    {r.bestilt
                      ? new Date(r.bestilt).toLocaleString("da-DK", {
                          timeZone: "Europe/Copenhagen",
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(() => {
        // Oversigt under gæstelisten: kundens bemærkninger og forudbestilte
        // drikkevarer, i gæstenummerorden. Vises også på udskriften.
        const iNummerOrden = [...sorterEfterBestilt(rows)].sort(
          (a, b) => (a.gaestenummer ?? Infinity) - (b.gaestenummer ?? Infinity)
        );
        const medBemaerkning = iNummerOrden.filter((r) => kundeBemaerkning(r.specialRequests));
        const medDrikkevarer = iNummerOrden.filter(harDrikkevarer);
        const medMangler = iNummerOrden.filter((r) => mangler(r) !== null);
        const celle: React.CSSProperties = { padding: "6px 8px", verticalAlign: "top" };
        return (
          <div style={{ marginTop: 32 }}>
            {medMangler.length > 0 && (
              <>
                <h2 style={{ color: "#b3261e" }}>Mangler betaling</h2>
                <p style={{ color: "#555", fontSize: 13, marginTop: -6 }}>
                  Bestillinger fra det gamle system, som ikke er betalt. Pladserne er holdt. Mærket forsvinder, når
                  det fulde beløb står i feltet &quot;Betalt i alt&quot; i Airtable.
                </p>
                <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 14, marginBottom: 28 }}>
                  <tbody>
                    {medMangler.map((r) => (
                      <tr key={r.id} style={{ borderBottom: "1px solid #eee" }}>
                        <td style={{ ...celle, fontWeight: 700, whiteSpace: "nowrap" }}>{nummerTekst(r)}</td>
                        <td style={{ ...celle, whiteSpace: "nowrap" }}>
                          {r.customerName}
                          <div style={{ color: "#999", fontSize: 12 }}>{r.bookingNo}</div>
                        </td>
                        <td style={celle}>{r.ticketCount} pers.</td>
                        <td style={{ ...celle, fontWeight: 700, color: "#b3261e", whiteSpace: "nowrap" }}>
                          {KRONER.format(mangler(r)!)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <h2>Bemærkninger fra gæsterne</h2>
            {medBemaerkning.length === 0 ? (
              <p style={{ color: "#999" }}>Ingen bemærkninger til denne forestilling.</p>
            ) : (
              <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
                <tbody>
                  {medBemaerkning.map((r) => (
                    <tr key={r.id} style={{ borderBottom: "1px solid #eee" }}>
                      <td style={{ ...celle, fontWeight: 700, whiteSpace: "nowrap" }}>{nummerTekst(r)}</td>
                      <td style={{ ...celle, whiteSpace: "nowrap" }}>
                        {r.customerName}
                        <div style={{ color: "#999", fontSize: 12 }}>{r.bookingNo}</div>
                      </td>
                      <td style={{ ...celle, color: "#555", fontSize: 13 }}>
                        {kategoriTekst(r.ticketBreakdown, r.ticketCount)}
                      </td>
                      <td style={{ ...celle, whiteSpace: "pre-line" }}>
                        {kundeBemaerkning(r.specialRequests)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <h2 style={{ marginTop: 28 }}>Forudbestilte drikkevarer</h2>
            {medDrikkevarer.length === 0 ? (
              <p style={{ color: "#999" }}>Ingen har forudbestilt drikkevarer til denne forestilling.</p>
            ) : (
              <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
                <tbody>
                  {medDrikkevarer.map((r) => (
                    <tr key={r.id} style={{ borderBottom: "1px solid #eee" }}>
                      <td style={{ ...celle, fontWeight: 700, whiteSpace: "nowrap" }}>{nummerTekst(r)}</td>
                      <td style={{ ...celle, whiteSpace: "nowrap" }}>
                        {r.customerName}
                        <div style={{ color: "#999", fontSize: 12 }}>
                          {r.tableNumber ? `Bord ${r.tableNumber}` : "Intet bord endnu"}
                        </div>
                      </td>
                      <td style={{ ...celle, color: "#555", fontSize: 13 }}>
                        {kategoriTekst(r.ticketBreakdown, r.ticketCount)}
                      </td>
                      <td style={celle}>
                        {r.addons.split(",").map((v) => v.trim()).filter(Boolean).map((v, i) => (
                          <div key={i}>{v}</div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })()}

      <div style={{ marginTop: 40 }}>
        <h2>Printvenlig bordplan</h2>
        {byTable.map(([table, guests]) => (
          <div key={table} style={{ marginBottom: 20, breakInside: "avoid" }}>
            <h3 style={{ marginBottom: 6 }}>{table}</h3>
            <ul style={{ margin: 0 }}>
              {guests.map((g) => (
                <li key={g.id}>
                  <strong>{nummerTekst(g)}</strong> {g.customerName} – {g.antalHer} pers.
                  {g.antalHer < g.ticketCount ? ` (af ${g.ticketCount})` : ""}
                  {g.ticketBreakdown ? ` (${g.ticketBreakdown})` : ""}
                  {isComp(g.bookingNo) ? " · fribillet" : ""}
                  {harDrikkevarer(g) ? " · drikkevarer" : ""}
                  {mangler(g) !== null ? " · MANGLER BETALING" : ""}
                  {g.wantsMatching && g.note ? ` — ${g.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Valg af et bord med 4, hvor én mere skal sidde. */
function EkstraValg({
  r,
  rows,
  gemmer,
  fejl,
  onGem,
  onLuk,
}: {
  r: Row;
  rows: Row[];
  gemmer: boolean;
  fejl: string;
  onGem: (bord: number) => void;
  onLuk: () => void;
}) {
  const [valgt, setValgt] = useState<number | null>(null);
  const borde = ekstraBorde(rows, r.id);
  const hvem = (bord: number) =>
    rows
      .filter((x) => r.ticketCount > 1 || x.id !== r.id)
      .flatMap((x) => {
        const antal = fordelPaaBorde(x.tableNumber, x.ticketCount)
          .filter((d) => d.bord === bord)
          .reduce((s, d) => s + d.antal, 0);
        return antal > 0 ? [`${x.customerName || x.bookingNo} (${antal})`] : [];
      })
      .join(", ");
  return (
    <div style={{ fontSize: 13 }}>
      <div style={{ marginBottom: 4, fontWeight: 600 }}>
        Sæt 1 person fra {r.customerName || r.bookingNo} ved et bord med {MAKS_PR_BORD}
      </div>
      <div style={{ marginBottom: 8, color: "#666" }}>
        Bordet får {MAKS_PR_BORD + 1} personer. Alle ved bordet bliver låst, så et nyt forslag ikke
        flytter dem.
        {r.ticketCount > 1 && " Skal flere placeres, så gentag for hver person."}
      </div>
      {borde.length === 0 ? (
        <div style={{ color: "#8a5a00", marginBottom: 8 }}>Der er ingen borde med præcis {MAKS_PR_BORD} personer.</div>
      ) : (
        <select
          value={valgt ?? ""}
          onChange={(e) => setValgt(e.target.value ? Number(e.target.value) : null)}
          style={{ padding: 4, fontSize: 13, maxWidth: "100%" }}
          aria-label="Vælg bord"
        >
          <option value="">Vælg bord</option>
          {borde.map((nr) => (
            <option key={nr} value={nr}>
              Bord {nr} – {hvem(nr)}
            </option>
          ))}
        </select>
      )}
      {fejl && <div style={{ color: "#b3261e", marginTop: 6 }}>{fejl}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button
          disabled={gemmer || valgt === null}
          onClick={() => valgt !== null && onGem(valgt)}
          style={{ ...PLACERING_KNAP, background: "#0d3b2e", color: "white", border: "none" }}
        >
          {gemmer ? "Gemmer..." : valgt === null ? "Sæt ekstra" : `Sæt ekstra ved bord ${valgt}`}
        </button>
        <button onClick={onLuk} style={PLACERING_KNAP}>
          Annullér
        </button>
      </div>
    </div>
  );
}

/** Redigering af en manuel placering: bord, side og antal, én linje pr. bord. */
function PlaceringsRedigering({
  r,
  udkast,
  setUdkast,
  optaget,
  gemmer,
  fejl,
  onGem,
  onLuk,
}: {
  r: Row;
  udkast: UdkastLinje[];
  setUdkast: (u: UdkastLinje[]) => void;
  optaget: ReturnType<typeof belaegning>;
  gemmer: boolean;
  fejl: string;
  onGem: (tekst: string) => void;
  onLuk: () => void;
}) {
  const ret = (i: number, aendring: Partial<UdkastLinje>) =>
    setUdkast(udkast.map((l, j) => (j === i ? { ...l, ...aendring } : l)));
  const udfyldt = udkast.filter((l): l is UdkastLinje & { bord: number } => l.bord !== null);
  const kontrol = kontrollerManuel(udfyldt, r.ticketCount, optaget, selskabsNoegle(r));
  const manglerBord = udkast.some((l) => l.bord === null);
  const fejlListe = manglerBord ? ["Vælg et bord i hver linje.", ...kontrol.fejl] : kontrol.fejl;

  function bordTekst(nr: number): string {
    const o = optaget.get(nr);
    if (!o || o.iAlt === 0) return `Bord ${nr} – ledigt`;
    const dele: string[] = [];
    if (o.hele) dele.push(`${o.hele} ved hele bordet`);
    if (o.H) dele.push(`${o.H} højre`);
    if (o.V) dele.push(`${o.V} venstre`);
    const ledige = maksVed(o, selskabsNoegle(r)) - o.iAlt;
    return `Bord ${nr} – ${dele.join(", ")}${ledige > 0 ? ` (${ledige} ledige)` : " (fuldt)"}`;
  }

  return (
    <div style={{ fontSize: 13 }}>
      <div style={{ marginBottom: 8, fontWeight: 600 }}>
        Placér {r.customerName || r.bookingNo} ({r.ticketCount} pers.)
      </div>
      {udkast.map((l, i) => (
        <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
          <select
            value={l.bord ?? ""}
            onChange={(e) => ret(i, { bord: e.target.value ? Number(e.target.value) : null })}
            style={{ padding: 4, fontSize: 13, minWidth: 260 }}
          >
            <option value="">Vælg bord</option>
            {SALENS_RAEKKER.flat().map((nr) => (
              <option key={nr} value={nr}>
                {bordTekst(nr)}
              </option>
            ))}
          </select>
          <select
            value={l.side ?? ""}
            onChange={(e) => ret(i, { side: (e.target.value || null) as Side | null })}
            style={{ padding: 4, fontSize: 13 }}
          >
            <option value="">Hele bordet</option>
            <option value="H">Højre side</option>
            <option value="V">Venstre side</option>
          </select>
          <label>
            Antal{" "}
            <input
              type="number"
              min={1}
              max={20}
              value={l.antal}
              onChange={(e) => ret(i, { antal: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
              style={{ width: 56, padding: 4 }}
            />
          </label>
          {udkast.length > 1 && (
            <button onClick={() => setUdkast(udkast.filter((_, j) => j !== i))} style={PLACERING_KNAP}>
              Fjern linje
            </button>
          )}
        </div>
      ))}
      <button
        onClick={() => setUdkast([...udkast, { bord: null, side: null, antal: 1 }])}
        style={{ ...PLACERING_KNAP, marginBottom: 8 }}
      >
        + Tilføj et bord mere
      </button>
      {fejlListe.map((f) => (
        <div key={f} style={{ color: "#b3261e" }}>{f}</div>
      ))}
      {fejlListe.length === 0 &&
        kontrol.advarsler.map((a) => (
          <div key={a} style={{ color: "#8a5a00" }}>{a}</div>
        ))}
      {fejl && <div style={{ color: "#b3261e" }}>{fejl}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button
          disabled={gemmer || fejlListe.length > 0}
          onClick={() => onGem(skrivManuel(udfyldt))}
          style={{ ...PLACERING_KNAP, background: "#0d3b2e", color: "white", border: "none" }}
        >
          {gemmer ? "Gemmer..." : kontrol.advarsler.length > 0 ? "Gem alligevel" : "Gem placering"}
        </button>
        {r.tableNumber.trim() && (
          <button disabled={gemmer} onClick={() => onGem("")} style={PLACERING_KNAP}>
            Fjern placering
          </button>
        )}
        <button onClick={onLuk} style={PLACERING_KNAP}>
          Annullér
        </button>
      </div>
    </div>
  );
}
