import type { ReturStatus } from "@/lib/betalingsretur";

// Fælles besked på /success og /afbrudt efter betaling hos Viva.
export default function ReturBesked({ status, annulleret = false }: { status: ReturStatus; annulleret?: boolean }) {
  if (status.state === "paid") {
    return (
      <div className="confirmation ticket-edge">
        <div className="eyebrow" style={{ color: "var(--bh-gold)" }}>
          Betaling gennemført
        </div>
        <h2 style={{ color: "var(--bh-cream)", marginTop: 8 }}>
          {status.isReorder ? "Tak for din ekstra bestilling!" : "Tak for din booking!"}
        </h2>
        {status.bookingNo && <p className="mono">{status.bookingNo}</p>}
        <p style={{ opacity: 0.8, fontSize: 14 }}>
          {status.isReorder
            ? "Vi har lagt drikkevarerne til din bestilling. Du modtager en bekræftelse på e-mail snarest."
            : "Du modtager dine billetter på e-mail snarest. Vi glæder os til at se dig i Bakkens Hvile."}
        </p>
      </div>
    );
  }

  if (annulleret) {
    return (
      <div className="confirmation ticket-edge">
        <div className="eyebrow" style={{ color: "var(--bh-gold)" }}>
          Betaling afbrudt
        </div>
        <h2 style={{ color: "var(--bh-cream)", marginTop: 8 }}>Du afbrød betalingen</h2>
        <p style={{ opacity: 0.8, fontSize: 14 }}>Der er ikke trukket noget. Du kan roligt prøve igen.</p>
        <p style={{ marginTop: 16 }}>
          <a href="/book" style={{ color: "var(--bh-gold)", fontWeight: 600 }}>
            Tilbage til billetkøb
          </a>
        </p>
      </div>
    );
  }

  return (
    <div className="confirmation ticket-edge">
      <div className="eyebrow" style={{ color: "var(--bh-gold)" }}>
        Vi tjekker din betaling
      </div>
      <h2 style={{ color: "var(--bh-cream)", marginTop: 8 }}>Betalingen er ikke registreret endnu</h2>
      <p style={{ opacity: 0.8, fontSize: 14 }}>
        Det kan tage et par minutter. Får du dine billetter på e-mail, er alt i orden, og du skal ikke gøre mere.
      </p>
      <p style={{ opacity: 0.8, fontSize: 14 }}>
        Har du ikke fået en e-mail inden for en halv time, så skriv til kontor@bakkenshvile.dk, før du prøver at
        købe igen. Så undgår du at betale to gange.
      </p>
    </div>
  );
}
