"use client";

// Opret nye forestillinger og skift mellem til salg og lukket arrangement.
// Alle regler håndhæves også på serveren (app/api/admin/forestillinger).

import { useCallback, useEffect, useState } from "react";

type Forestilling = {
  id: string;
  title: string;
  date: string;
  time: string;
  priceGroup: string;
  tilSalg: boolean;
};

type Data = {
  idag: string;
  prisgrupper: string[];
  standard: { title: string; time: string; duration: string };
  forestillinger: Forestilling[];
};

const box: React.CSSProperties = { maxWidth: 760, margin: "0 auto", padding: 24, fontFamily: "sans-serif", color: "#1a1a16" };
const label: React.CSSProperties = { display: "block", fontWeight: 600, margin: "16px 0 6px" };
const input: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #ccc",
  borderRadius: 6,
  fontSize: 15,
  boxSizing: "border-box",
};
const knap: React.CSSProperties = {
  padding: "10px 20px",
  background: "#0d3b2e",
  color: "#fff",
  border: "none",
  borderRadius: 6,
  fontSize: 15,
  cursor: "pointer",
};
const lilleKnap: React.CSSProperties = {
  padding: "6px 10px",
  background: "#fff",
  color: "#0d3b2e",
  border: "1px solid #0d3b2e",
  borderRadius: 6,
  fontSize: 13,
  cursor: "pointer",
};

const UGEDAGE = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];

function dato(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${UGEDAGE[dt.getUTCDay()]} ${Number(m[3])}.${Number(m[2])}.${m[1]}`;
}

export default function ForestillingerClient({ csrf }: { csrf: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [hentFejl, setHentFejl] = useState<string | null>(null);

  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [priceGroup, setPriceGroup] = useState("");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("");
  const [tilSalg, setTilSalg] = useState(false);

  const [arbejder, setArbejder] = useState(false);
  const [fejl, setFejl] = useState<string | null>(null);
  const [oprettet, setOprettet] = useState<{ id: string; date: string; time: string; tilSalg: boolean } | null>(null);
  const [skifter, setSkifter] = useState<string | null>(null);

  const hent = useCallback(async () => {
    setHentFejl(null);
    try {
      const res = await fetch("/api/admin/forestillinger", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Listen kunne ikke hentes.");
      setData(json as Data);
      return json as Data;
    } catch (err) {
      setHentFejl(err instanceof Error ? err.message : "Listen kunne ikke hentes.");
      return null;
    }
  }, []);

  useEffect(() => {
    hent().then((d) => {
      if (!d) return;
      setTime(d.standard.time);
      setTitle(d.standard.title);
      setDuration(d.standard.duration);
      setPriceGroup(d.prisgrupper.includes("Ordinær") ? "Ordinær" : d.prisgrupper[0] ?? "");
    });
  }, [hent]);

  async function opret(e: React.FormEvent) {
    e.preventDefault();
    setFejl(null);
    setOprettet(null);
    if (tilSalg && !window.confirm("Forestillingen sættes til salg på siden med det samme. Er det rigtigt?")) return;
    setArbejder(true);
    try {
      const res = await fetch("/api/admin/forestillinger", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ handling: "opret", date, time, priceGroup, title, duration, tilSalg }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Det lykkedes ikke.");
      setOprettet({ id: json.id, date, time, tilSalg });
      setDate("");
      setTilSalg(false);
      await hent();
    } catch (err) {
      setFejl(err instanceof Error ? err.message : "Det lykkedes ikke.");
    } finally {
      setArbejder(false);
    }
  }

  async function skift(f: Forestilling) {
    const nyTilstand = !f.tilSalg;
    const spoergsmaal = nyTilstand
      ? `Sæt ${dato(f.date)} kl. ${f.time} til salg på siden?`
      : `Luk ${dato(f.date)} kl. ${f.time} for salg? Den vises som udsolgt, og købte billetter bevares.`;
    if (!window.confirm(spoergsmaal)) return;
    setSkifter(f.id);
    setHentFejl(null);
    try {
      const res = await fetch("/api/admin/forestillinger", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ handling: "skift", id: f.id, tilSalg: nyTilstand }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Det lykkedes ikke.");
      await hent();
    } catch (err) {
      setHentFejl(err instanceof Error ? err.message : "Det lykkedes ikke.");
    } finally {
      setSkifter(null);
    }
  }

  return (
    <main style={box}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
        <a href="/funktioner" style={{ color: "#0d3b2e", fontWeight: 600 }}>← Funktioner</a>
        <a href="/api/auth/logout" style={{ color: "#8a1f2b", fontWeight: 600 }}>Log ud</a>
      </div>
      <h1 style={{ fontSize: 24 }}>Forestillinger</h1>
      <p style={{ color: "#555", fontSize: 14, lineHeight: 1.6 }}>
        Opret en ny forestilling, fx når et selskab vil have en aften, der ikke står i
        spilleplanen. Et lukket arrangement vises som udsolgt på siden, så ingen andre kan købe
        billetter. Selskabet reserveres derefter under Store selskaber. Forestillinger slettes
        stadig i Airtable.
      </p>

      <form onSubmit={opret} style={{ background: "#f7f5ee", borderRadius: 8, padding: "8px 16px 16px", marginTop: 16 }}>
        <h2 style={{ fontSize: 18 }}>Opret forestilling</h2>

        <label style={label} htmlFor="f-dato">Dato *</label>
        <input id="f-dato" type="date" required min={data?.idag} value={date} onChange={(e) => setDate(e.target.value)} style={input} />

        <label style={label} htmlFor="f-tid">Klokkeslæt *</label>
        <input id="f-tid" type="time" required value={time} onChange={(e) => setTime(e.target.value)} style={input} />

        <label style={label} htmlFor="f-pris">Prisgruppe *</label>
        <select id="f-pris" required value={priceGroup} onChange={(e) => setPriceGroup(e.target.value)} style={input}>
          {(data?.prisgrupper ?? []).map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>

        <label style={label} htmlFor="f-titel">Titel *</label>
        <input id="f-titel" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} style={input} />

        <label style={label} htmlFor="f-varighed">Varighed *</label>
        <input id="f-varighed" required maxLength={60} value={duration} onChange={(e) => setDuration(e.target.value)} style={input} />

        <fieldset style={{ border: "none", padding: 0, margin: "16px 0 0" }}>
          <legend style={{ fontWeight: 600, marginBottom: 6 }}>Salg</legend>
          <label style={{ display: "block", marginBottom: 6 }}>
            <input type="radio" name="salg" checked={!tilSalg} onChange={() => setTilSalg(false)} />{" "}
            Lukket arrangement (kun selskab) – vises som udsolgt
          </label>
          <label style={{ display: "block" }}>
            <input type="radio" name="salg" checked={tilSalg} onChange={() => setTilSalg(true)} />{" "}
            Til salg på siden
          </label>
        </fieldset>

        <button type="submit" style={{ ...knap, marginTop: 16, opacity: arbejder ? 0.6 : 1 }} disabled={arbejder || !data}>
          {arbejder ? "Opretter…" : "Opret forestilling"}
        </button>
        {fejl && <p role="alert" style={{ color: "#8a1f2b", fontWeight: 600 }}>{fejl}</p>}
        {oprettet && (
          <p style={{ color: "#0d3b2e", fontWeight: 600 }}>
            Oprettet: {dato(oprettet.date)} kl. {oprettet.time} ({oprettet.tilSalg ? "til salg" : "lukket"}).{" "}
            <a href={`/admin/selskab?show=${encodeURIComponent(oprettet.id)}`} style={{ color: "#0d3b2e" }}>
              Opret selskab på denne dato →
            </a>
          </p>
        )}
      </form>

      <h2 style={{ fontSize: 18, marginTop: 32 }}>Kommende forestillinger</h2>
      {hentFejl && <p role="alert" style={{ color: "#8a1f2b", fontWeight: 600 }}>{hentFejl}</p>}
      {!data && !hentFejl && <p>Henter…</p>}
      {data && data.forestillinger.length === 0 && <p>Ingen kommende forestillinger.</p>}
      {data && data.forestillinger.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "2px solid #ddd" }}>
              <th style={{ padding: "6px 4px" }}>Dato</th>
              <th style={{ padding: "6px 4px" }}>Prisgruppe</th>
              <th style={{ padding: "6px 4px" }}>Salg</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.forestillinger.map((f) => (
              <tr key={f.id} style={{ borderBottom: "1px solid #eee" }}>
                <td style={{ padding: "6px 4px" }}>
                  {dato(f.date)} kl. {f.time}
                  <br />
                  <span style={{ color: "#777", fontSize: 12 }}>{f.title}</span>
                </td>
                <td style={{ padding: "6px 4px" }}>{f.priceGroup}</td>
                <td style={{ padding: "6px 4px", color: f.tilSalg ? "#0d3b2e" : "#8a1f2b", fontWeight: 600 }}>
                  {f.tilSalg ? "Til salg" : "Lukket / udsolgt"}
                </td>
                <td style={{ padding: "6px 4px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <button type="button" style={lilleKnap} disabled={skifter === f.id} onClick={() => skift(f)}>
                    {skifter === f.id ? "Gemmer…" : f.tilSalg ? "Luk for salg" : "Sæt til salg"}
                  </button>{" "}
                  <a href={`/admin/selskab?show=${encodeURIComponent(f.id)}`} style={{ ...lilleKnap, textDecoration: "none", display: "inline-block" }}>
                    Selskab
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
