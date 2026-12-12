"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { erInternSti, laesValg, SAMTYKKE_COOKIE, SAMTYKKE_MAX_ALDER_SEK, type CookieValg } from "@/lib/meta/samtykke";
import { indlaesPixel, metaSpor, stopPixel } from "./meta-klient";

/** Hændelse, som knappen "Cookieindstillinger" i footeren sender for at vise banneret igen. */
export const AABN_COOKIEVALG = "bh-cookievalg-aaben";

/**
 * Cookie-banner og Meta-pixel. Vises kun, når META_PIXEL_ID er sat. Pixelen indlæses først, når gæsten har trykket
 * "Accepter". "Afvis" er lige så synlig. Valget gemmes i 6 måneder og kan altid ændres fra footeren.
 * Personalets sider (admin, bar osv.) får hverken banner eller pixel.
 */
export default function CookieOgPixel({ pixelId }: { pixelId: string }) {
  const sti = usePathname() ?? "/";
  const [valg, setValg] = useState<CookieValg | null | "ukendt">("ukendt");
  const [vis, setVis] = useState(false);
  const foersteSide = useRef(true);
  const intern = erInternSti(sti);

  useEffect(() => {
    const v = laesValg(document.cookie);
    setValg(v);
    setVis(v === null);
    const aabn = () => setVis(true);
    window.addEventListener(AABN_COOKIEVALG, aabn);
    return () => window.removeEventListener(AABN_COOKIEVALG, aabn);
  }, []);

  useEffect(() => {
    if (valg !== "ja" || intern) return;
    if (!window.fbq) {
      indlaesPixel(pixelId); // sender også første PageView
      foersteSide.current = false;
      return;
    }
    if (foersteSide.current) {
      foersteSide.current = false;
      return;
    }
    metaSpor("PageView");
  }, [valg, sti, intern, pixelId]);

  function vaelg(v: CookieValg) {
    document.cookie = `${SAMTYKKE_COOKIE}=${v}; Max-Age=${SAMTYKKE_MAX_ALDER_SEK}; Path=/; SameSite=Lax${
      location.protocol === "https:" ? "; Secure" : ""
    }`;
    if (v === "nej" && valg === "ja") stopPixel();
    setValg(v);
    setVis(false);
  }

  if (intern || !vis) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookies"
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: 16,
        zIndex: 1000,
        maxWidth: 560,
        margin: "0 auto",
        background: "#0f1a33",
        color: "#f3ead7",
        border: "1px solid #c9a24a",
        borderRadius: 10,
        padding: "18px 20px",
        boxShadow: "0 8px 30px rgba(0,0,0,0.4)",
        fontSize: 15,
        lineHeight: 1.5,
      }}
    >
      <p style={{ margin: "0 0 14px" }}>
        Vi vil gerne bruge cookies fra Meta (Facebook og Instagram) til at se, om vores annoncer virker, og til at vise
        annoncer for forestillingen. Siden virker lige godt, uanset hvad du vælger.{" "}
        <Link href="/privatlivspolitik#cookies" style={{ color: "#c9a24a" }}>
          Læs mere
        </Link>
      </p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {(["ja", "nej"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => vaelg(v)}
            style={{
              flex: "1 1 140px",
              padding: "10px 16px",
              borderRadius: 6,
              border: "1px solid #c9a24a",
              background: "transparent",
              color: "#f3ead7",
              fontSize: 15,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {v === "ja" ? "Accepter" : "Afvis"}
          </button>
        ))}
      </div>
    </div>
  );
}
