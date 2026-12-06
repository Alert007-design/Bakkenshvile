# Morgenens story som opslag på X – specifikation

Status: plan godkendt af Morten 6/12-2026.

## Formål
Kl. 8.25 lægges dagens story på Facebook og Instagram. Samme billede lægges nu også
som et almindeligt opslag på @BakkensHvile på X. Eftermiddagens story kommer ikke på X.
Mortens egen X-udviklerkonto og kreditter bruges, med en ny app "Bakkens Hvile".

## Indhold
Samme høje billede som storyen. Kort tekst uden link (linket står i profilen):
- nedtælling til jubilæet: »Om N dage begynder jubilæumssæsonen i Bakkens Hvile. 150 år med bakkesangerinderne, 1877–2027.«
- almindelig nedtælling: »Om N dage åbner Bakkens Hvile igen.«
- i aften: »I aften kl. 20.00 i Bakkens Hvile. Velkommen.«
Andre typer lægges ikke på X.

## Sikkerhed og drift
- X_TILSTAND: fra (standard), kladde (teksten vises i loggen, intet sendes), live.
- Kun når storyen selv er live, kommer den på X. Højst ét X-opslag pr. dag (story_log).
- Fejler X, påvirkes Facebook og Instagram ikke. Fejl prøves ikke igen og vises på /admin/stories.
- Adgang: OAuth 2.0 med PKCE (OAuth 1.0a er lukket for nye apps og udfases 31/1-2027).
  Kontoens ejer forbinder én gang via /admin/stories. Nøglerne gemmes i x_forbindelse
  og fornyes automatisk. Kun kontoen i X_KONTO (standard BakkensHvile) accepteres.
- Pris: 0,015 dollar pr. opslag uden link, ca. 0,45 dollar om måneden.
