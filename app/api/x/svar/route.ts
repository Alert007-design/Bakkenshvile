// X sender ejeren hertil efter godkendelsen. Ligger uden for personale-
// værnet, fordi login-cookien (SameSite=Strict) ikke følger med fra x.com.
// Adgangen sikres i stedet af cookien fra /api/admin/x/forbind: "state" skal
// stemme, og kun den browser, der startede forbindelsen, har PKCE-koden.
// Kun den konto, der står i X_KONTO (standard @BakkensHvile), gemmes.

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";
import { bytKode, gemForbindelse, laesXIndstillinger } from "@/lib/stories/x";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "bh_x_forbind";

function side(titel: string, tekst: string, status = 200): NextResponse {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const html = `<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)}</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#222"><h1 style="font-size:22px">${esc(titel)}</h1><p>${esc(tekst)}</p><p><a href="/admin/stories">Tilbage til stories</a></p></body></html>`;
  const res = new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  res.cookies.set(COOKIE, "", { path: "/api/x", maxAge: 0 });
  return res;
}

function ens(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (q.get("error")) return side("X blev ikke forbundet", "Godkendelsen hos X blev afbrudt. Prøv igen fra stories-siden.", 400);

  const kode = q.get("code") ?? "";
  const state = q.get("state") ?? "";
  const cookie = req.cookies.get(COOKIE)?.value ?? "";
  const punkt = cookie.indexOf(".");
  const forventet = punkt > 0 ? cookie.slice(0, punkt) : "";
  const verifier = punkt > 0 ? cookie.slice(punkt + 1) : "";
  if (!kode || !state || !forventet || !verifier || !ens(state, forventet)) {
    return side("X blev ikke forbundet", "Forbindelsen kunne ikke bekræftes. Start forfra med knappen på stories-siden, i samme browser.", 400);
  }

  const i = laesXIndstillinger(process.env);
  try {
    const f = await bytKode(i, kode, verifier, `${siteUrl()}/api/x/svar`);
    if (f.konto.toLowerCase() !== i.konto.toLowerCase()) {
      return side(
        "Forkert X-konto",
        `Du var logget ind som @${f.konto}. Log ud af X, log ind som @${i.konto}, og prøv igen.`,
        400
      );
    }
    await gemForbindelse(getDb(), f);
    console.info(`X: forbundet som @${f.konto}`);
    return side("X er forbundet", `Bakkens Hvile kan nu lægge opslag op som @${f.konto}. Om de faktisk lægges op, styres af X_TILSTAND i Vercel.`);
  } catch (e) {
    console.error("X: forbindelsen mislykkedes", e instanceof Error ? e.message : "");
    return side("X blev ikke forbundet", e instanceof Error ? e.message : "Ukendt fejl", 500);
  }
}
