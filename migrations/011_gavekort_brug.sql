-- Gavekort i billetkøbet (plan/SPEC.md, godkendt af ejeren 28-11-2026).
-- Kun tilføjelser: ingen eksisterende rækker eller kolonner ændres.
--
-- gift_card_redemptions: én række pr. gavekort brugt i et billetkøb på
-- hjemmesiden. Beløbet holdes (held), mens kunden betaler hos Viva, og bliver
-- endeligt (used), når betalingen er gennemført, eller frigives (released),
-- hvis den fejler eller udløber.
--
-- Et gavekort kan kun bruges ÉN gang på hjemmesiden. Et restbeløb kan derefter
-- kun bruges i baren. Det håndhæves af det unikke indeks nedenfor: der kan
-- højst være én holdt eller brugt række pr. kode, også ved to samtidige køb.
CREATE TABLE IF NOT EXISTS gift_card_redemptions (
  id          bigserial PRIMARY KEY,
  code        text NOT NULL,
  booking_id  text NOT NULL,
  booking_no  text NOT NULL,
  payment_ref text NOT NULL,
  amount_ore  bigint NOT NULL CHECK (amount_ore > 0),
  status      text NOT NULL DEFAULT 'held'
              CHECK (status IN ('held','used','released')),
  held_until  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  settled_at  timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS gift_card_redemptions_online_once
  ON gift_card_redemptions (code) WHERE status IN ('held','used');

CREATE INDEX IF NOT EXISTS gift_card_redemptions_ref_idx
  ON gift_card_redemptions (payment_ref);

-- Den del af et billetkøb, der er betalt med gavekort. expected_total_ore er
-- fortsat det beløb, kunden betaler hos Viva (0, når gavekortet dækker alt).
ALTER TABLE ticket_payments ADD COLUMN IF NOT EXISTS gift_card_ore bigint NOT NULL DEFAULT 0;

-- Forkerte forsøg på at slå en gavekortkode op, så koder ikke kan gættes.
-- Gemmer kun en envejs-hash af netforbindelsens adresse, aldrig selve adressen.
CREATE TABLE IF NOT EXISTS gift_card_lookup_failures (
  id         bigserial PRIMARY KEY,
  ip_hash    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gift_card_lookup_failures_ip_idx
  ON gift_card_lookup_failures (ip_hash, created_at);
