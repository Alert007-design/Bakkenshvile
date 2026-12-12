// Gæstens valg i cookie-banneret. Gemmes i cookien bh_cookies ("ja" eller "nej").
// Meta-pixelen indlæses kun ved "ja", og kun da gemmes sporing på bookingen.

export const SAMTYKKE_COOKIE = "bh_cookies";
/** Valget huskes i 6 måneder. */
export const SAMTYKKE_MAX_ALDER_SEK = 60 * 60 * 24 * 182;

export type CookieValg = "ja" | "nej";

/** Værdien af én cookie i en Cookie-header, eller null. */
export function cookieVaerdi(cookieHeader: string | null | undefined, navn: string): string | null {
  if (!cookieHeader) return null;
  for (const del of cookieHeader.split(";")) {
    const i = del.indexOf("=");
    if (i < 0) continue;
    if (del.slice(0, i).trim() === navn) {
      const v = del.slice(i + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return null;
}

export function laesValg(cookieHeader: string | null | undefined): CookieValg | null {
  const v = cookieVaerdi(cookieHeader, SAMTYKKE_COOKIE);
  return v === "ja" || v === "nej" ? v : null;
}

/** Sider for personalet. Her vises hverken banner eller pixel. */
export function erInternSti(sti: string): boolean {
  return /^\/(admin|bar|funktioner|login|stories)(\/|$)/.test(sti);
}
