# Gavekort i billetkøbet

Skrevet og godkendt af ejeren 28-11-2026, med de to svar nedenfor.

## Hvad funktionen skal kunne

På /book kan kunden skrive en gavekortkode og trække gavekortets værdi fra
købet. Det gælder både de nye koder (BH-XXXX-XXXX) og de 32 gamle koder fra
det gamle billetsystem, som blev lagt ind i gift_cards 31-10-2026 (fx
8376-C525).

1. Under betalingen er der et felt "Gavekort" med knappen "Brug". Serveren
   slår koden op og svarer med det beløb, der er tilbage. Er koden ukendt,
   udløbet, brugt eller ikke betalt, får kunden en kort besked.
2. Beløbet trækkes fra hele købet: billetter, gebyr og drikkevarer.
   Fradraget er det mindste af gavekortets restbeløb og købets total.
3. Er der et restbeløb at betale, sendes kunden til Viva med det beløb.
   Dækker gavekortet hele købet, er der ingen Viva-betaling. Bookingen
   markeres betalt med det samme, pladserne sælges, og billetten sendes.
4. Et gavekort kan kun bruges én gang på hjemmesiden. Er det større end
   købet, kan resten kun bruges i baren under forestillingen (ejerens svar).
   Siden opfordrer derfor kunden til at bruge hele beløbet, fx på drikkevarer.
5. Flere gavekort kan kombineres i ét køb, højst 5 (ejerens svar).
6. Gavekortets beløb holdes, mens kunden betaler hos Viva, så det ikke kan
   bruges to gange samtidig. Lykkes betalingen, bliver fradraget endeligt.
   Fejler eller udløber den, frigives beløbet igen, ligesom pladserne.
7. Billetmailen, kvitteringen og salgsmailen til kontoret viser
   "Betalt med gavekort" og beløbet. Bookingen i Airtable får beløbet i en
   note, så kontoret kan se det.
8. /admin/gavekort viser, hvilke bookinger kortet er brugt på, og resten til
   baren. "Markér som brugt" virker som i dag og bruges, når resten er
   indløst i baren.
9. Linjen om gavekort på /gavekort og i handelsbetingelserne rettes, så den
   siger, at gavekortet kan bruges direkte ved billetkøb.

Ikke med i denne omgang: gavekort ved genbestilling af drikkevarer
(/genbestil), ved store selskaber og i QR-bestilling ved bordet.

## Filer, der ændres (i denne rækkefølge)

1. `migrations/011_gavekort_brug.sql` (ny): tabellen gift_card_redemptions
   med kode, booking, beløb, status (holdt, brugt, frigivet) og tidspunkt,
   samt kolonnen gift_card_ore på ticket_payments. Ejeren kører den selv i
   Neons Query-fane. Ingen eksisterende rækker ændres.
2. `lib/gift-cards.ts`: restbeløb, hold, gør endeligt, frigiv.
3. `lib/ticket-checkout.ts`: fradraget i prisberegningen.
4. `app/api/gavekort/tjek/route.ts` (ny): slår en kode op til feltet på
   /book, med en grænse for antal forkerte forsøg.
5. `app/api/checkout/route.ts`: fradrag, hold og køb uden Viva, når
   gavekortet dækker alt.
6. Fuldførelsen af et betalt billetkøb flyttes fra webhooken til en fælles
   funktion i `lib/`, så den samme kode bruges med og uden Viva.
7. `app/api/table-orders/viva/webhook/route.ts`: gør fradraget endeligt eller
   frigiver det.
8. Billetmail, kvittering og salgsmail: linjen "Betalt med gavekort".
9. `app/book/...`: feltet på siden.
10. `app/admin/gavekort/...`: restbeløb og brug.
11. Tekster på /gavekort og i `lib/legal-content.ts`.

## Det rører

- **Betaling:** ja. Beløbet, kunden betaler hos Viva, bliver mindre.
- **Database:** ja, én ny migration (kun tilføjelser).
- **Persondata:** nej, ud over det bookingen allerede gemmer.
- **Mails:** ja, billetmailen, kvitteringen og salgsmailen får en ny linje.
- **Cron:** nej. Holdte gavekortbeløb frigives samme sted som pladserne.

## Hvad kan gå galt

- **Gætning af koder.** En åben opslagsrute kan bruges til at gætte koder. De
  gamle koder har kun 8 tegn med tal og A-F. Derfor en grænse: højst 10
  forkerte forsøg pr. time fra samme netforbindelse, gemt i databasen.
- **Brugt to gange.** To køb med samme kode på samme tid. Forhindres ved, at
  beløbet holdes i databasen i én handling, før kunden sendes til Viva.
- **Viva-beløb og forventet beløb passer ikke.** Beløbskontrollen i webhooken
  skal regne med beløbet efter fradrag. Dækkes af tests.
- **Annullering.** Annulleres en booking, der er betalt med gavekort, sættes
  beløbet ikke automatisk tilbage på kortet. Kontoret skal gøre det. Det
  står i salgsmailen.
- **Migrationen er ikke kørt.** Så slår gavekortfeltet fejl, og kunden får
  besked om at betale uden gavekort. Billetkøbet uden gavekort virker som i
  dag.

## Tilbagerulning

Pull requestet kan rulles tilbage i GitHub. Tabellen og kolonnen fra
migrationen kan blive liggende uden at gøre skade.
