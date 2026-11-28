import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyStaffSession, STAFF_COOKIE_NAME } from "@/lib/staff-auth";
import ForestillingerClient from "./ForestillingerClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

// Personalets side til at oprette nye forestillinger. Bag den fælles
// login-session (middleware håndhæver den også). Data hentes af klienten.
export default function ForestillingerPage() {
  let session = null;
  try {
    session = verifyStaffSession(cookies().get(STAFF_COOKIE_NAME)?.value);
  } catch {
    session = null;
  }
  if (!session) redirect("/login?next=/admin/forestillinger");
  return <ForestillingerClient csrf={session.csrf} />;
}
