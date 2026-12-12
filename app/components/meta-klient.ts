// Hjælpere til Meta-pixelen i browseren. Alt er tavst, hvis pixelen ikke er indlæst
// (ingen samtykke, eller META_PIXEL_ID er ikke sat).

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/** Sender en standardhændelse til Meta, hvis pixelen er indlæst. */
export function metaSpor(navn: string, data: Record<string, unknown> = {}, eventId?: string): void {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  if (eventId) window.fbq("track", navn, data, { eventID: eventId });
  else window.fbq("track", navn, data);
}

/** Indlæser Metas script (standardkoden fra Meta, skrevet om til TypeScript). */
export function indlaesPixel(pixelId: string): void {
  if (typeof window === "undefined" || window.fbq) return;
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue!.push(args);
  } as Fbq;
  window.fbq = n;
  if (!window._fbq) window._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  n("init", pixelId);
  n("track", "PageView");
}

/** Ved afvisning efter et tidligere ja: stop pixelen og fjern Metas cookies. */
export function stopPixel(): void {
  if (typeof window !== "undefined" && typeof window.fbq === "function") window.fbq("consent", "revoke");
  const vaert = typeof location !== "undefined" ? location.hostname : "";
  const domaener = ["", vaert, `.${vaert.replace(/^www\./, "")}`];
  for (const navn of ["_fbp", "_fbc"]) {
    for (const d of domaener) {
      document.cookie = `${navn}=; Max-Age=0; Path=/${d ? `; Domain=${d}` : ""}`;
    }
  }
}
