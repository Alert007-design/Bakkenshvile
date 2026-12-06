-- X: morgenens story som almindeligt opslag på @BakkensHvile.
--
-- 1) story_log må nu også rumme platformen 'x' (én række pr. dag, ligesom
--    Facebook og Instagram, så der højst kommer ét opslag om dagen).
-- 2) x_forbindelse gemmer adgangen til X-kontoen (OAuth 2.0). X giver en
--    adgangsnøgle, der kun holder et par timer, og en fornyelsesnøgle, som
--    skiftes ud, hver gang den bruges. Derfor skal de ligge i databasen og
--    ikke i Vercel. Tabellen har altid højst én række (id = 1).
--
-- Kan køres flere gange uden skade.

ALTER TABLE story_log
  DROP CONSTRAINT IF EXISTS story_log_platform_check,
  ADD CONSTRAINT story_log_platform_check
    CHECK (platform IN ('facebook','instagram','x'));

CREATE TABLE IF NOT EXISTS x_forbindelse (
  id              integer PRIMARY KEY CHECK (id = 1),
  konto           text NOT NULL,
  adgang          text NOT NULL,
  adgang_udloeber timestamptz NOT NULL,
  fornyelse       text NOT NULL,
  opdateret       timestamptz NOT NULL DEFAULT now()
);
