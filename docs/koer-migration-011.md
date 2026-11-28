# Kør migration 011 (gavekort i billetkøbet) – klik for klik

`migrations/011_gavekort_brug.sql` gør det muligt at bruge gavekort i
billetkøbet på /book. Den tilføjer to nye tabeller og én ny kolonne. Ingen
eksisterende gavekort, bookinger eller betalinger ændres. Den kan køres igen
uden skade.

Kør den, FØR pull requestet med gavekort i billetkøbet flettes.

1. Gå til <https://console.neon.tech>, og klik **Continue with Vercel**. Brug
   koden fra Adgangskoder-appen, hvis den beder om det.
2. Vælg databasen **bakkenshvile-db**, og klik **SQL Editor** i menuen til
   venstre.
3. Åbn `migrations/011_gavekort_brug.sql` i GitHub, og kopiér hele filens
   indhold.
4. Sæt teksten ind i feltet, og klik **Run**.

## Bekræft, at det virkede

Kør denne i samme felt:

```sql
SELECT
  (SELECT count(*) FROM information_schema.tables
    WHERE table_name IN ('gift_card_redemptions', 'gift_card_lookup_failures')) AS tabeller,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'ticket_payments' AND column_name = 'gift_card_ore') AS kolonne;
```

Der skal stå **tabeller 2** og **kolonne 1**.
