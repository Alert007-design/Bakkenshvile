# Opret forestillinger i admin

Skrevet 28-11-2026. Afventer ejerens godkendelse.

## Formål
Personalet skal kunne oprette en ny forestilling direkte på siden, uden at gå
ind i Airtable. Især når et selskab vil have en aften, som ikke findes i
spilleplanen, så der kan tages imod flere selskaber.

## Hvad siden kan
Ny side /admin/forestillinger bag det almindelige personalelogin:

1. En liste over de kommende forestillinger: dato, klokkeslæt, prisgruppe,
   og om den er til salg eller lukket.
2. En formular "Opret forestilling" med:
   - dato og klokkeslæt (forudfyldt med det mest brugte klokkeslæt),
   - prisgruppe (kun de prisgrupper, der findes i billettyperne, så der altid
     er priser),
   - titel og varighed (forudfyldt som en almindelig aften),
   - valget "Til salg på siden" eller "Lukket arrangement (kun selskab)".
3. Efter oprettelsen et link "Opret selskab på denne dato", der åbner
   /admin/selskab med datoen valgt.
4. En knap pr. forestilling, der skifter mellem til salg og lukket.

Forestillingen gemmes som en ny række i Airtable-tabellen Events, præcis som
hvis den var oprettet i hånden. Den dukker op på /book inden for et minut.

## Regler
- Datoen skal ligge i fremtiden. Klokkeslæt skal være gyldigt.
- Findes der allerede en forestilling på samme dato og tid, stopper siden og
  siger det.
- En lukket forestilling er markeret "Udsolgt". Selskabssiden kan allerede
  reservere på udsolgte datoer.
- Siden sletter aldrig en forestilling. Det gøres fortsat i Airtable.

## Det rører
Airtable-tabellen Events (nye rækker og feltet Udsolgt). Ingen ny tabel,
ingen migration, ingen nye miljøvariabler, ingen cron-job, ingen nye mails.
Betaling: en forestilling, der er til salg, kan købes som alle andre.

## Hvad kan gå galt
- En forestilling oprettes "til salg" ved en fejl og bliver solgt. Derfor er
  "Lukket arrangement" valgt på forhånd, og man skal aktivt vælge "Til salg".
- Varselsmailen og stories behandler den nye dato som alle andre datoer.
