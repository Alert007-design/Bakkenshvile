// Starter forbindelsen til X-kontoen (OAuth 2.0 med PKCE). Ligger under
// /api/admin, så kun personale med gyldigt login kan starte den (middleware).
// Den hemmelige kode til PKCE og et tilfældigt "state" gemmes i en kortlivet
// cookie, som /api/x/svar tjekker, når X sender ejeren tilbage.

import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/site-url";
import { godkendelsesUrl, laesXIndstillinger, nyPkce } from "@/lib/stories/x";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const X_COOKIE = "bh_x_forbind";

export async function GET() {
  const i = laesXIndstillinger(process.env);
  if (!i.clientId || !i.clientSecret) {
    return new NextResponse("X_CLIENT_ID og X_CLIENT_SECRET mangler i Vercel.", { status: 500 });
  }
  const { verifier, challenge, state } = nyPkce();
  const redirectUri = `${siteUrl()}/api/x/svar`;
  const res = NextResponse.redirect(godkendelsesUrl(i, redirectUri, challenge, state));
  // Lax, fordi X sender browseren tilbage fra et andet domæne.
  res.cookies.set(X_COOKIE, `${state}.${verifier}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/x",
    maxAge: 600,
  });
  return res;
}
