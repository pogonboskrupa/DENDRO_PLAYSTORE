# Odluke (ADR-lite)

Kratko: šta je odlučeno, zašto, i šta bi promijenilo odluku. Novije odluke idu na dno.

## D1 — Clean-room razvoj, bez koda iz US-SUME
**Odluka:** ništa se ne kopira iz firminog repoa; funkcije se pišu ispočetka prema specifikaciji iz PLAN.md.
**Zašto:** vlasništvo nad postojećim kodom nije pismeno riješeno (PLAN §7.3). Clean-room uklanja taj rizik i izbjegava prenos monolita.
**Revidirati:** kad postoji pisana dozvola/licenca firme; tada se pojedini moduli (npr. retrace filter) mogu portirati s testovima.

## D2 — Capacitor 8 + TypeScript (strict) + Vite
**Zašto:** Vite pakuje sve biblioteke lokalno (nema CDN-a → nema "remote code" rizika, PLAN §6.6); strogi TS hvata greške u podatkovnom sloju gdje korisnik nema server za oporavak; Capacitor daje održavan Android shell i olakšava godišnji targetSdk upgrade.
**Verzija:** linija 8.x, ne 9.0.0 (izašla 2 dana prije početka). Minimum `@capacitor/android` 8.6.3 — 8.3.5–8.4.2 imaju critical advisory GHSA-rvm3-566m-v7fv.
**Kompromis:** dodatni build korak; WebView performanse iste kao prije.

## D3 — Snimanje bez `ACCESS_BACKGROUND_LOCATION`
**Odluka:** vlastiti `LocationService` s `foregroundServiceType="location"`, pokreće se samo na korisnikov dodir "Snimaj trag".
**Zašto:** dok foreground servis radi, aplikacija se tretira kao foreground za lokaciju i snimanje radi sa ugašenim ekranom. Izbjegava se najstroži Play pregled (video + deklaracija za pozadinsku lokaciju).
**Zašto platformski `LocationManager`, a ne Play Services:** radi i na uređajima bez GMS-a (Huawei), nema dodatne zavisnosti ni Data safety implikacija.
**Otvoreno (Faza 2):** native on-disk journal za fixeve dok WebView nije živ; oporavak nakon ubijanja procesa.

## D4 — IndexedDB (idb) za podatke, localStorage samo za postavke
**Zašto:** localStorage kvota (~5 MB) je u US-SUME već pucala. Migracije su append-only niz (`src/core/storage/migrations.ts`); verzija baze = broj migracija.
**Pravilo:** objavljena migracija se nikad ne mijenja.

## D5 — Bez online podloga karte u v1 (za sada)
**Odluka:** `ONLINE_BASEMAPS` je prazan. Karta bez podloge dok se ne uvede uvoz MBTiles (Faza 2) ili licencirani provajder.
**Zašto:** OSM standard, Esri, Google, Bing nisu legalni za plaćenu app bez ugovora (PLAN §7.1). `check:policy` blokira te hostove u kodu.
**Potrebna odluka vlasnika:** koji provajder (npr. MapTiler) i plan; ključ se ograničava na applicationId.

## D6 — INTERNET dozvola ostaje
**Zašto:** buduća licencirana podloga i DEM preuzimanje je traže. CSP (`connect-src 'self'`) trenutno blokira svaki vanjski zahtjev, a e2e test pada ako aplikacija išta pošalje van.
**Alternativa:** ukloniti je za maksimalnu privatnost ("bez interneta" u opisu), ali tada nema online podloga ni preuzimanja paketa.

## D7 — Android Auto Backup ostaje uključen (`allowBackup=true`)
**Zašto:** korisnici nemaju server; Googleov sistemski backup je jedina automatska zaštita od gubitka telefona. Kako se Android backup tretira u Data safety obrascu, provjeriti u Play Help prije popunjavanja (ne tvrditi "No data collected" bez toga).
**Revidirati:** ako baza preraste 25 MB (limit Auto Backupa) → `dataExtractionRules` + ručni ZIP backup (Faza 2).

## D8 — applicationId `com.bihsumar.app`
**Status:** privremen dok se ne potvrdi domen/ime. Mijenja se u `src/config/app.ts` + `android/app/build.gradle` (namespace, applicationId) + Java paket; `check:policy` provjerava podudaranje. **Nakon prvog uploada na Play ne može se mijenjati.**

## D9 — Release: R8 uključen, potpisivanje iz `android/keystore.properties` (van gita)
CI pravi samo nepotpisan AAB/debug APK — upload ključ nikad ne ide u CI ni repo.

## D10 — Native journal je izvor istine dok traje snimanje (Faza 2)
**Odluka:** `LocationService` svaki fix prvo upisuje u `filesDir/track-journal/<trackId>.log` (flush po fixu, fsync svakih 15), pa tek onda javlja JS-u. Konfiguracija je u `SharedPreferences`, servis je `START_STICKY`.
**Zašto:** WebView i proces mogu umrijeti u bilo kom trenutku (Xiaomi/Samsung battery manageri). IndexedDB je projekcija journala: jedinstveni indeks `[trackId, seq]` čini replay idempotentnim, a journal se briše tek nakon uspješnog drainanja.
**Ograničenje:** nakon reboota servis se ne pokreće sam (nema BOOT receivera); trag se finalizira kao "prekinut" pri sljedećem otvaranju.

## D11 — Offline pločice serviraju se natively kroz `BridgeWebViewClient`
**Zašto:** MBTiles fajlovi imaju više GB; ne smiju kroz JS memoriju ni bridge (base64). Isti origin (`https://localhost/_offline_tiles/…`) znači i da se DEM pikseli mogu čitati iz canvasa bez CORS problema. Uvoz ide kroz SAF (`ACTION_OPEN_DOCUMENT`), bez ikakve storage dozvole.
**Rizik:** Capacitor može promijeniti `BridgeWebViewClient` API pri major upgradeu — pokriveno ručnim testom na uređaju.

## D12 — Validacija svih ulaznih fajlova kroz zod
GPX/KML/KMZ/GeoJSON i backup ZIP su nepovjerljiv ulaz (dijele se preko Vibera/maila). Loši objekti se preskaču i broje; backup se odbija cijeli ako ijedan zapis nije validan, prije bilo kakvog upisa. Zip-bomb zaštita provjerava broj i deklarisane veličine prije inflate-a.

## D13 — Fotografije: re-encode u JPEG ≤ 2048 px
Smanjuje 3–8 MB fotografije na ~300–600 KB i **briše EXIF** (GPS, model uređaja) — fotografija podijeljena iz backupa ne curi metapodatke. Pozicija je ionako u tački.

## D14 — Leaflet nikad ne dobija HTML string iz podataka
Tooltips/popups dobijaju DOM elemente (`ui/h.ts`, samo `textContent`); atribucija iz MBTiles metapodataka se escapuje. Ime tačke ili KML opis ne mogu izvršiti skriptu.

## D15 — Online podloge: OpenTopoMap ugrađen, ostalo preko korisničkog URL-a
**Odluka (vlasnik, 2026-12):** zadana podloga je OpenTopoMap (CC-BY-SA, atribucija vidljiva). Korisnik može dodati bilo koji https XYZ izvor ("Dodaj online kartu (URL)"), uključujući satelitske.
**Zašto ne ugrađen Google/Esri satelit:** Google zabranjuje korištenje pločica izvan Maps SDK-a; Esri World Imagery traži licencu za komercijalnu upotrebu. Ugrađeni URL u plaćenoj aplikaciji = rizik uklanjanja s Playa i pravnog zahtjeva. URL koji korisnik sam unese nije dio isporučenog koda (isti model kao Locus/OruxMaps); `check:policy` i dalje zabranjuje te hostove u kodu.
**Posljedice:**
- CSP: `img-src` dozvoljava `https:` (samo slike); `script-src`/`connect-src`/`default-src` ostaju lokalni — `check:policy` to provjerava.
- Privatnost: tile serveri vide IP i područje koje se gleda. Data safety: lokacija/podaci korisnika se ne šalju; online podloge treba opisati u politici privatnosti.
- OpenTopoMap traži umjerenu upotrebu. Kod većeg broja korisnika preći na plaćenog provajdera (MapTiler i sl.) — mijenja se samo `src/map/basemaps.ts`.
- Online pločice se keširaju za offline rad (D17); za potpuno offline područje i dalje služe MBTiles karte.

## D16 — Bosanski je zadani jezik
Aplikacija se uvijek otvara na bosanskom, bez obzira na jezik telefona; engleski je izbor u Postavkama. Sve greške imaju stabilne kodove (ImportError, native plugin kodovi, geolokacija) i prevode se — korisnik ne vidi engleske tehničke poruke osim u zagradi kod neočekivanih grešaka.

## D17 — Keš online karata je native (proxy iza WebView-a)
**Odluka:** online pločice se traže sa `https://localhost/_online_tiles/<izvor>/{z}/{x}/{y}`; `TileWebViewClient` ih servira iz `OnlineTileService` (disk keš → mreža → zastarjela kopija). Izvori se prijavljuju pluginu (`OnlineTiles.registerSources`) iz JS-a pri svakom `refresh()`.
**Zašto native, a ne `fetch` + Cache API u JS-u:** CSP `connect-src` mora ostati lokalni (policy provjera to garantuje), a tile serveri ne šalju CORS zaglavlja pa se odgovori ne bi mogli čitati. Ovako CSP ostaje nepromijenjen, radi za svaki izvor i keš preživi restart.
**Pravila keša:** svježina 7 dana (kako serveri traže), nakon toga se pokuša osvježiti, a **ako nema mreže, servira se zastarjela pločica** (bolje nego prazno). 404/410 se ne kešira. Nakon 3 uzastopna mrežna pada, 15 s se ne pokušava mreža (telefon bez signala ne čeka timeout za svaku pločicu). Najviše 4 paralelna zahtjeva; `User-Agent` identifikuje aplikaciju.
**Ograničenje:** zadano 500 MB (200 MB – 2 GB u Postavkama); briše se najstarije preuzeto. Izvor mora biti https i javni DNS host (ne localhost/IP/`.local`) — provjerava se i u JS-u i natively.
**Preuzimanje područja unaprijed:** samo za izvore koje korisnik sam doda, najviše 2500 pločica po preuzimanju, 2 paralelna zahtjeva, uz upozorenje o uslovima korištenja. Za ugrađeni OpenTopoMap nije ponuđeno: server traži umjerenu upotrebu, a masovno preuzimanje je tipično zabranjeno. Za potpuno offline rad služi MBTiles.
**Auto Backup:** `online-tiles/` i `maps/` su isključeni iz Android backupa (`backup_rules.xml`, `data_extraction_rules.xml`). Ranije (Faza 2) `maps/` nije bio isključen: veliki MBTiles bi premašio kvotu od 25 MB i **onemogućio backup svih podataka, uključujući tragove i fotografije**.
