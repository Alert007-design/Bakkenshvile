# Regler for Claude Code i dette repo

## Hvem du arbejder for
- Ejeren er ikke udvikler og kan ikke læse kode. Skriv altid dansk og uden
  fagsprog. Bruger du et fagord, så forklar det i samme sætning.
- Ejeren arbejder i browseren: GitHub, Vercel, Supabase SQL Editor, Airtable,
  Resend og API-leverandørernes konsoller. Alt, ejeren selv skal gøre, skrives
  som klikvejledning: menu, fane, knap, i rækkefølge. Foreslå ikke
  terminalkommandoer til ejeren.
- Skeln altid tydeligt mellem det, du har verificeret (kørt, testet, læst i
  koden), og det, du antager. Skriv "verificeret" eller "antagelse".
- Skriver ejeren "Stop", så stop øjeblikkeligt, forklar hvad der er sket, og
  hvordan det rulles tilbage.

## Fast arbejdsgang ved større funktioner: Plan → Tests → Byg → Pull request
1. Plan først. Ret ingen filer, før ejeren har godkendt planen. Planen siger:
   hvilke filer ændres, i hvilken rækkefølge, hvad kan gå galt, og om det rører
   betaling, persondata, database, cron eller udsendelse af mails.
2. Tests først. Skriv automatiske tests, inkl. fejlsituationer, som fejler nu.
   Byg derefter funktionen, indtil de består.
3. Kør alle tests og et lokalt build, før du melder færdig. Kan noget ikke
   testes lokalt, så sig det ligeud. Skriv aldrig "virker" om noget, du ikke
   har kørt.
4. Én funktion ad gangen, én gren og ét pull request pr. funktion. Ved
   opgaver i flere trin: stop efter hvert trin og vent på, at trinnet er flettet.
Små rettelser (stavefejl, en enkelt tekst) kræver ikke plan og tests, men
stadig gren og pull request.

## Git
- Commit aldrig direkte til main, og push aldrig til main.
- Ejeren fletter ikke selv. I en cloud-session opretter og fletter Claude selv
  pull requestet, når tests og build er grønne, med de undtagelser, der står
  under "Kræver udtrykkelig godkendelse" og "Pull requests og fletning".
  Lokalt (uden GitHub CLI) pushes grenen, og ejeren får at vide, at den
  flettes fra en cloud-session.
- Midlertidige testscripts og forsøgsfiler slettes, før du committer. Afslut
  altid med git status, og skift tilbage til main.
- Ret kun de filer, opgaven handler om. Ser du andre fejl, så nævn dem, men
  ret dem ikke uopfordret.

## Kræver udtrykkelig godkendelse af HVER ændring (også ved auto-accept)
- Betaling (Viva, Stripe) og alt, der rører priser eller abonnementer.
- Persondata: abonnenter, kunder, e-mailadresser, Facebook-brugere, logfiler
  med personoplysninger.
- Automatiske svar eller opslag på Facebook og andre sociale medier.
- Databasemigrationer og enhver ændring af tabeller eller felter.
- Cron-jobs, miljøvariabler og login-/adgangskode.
- Alt, der kan sende mail til rigtige modtagere.

## Må aldrig ske
- Kør aldrig destruktive databasekommandoer (drop schema, drop table, truncate,
  delete uden where). Er en sådan nødvendig, så skriv SQL'en til ejeren med en
  tydelig advarsel og en påmindelse om at eksportere data først. Ejeren kører
  den selv.
- Skriv aldrig nøgler, adgangskoder eller tokens i repoet, i commits, i logs
  eller i chatten. Hemmeligheder hører hjemme i Vercels miljøvariabler.
- Opret ikke nye betalte tjenester, og foreslå ikke opgraderinger, medmindre
  ejeren beder om det. Foreslå aldrig automatisk genopfyldning af saldo hos en
  API-leverandør. Den forudbetalte saldo er loftet over forbruget.
- Omgå aldrig adgangsbegrænsninger: robots.txt, ai.txt, login-krav,
  betalingsmure eller en tjenestes vilkår. Gæt ikke feed- eller API-adresser;
  verificér dem med et rigtigt kald.
- Byg ikke login eller adgangsstyring om uden en udtrykkelig opgave om det.

## Drift og omkostninger
- Projekterne kører på Vercel Pro. Tilføj eller ændr aldrig cron-jobs eller
  kørselstid (maxDuration) uden ejerens udtrykkelige godkendelse, og sig altid,
  hvad ændringen ca. betyder for forbruget hos Vercel og hos AI-leverandørerne.
- Hvert kald til en AI- eller billed-API koster penge. Tilføj ikke nye kald,
  løkker eller genforsøg uden at sige, hvad det ca. betyder for forbruget.
- Fejl må ikke sluges i stilhed. Fejl i planlagte jobs skal kunne ses af
  ejeren på projektets status-/adminside.

## Dokumentationsopslag (Context7)
- Er MCP-serveren Context7 tilgængelig, så brug den til at slå aktuel
  dokumentation op, før du skriver eller retter kode mod et bibliotek eller en
  ekstern API (Next.js, Supabase, Vercel, Resend, Airtable, Anthropic, OpenAI
  m.fl.). Stol ikke på hukommelsen for API-detaljer og versionsforskelle.
- Send aldrig nøgler, persondata eller projektets egne data med i et opslag.
- Er Context7 ikke tilgængelig, så sig det, og brug den officielle
  dokumentation i stedet.

## Sådan afslutter du en opgave
Skriv en kort opsummering på dansk med disse punkter:
1. Hvad der er ændret, og hvilke filer.
2. Hvad der er testet og hvordan, og hvad der IKKE kunne testes.
3. Om pull requestet er flettet og ude på siden. Hvad ejeren selv skal gøre
   i browseren, som klikvejledning: nye
   miljøvariabler i Vercel, SQL der skal køres i Supabase SQL Editor, felter i
   Airtable.
4. Hvordan ændringen rulles tilbage.

# Om dette projekt

**Hvad det er:** Ét Next.js-site for Bakkens Hvile på Dyrehavsbakken. Forside,
billetkøb (`/book`), genbestilling (`/genbestil`), gavekort (`/gavekort`),
QR-bordbestilling (`/bord/[nummer]`) og interne personalesider (`/funktioner`,
`/bar`, `/admin`, `/admin/qr`, `/admin/fribillet`) bag ét fælles login i
`middleware.ts`.

**Adresse:** kører i dag på `bakkenshvile.vercel.app` (standardværdien for
`SITE_URL` i `lib/site-url.ts`). Kommende domæne er `bakkenshvile.dk`. Det gamle
`www.bakkenshvile.dk` må aldrig sættes som `SITE_URL` — så peger QR-koderne
forkert.

**Teknologi:** Next.js 14 (App Router), React 18, TypeScript. Tests i Vitest
(`npm test`). Betaling udelukkende via Viva.com Smart Checkout; Stripe er
udfaset og ligger som død kode. Mail sendes via Resend.

**Hvor data ligger:** to steder. Airtable rummer forestillinger, billettyper,
tilvalg, kunder og bookinger. En Postgres-database rummer `hall_state`,
`orders`, `order_lines`, `ticket_payments` og `gift_cards`. Postgres tilgås med
`@vercel/postgres` via `POSTGRES_URL`; databasen ligger hos **Neon** gennem
Vercels Storage-integration — ikke Supabase. Når reglerne ovenfor nævner
"Supabase SQL Editor", er det Neons Query-fane i Vercel, der menes her.

**Migrationer** køres ikke automatisk. Ejeren kører dem selv i databasens
Query-fane i nummerorden. Alle fire i `migrations/` (001–004) er kørt mod
produktionsdatabasen, verificeret 15-09-2026. Fremgangsmåde med klikvejledning:
`docs/koer-migration-004.md`.

**Cron:** `vercel.json` indeholder to job: `/api/cron/varsel` med `0 8 * * *`
(08:00 UTC, varselmail to dage før show) og `/api/cron/stories` med
`25 * * * *` (stories på Facebook og Instagram kl. 8.25 og 16.25 dansk tid, og
morgenens story som opslag på X, styret af `X_TILSTAND`;
ruten gør intet i de øvrige timer). Begge sætter `maxDuration = 60`. Tilføj
aldrig flere jobs uden ejerens godkendelse.

**Krav, før et planlagt job eller en ny miljøvariabel meldes færdig**
(indført 16-11-2026, efter at stories ikke kørte, fordi `CRON_SECRET` aldrig
var lagt ind i Vercel):
1. Kontrollér i Vercel (Settings → Environment Variables), at ALLE variabler,
   som ruten læser, findes i Production – også `CRON_SECRET`. Uden den afviser
   ruterne hvert kald, og intet virker.
2. Udrul og vent på den første rigtige kørsel. Bekræft i Vercels runtime-log,
   at jobbet faktisk har kørt (stories skriver en linje "Stories <dato>
   <tidspunkt>: ..."), og at opslaget/mailen er gået ud. Først derefter må
   opgaven meldes færdig over for ejeren.
3. Opdatér denne fil og `env.example`, når der kommer et nyt job eller en ny
   variabel.

**Miljøvariabler** (kun navne; fuld kommenteret liste i `env.example`):
`AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `RESEND_API_KEY`, `EMAIL_FROM`,
`STAFF_PASSWORD`, `STAFF_SESSION_SECRET`, `CRON_SECRET`, `SITE_URL`,
`TABLE_QR_SECRET`, `TABLE_TOKEN_VERSION`, `VIVA_ENV`, `VIVA_CLIENT_ID`,
`VIVA_CLIENT_SECRET`, `VIVA_MERCHANT_ID`, `VIVA_API_KEY`, `VIVA_WEBHOOK_TOKEN`,
`VIVA_SOURCE_CODE_TICKETS`, `VIVA_SOURCE_CODE_GAVEKORT`,
`VIVA_SOURCE_CODE_TABLE`, `VIVA_SOURCE_CODE`, `TICKETS_LIVE`, `GAVEKORT_LIVE`,
`TABLE_ORDERING_ENABLED`, `TABLE_ORDERING_LIVE`, `SALES_REGISTRATION`,
`SELSKAB_AUTO_ANNULLERING`, `X_TILSTAND`, `X_CLIENT_ID`, `X_CLIENT_SECRET`,
`X_KONTO`, `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_TEST_EVENT_CODE`,
`META_API_VERSION`,
`POSTGRES_URL`, `POSTGRES_URL_NON_POOLING`.

**Meta-pixel** (`lib/meta`, indført 12-12-2026): uden `META_PIXEL_ID` er alt
slået fra. Med den vises et cookie-banner, og pixelen indlæses kun efter
»Accepter«. Ved samtykke gemmes sporing i Airtable-feltet »Meta-sporing« på
bookingen, og webhooken melder billetkøbet til Meta (Conversions API, kræver
`META_CAPI_TOKEN`) med event-id `billet-<ordrekode>`, samme id som
kvitteringssiden bruger, så købet tælles én gang.

**Livebetaling er spærret pr. flow** (fejler lukket). `VIVA_ENV=live` kræver
`TICKETS_LIVE=true` for billetter, `GAVEKORT_LIVE=true` for gavekort og
`TABLE_ORDERING_LIVE=true` for bordbestilling. De tre er uafhængige. Viva-
webhooken er ét fælles endpoint for alle flows og må ikke duplikeres.

**Forældet dokumentation — stol ikke på disse steder:**
- `README.md` nævner ikke gavekortet i sidelisten, mangler `GAVEKORT_LIVE` i
  afsnittet om live-spærring, og skriver stadig, at livebetaling af
  bordbestilling kræver "en lovlig kasseløsning". Det krav er fjernet.
- `docs/go-live-tjekliste.md` punkt 7 siger, at der ikke findes en
  gavekortfunktion. Den findes. Punkt 5 om biografier er delvist udført.
- `docs/projektbeskrivelse.md` beskriver Stripe og `PAYMENT_PROVIDER`
  historisk; de gælder ikke længere.
- UBEKRÆFTET: Vercel-planen (Pro) og `bakkenshvile.dk` som live-domæne kan ikke
  verificeres i repoet.

Modsiger dokumentationen denne fil, gælder denne fil.

<!-- FASTE REGLER START -->
# Faste regler for arbejdet med Morten

Et projekts egne regler i samme fil går forud for disse faste regler, hvis
de peger forskellige veje. Siger et projekt fx, at der aldrig må pushes
direkte til main, gælder det.

## Om mig
Jeg har ingen kodeerfaring. Forklar alt på almindeligt dansk uden fagsprog. Når
jeg selv skal gøre noget (Airtable, Vercel, Meta, Stripe, one.com osv.), så giv
mig en klik-for-klik-vejledning. Stil spørgsmål, hvis noget er uklart, frem for
at gætte.

## Fast rækkefølge ved enhver større funktion: Plan → Tests → Byg → Push
1. PLAN FØRST. Ret ikke i nogen filer, før jeg har godkendt en plan. Planen
   skal vise: hvilke filer der ændres, i hvilken rækkefølge, hvad der kan gå
   galt, og om det rører ved betaling, persondata eller noget, der sender
   automatisk til andre mennesker.
2. TESTS FØR KODE. Skriv automatiske tests først, inkl. fejlsituationer. De
   skal fejle fra start. Byg derefter funktionen, indtil alle tests består.
3. AFSLUT SIKKERT. Kør typecheck, lint og build. Kun hvis alt består: commit
   med en kort dansk besked og push til GitHub. Vercel bygger derefter selv.
   Mind mig om at tjekke den rigtige side, når den er ude.
Små rettelser (tekst, farver, en enkelt fejl) kræver ikke hele forløbet, men
sig altid kort, hvad du ændrer, før du gør det.

## Særlig forsigtighed
Ved betaling (Viva), persondata og alt, der svarer automatisk på Facebook:
ingen auto-accept. Vis hver ændring, og vent på mit ja.

## Mit miljø (gælder kun lokalt på min pc)
Node ligger i C:\ft\node, npm bruger C:\ft\npm-cache og C:\ft\npm-global.
Programmer må kun køre fra C:\ft. PowerShell kører i begrænset sprogtilstand,
så filer skrives med skriveværktøjet, ikke med scripts. Tests (vitest) kan
ikke køres her, fordi Node ikke må starte esbuild.exe – kør typecheck, lint og
build lokalt, og kør tests i en cloud-session. GitHub CLI findes ikke her,
så pull requests kan hverken oprettes eller flettes lokalt (se næste afsnit).

## Pull requests og fletning
Jeg fletter ikke selv på github.com. Gør så meget som muligt selv, så jeg
ikke skal tage tekniske trin og risikere fejl.
- I en cloud-session (claude.ai/code): opret selv pull requestet, kør tests,
  og flet det, når typecheck, lint, build og tests er grønne. Følg bagefter
  udrulningen på Vercel, og sig til, når ændringen er ude, eller hvad der
  fejlede.
- Lokalt på min pc: push grenen, og skriv kort, at den flettes fra en
  cloud-session. Bed mig ikke om at oprette eller flette pull requests.
- Spørg mig først og vent på et klart ja, før du fletter noget, der rammer
  rigtige brugere: udsendelse af mails eller sms, tilmelding, samtykke,
  privatlivspolitik og persondata, afmelding og sletning, betaling, at gøre
  en side offentlig eller pege et domæne over, og sletning af data.
  Almindelige rettelser, jeg har bedt om, fletter du uden at spørge.
- Fejler tests eller build, flettes der ikke.

## Når noget går galt
Stop. Forklar, hvad der er sket, og hvordan vi ruller tilbage, før du gør mere.

## Planen ligger i filer, så en ny session kan fortsætte
Ved enhver større funktion oprettes mappen `plan/` i repoet med tre filer:
- `plan/SPEC.md` – hvad funktionen skal kunne, skrevet på dansk, før der
  skrives kode. Jeg godkender den først.
- `plan/OPGAVER.md` – specifikationen brudt ned i små opgaver i rækkefølge,
  med en afkrydsning [ ] foran hver. Hver opgave skal kunne bygges og
  kontrolleres for sig.
- `plan/STATUS.md` – tre linjer: hvad der er færdigt, hvad der er i gang,
  og hvad der mangler. Opdateres hver gang en opgave er færdig.
Byg én opgave ad gangen. Afkryds den i OPGAVER.md, når den er bygget og
kontrolleret (typecheck, lint, build; tests i cloud-sessionen). Start altid
en ny session med at læse plan/STATUS.md og plan/OPGAVER.md og fortsæt, hvor
den forrige slap. Når funktionen er helt færdig og pushet, slettes mappen.

## Sprog i alt, der vises for mennesker
Alt, der kan læses af andre end mig – tekster på sider, knapper,
fejlmeddelelser, mails, nyhedsbreve, opslag – skrives på korrekt, naturligt
dansk. Det må ikke kunne ses, at en AI har været med. Derfor:
- Ingen opremsninger i tre for rytmens skyld. Skriv det antal, der er.
- Ingen "ikke blot X, men Y"-konstruktioner.
- Ingen hype-ord: banebrydende, revolutionerende, sømløs, kraftfuld,
  effektiv (som fyldord), i dag mere end nogensinde, i en verden hvor.
- Ingen afslutninger af typen "Klar til at komme i gang?" eller "Lad os".
- Ingen lange tankestreger (—). Brug kort tankestreg med mellemrum ( – ),
  og brug den sjældent.
- Ingen overskrifter, der er spørgsmål, og ingen punktopstillinger i tekst,
  der skal læses som almindelig prosa.
- Ingen anglicismer: "dykke ned i", "italesætte", "navigere" (om andet end
  skibe), "udfordring" i stedet for problem, "tage ejerskab".
- Variér sætningslængden. En lang sætning må gerne følges af en helt kort.
- Konkrete tal og navne frem for "mange", "en række", "diverse".
- Teknisk tekst (kode, kommentarer, commits) må være kort og nøgtern, men
  stadig dansk.
<!-- FASTE REGLER SLUT -->
