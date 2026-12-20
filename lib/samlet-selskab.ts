// Hvilke reservationer på én aften er ét samlet selskab?
//
// Ren regnefil. Regler (besluttet af ejeren 20-12-2026):
//  - Samme mailadresse = samme selskab, uanset hvornår der er bestilt. Navnet
//    bruges ikke: to gæster kan sagtens hedde det samme.
//  - En ekstrabillet hører til den reservation, den er udstedt til.
//  - Husets egne adresser samler ikke. De kan stå på fribilletter til gæster,
//    der ikke kender hinanden.

export interface SelskabBooking {
  id: string;
  email: string;
  bookingNo: string;
  /** Feltet "Særlige ønsker"; ekstrabilletter har "hører til BH-…" her. */
  specialRequests: string;
}

const HUSETS_DOMAENE = "@bakkenshvile.dk";
const HOERER_TIL = /^Ekstrabillet\b.*?hører til (BH-[A-Z0-9-]+)/i;

/**
 * Booking-id → selskabets id (id'et på den første booking i listen). Kun
 * bookinger, der er sammen med mindst én anden, er med.
 */
export function samlSelskaber(bookinger: SelskabBooking[]): Map<string, string> {
  const leder = new Map(bookinger.map((b) => [b.id, b.id]));
  const orden = new Map(bookinger.map((b, i) => [b.id, i]));
  const find = (id: string): string => {
    let x = id;
    while (leder.get(x)! !== x) x = leder.get(x)!;
    return x;
  };
  const saml = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)];
    if (x === y) return;
    // Den første i listen er altid selskabets id.
    if (orden.get(x)! < orden.get(y)!) leder.set(y, x);
    else leder.set(x, y);
  };

  const foersteMedMail = new Map<string, string>();
  const medNummer = new Map(bookinger.map((b) => [b.bookingNo.toUpperCase(), b.id]));
  for (const b of bookinger) {
    const mail = b.email.trim().toLowerCase();
    if (mail && !mail.endsWith(HUSETS_DOMAENE)) {
      const foerste = foersteMedMail.get(mail);
      if (foerste) saml(foerste, b.id);
      else foersteMedMail.set(mail, b.id);
    }
    const nr = b.specialRequests.trim().match(HOERER_TIL)?.[1];
    const hoved = nr ? medNummer.get(nr.toUpperCase()) : undefined;
    if (hoved) saml(hoved, b.id);
  }

  const antal = new Map<string, number>();
  for (const b of bookinger) antal.set(find(b.id), (antal.get(find(b.id)) ?? 0) + 1);
  return new Map(bookinger.filter((b) => antal.get(find(b.id))! > 1).map((b) => [b.id, find(b.id)]));
}
