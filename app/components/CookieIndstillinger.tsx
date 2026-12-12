"use client";

import { AABN_COOKIEVALG } from "./CookieOgPixel";

/** Link i footeren, der viser cookie-banneret igen, så gæsten kan ændre sit valg. */
export default function CookieIndstillinger() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(AABN_COOKIEVALG))}
      style={{ background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer", textDecoration: "inherit" }}
    >
      Cookieindstillinger
    </button>
  );
}
