# Nova komercijalna app (bez servera) za Google Play — plan

**Cilj:** samostalna terenska aplikacija za svakoga (šumari, lovci, planinari, geodeti, vlasnici šuma), koja nema nikakav server, nije vezana za firmu i može se objaviti na Google Play. Ovaj dokument kaže šta preuzeti iz US-SUME, šta izbaciti, šta Google traži i kojim redoslijedom raditi.

> **Napomena o tačnosti:** pravila Google Playa se mijenjaju (traženi targetSdk, pravila za nove developer račune, obrazac Data safety). Brojke i rokove ispod provjeriti na Play Console → Policy centru prije objave — navedeni su kao stanje u vrijeme pisanja.

> **Status implementacije:** odluke donesene tokom rada su u [DECISIONS.md](DECISIONS.md) i imaju prednost nad ovim planom gdje se razlikuju.

## 1. Ključne odluke prije prve linije koda

| Odluka | Preporuka | Zašto |
|---|---|---|
| Novi repozitorij | Da, ne grana ovog | Firma ne smije biti vezana: ime, logo, package id, historija commit-ova sa firminim podacima, Supabase ključevi u historiji. |
| Package id (applicationId) | Novi, npr. `com.tvojnaziv.terenmap` | Ne može se mijenjati poslije objave. Ne koristiti `ba.*`/firmin domen. |
| Tehnologija | Zadržati WebView + JS (Leaflet), ili Capacitor | Već radi offline; Capacitor daje čist build, plugine (GPS u pozadini, fajlovi) i lakše ažuriranje. |
| Prodaja | Plaćena aplikacija na Playu (kupiš = skineš = imaš sve) | Bez servera, bez naloga i bez provjere licence u aplikaciji. |
| Korisnički računi | Nema | Nema prijave, PIN-a, registracije ni admina. Aplikacija se otvara odmah poslije instalacije. To je i prednost za privatnost. |
| Podaci | Samo na uređaju + izvoz/uvoz fajlova | Backup korisnik radi sam (KML/GPX/GeoJSON/ZIP). |

## 2. Šta preuzeti iz US-SUME (već radi offline)

Ovo je jezgro vrijednosti i ne traži server:

- **Karta:** Leaflet, offline karte (SQLiteDB/MBTiles čitač: OPFS + sql.js, `_SQL_WORKER_SRC`, native `/offline-maps/` put), keš pločica (`makeCachedTileLayer`).
- **GPS snimanje traga:** foreground servis `GpsService`, native bafer (journal), oporavak poslije ubijenog procesa, auto-pauza, filtriranje šuma/povratka (`_tragRetraceKorak`, `docs/TRAG_SNIMANJE.md`), uglačavanje (`_uglObradi`).
- Tačke, fotografije s opisom, mjerenja (dužina/površina/nagib), profil terena.
- **Teren iz DEM-a (Terrarium):** nadmorska visina, nagib, ekspozicija, konture, sjenčenje reljefa, Explorer 3D.
- KML/KMZ/SHP/GeoPackage uvoz, tematska karta, tabela atributa, CSV izvoz.
- Štampa (razmjera, legenda, sjever) preko `PrintBridge`.
- **Dijeljenje bez servera:** `.kmz`/`.kml` kroz sistemski "Podijeli", QR kod (qrcode-gen + jsQR) za male skupove podataka.
- Offline-first start (`_startupRestore`), crash-zaštita snimanja, `_localSetKriticno`.

Šta je specifično za šumarstvo (vlake, doznaka, lager, odsjeci, izvještaj odjela) zadržati samo ako ciljate šumare; za "svakoga" dolaze generičke tačke/tragovi/područja.

## 3. Šta IZBACITI (sve što zavisi od servera ili firme)

### Server i nalozi
- Supabase klijent, `reliable-fetch.js`, `_OL` red za slanje (`offline-layer.js`), Meni → Server, realtime kanali, sandučić `primljeni_podaci`, `share_codes`.
- Cijeli ekran za prijavu (login), registracija, PIN, odobrenje, korisnici, uloge, admin panel, grupe, radna mjesta, pripadnost šumariji, `user-activity.js`.
- Cijela `supabase/migrations/` mapa i svi `tests/sql/*`.
- "Dijeljenje kretanja uživo" (Realtime broadcast) — traži server. Ili ukloniti, ili kasnije kao opcioni dodatak (v. odjeljak 9).
- Katalog "KML sa servera" (KmlDownloads → GitHub release firme).

### Samoažuriranje
- `UpdateBridge`, `REQUEST_INSTALL_PACKAGES`, PackageInstaller sesija, "Ažuriraj aplikaciju", "Preuzmi APK" — Google Play zabranjuje aplikaciji da sama instalira APK-ove (politika Device and Network Abuse). Ažuriranje radi Play. Obavezno ukloniti dozvolu iz manifesta, inače je objava odbijena.
- `build-apk.ps1`, `codex-webview.yml` Release korak, fiksni debug keystore.

### Firma i brend
- Logo, grb, naziv "Dendro Map", ŠPD Unsko-sanske šume, boje grba, splash, ikone.
- Hardkodirane šumarije (`_SUMARIJE`), `isSpd()`/`isSpdField()`, tekstovi o firmi.
- URL-ovi `github.com/pogonboskrupa/...`, `_LIVE_BASE`, `_APK_STALNI`.
- Interni podaci u repou (KML granice, `GRANICE.kml`, fixture fajlovi sa stvarnim koordinatama ako su firmini).

### Debug alati vezani za server
- Kartice "Provjera migracija", "Terenski rad" (mjerenje veze ka Supabase), `_netDijagnostika*`. Mjerenje kvaliteta veze nije potrebno bez servera.

## 4. Arhitektura nove aplikacije

```
app/
  android/            (ili Capacitor)  manifest, GpsService, bridge-ovi
  web/
    index.html        tanak shell
    js/
      core/           storage, i18n, postavke, izvoz/uvoz
      map/            Leaflet, offline karte, DEM, slojevi
      rec/            snimanje traga, tačke, mjerenja, oporavak
      io/             KML/GPX/GeoJSON/SHP/GPKG uvoz i izvoz, QR
      ui/             paneli, meni, dijalozi
```

Principi:
- **Razbiti monolit.** `glavni.js` je ~1,7 MB jedan fajl — ne kopirati ga cijelog. Izvlačiti module redom (v. odjeljak 8) i svaki pokrivati testom.
- **Pohrana:** umjesto `localStorage` (kvota ~5 MB, što se u US-SUME već pokazalo kao problem: tragovi + journal) koristiti IndexedDB (ili SQLite preko native sloja) za tragove, tačke, fotografije, mjerenja. `localStorage` samo za sitne postavke.
- Fotografije kao fajlovi u `getFilesDir()` (ne base64 u bazi).
- **Verzije/migracije podataka:** svaka šema ima `schemaVersion` i migraciju — korisnici nemaju server s kojeg bi povratili podatke.
- **Jezik:** dodati i18n od početka (bs/en minimalno). Komercijalna aplikacija za svakoga ne smije imati hardkodirane bosanske stringove.

## 5. Zamjena za serverske funkcije

| Bilo (server) | Novo (bez servera) |
|---|---|
| Sync na Supabase | Izvoz/uvoz: ZIP paket (tragovi, tačke, slike, postavke) preko "Podijeli"/"Sačuvaj". |
| Backup | Ručni "Napravi sigurnosnu kopiju" + podsjetnik (npr. svakih 30 dana). Opcionalno SAF/Drive folder koji korisnik sam izabere. |
| Dijeljenje s kolegama | Podijeli `.kmz`/GPX; QR za male podatke; Android "Share" (Viber/WhatsApp/mail). |
| Poruke | Izbaciti. |
| Dijeljenje uživo | Izbaciti, ili podijeliti link na vanjsku uslugu (v. 9). |
| Ažuriranje | Google Play. |
| Admin/korisnici | Nema. |
| Katalog karata | Korisnik uvozi svoj MBTiles/SQLiteDB; opcionalno vlastiti javni katalog (v. 7). |

## 6. Google Play — šta je obavezno

### 6.1 Račun i prvi koraci
- Play Console developer račun (jednokratna naknada ~25 USD).
- Novi lični računi (privatna osoba, ne organizacija) po trenutnom pravilu moraju prije produkcije proći **zatvoreno testiranje s najmanje 12 testera tokom 14 uzastopnih dana**. Računati to u raspored (~2–3 sedmice). Organizacijski račun (D-U-N-S) ovo zaobilazi, ali traži registrovanu firmu. Provjeriti važeće pravilo.
- Verifikacija identiteta i adrese razvijača; za plaćene aplikacije i merchant profil (porezni podaci).

### 6.2 Tehnički zahtjevi
- Objava kao **AAB** (Android App Bundle), ne APK. `./gradlew bundleRelease`.
- `targetSdkVersion` na traženu razinu (Google svake godine podiže minimum; u 2026. je to 35 ili više — provjeriti). Testirati na novom Androidu: ponašanje foreground servisa i dozvola se mijenja.
- **Potpisivanje:** uključiti Play App Signing; upload ključ čuvati VAN repoa (backup na dva mjesta — gubitak = nemogućnost ažuriranja). Ne koristiti fiksni javni debug keystore iz US-SUME.
- `minSdk 24` je razumno. 64-bit podrška (nema native `.so` osim ako ih dodate).
- Ikona 512×512, feature graphic 1024×500, najmanje 2 (bolje 4–8) screenshot-a telefona.

### 6.3 Dozvole — najrizičniji dio za odobrenje
Aplikacija koja snima trag u pozadini traži:
- `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`
- `ACCESS_BACKGROUND_LOCATION` — Google ovo strogo pregleda. Treba obrazac "Permissions declaration", video demonstracija na kojem se vidi funkcija i zašto je pozadinska lokacija neophodna (snimanje traga dok je ekran ugašen), i vidljivo objašnjenje u aplikaciji prije traženja dozvole (prominent disclosure). Ako je moguće, snimanje voditi kroz foreground servis s `foregroundServiceType="location"` i izbjeći `ACCESS_BACKGROUND_LOCATION` — foreground servis dok je trag aktivan obično ne traži pozadinsku dozvolu. Provjeriti na uređajima.
- `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` (Android 14+) — u Play Console se deklarira svrha foreground servisa.
- `POST_NOTIFICATIONS` (notifikacija snimanja).
- `CAMERA` samo ako koristite in-app kameru/QR; inače izbjeći (sistemska kamera preko intenta ne traži dozvolu).
- **Ne dodavati:** `REQUEST_INSTALL_PACKAGES`, `MANAGE_EXTERNAL_STORAGE`, `READ_PHONE_STATE` — svaka neobjašnjena dozvola je razlog odbijanja.
- Battery optimization izuzeće (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`) Google dozvoljava samo za uske kategorije; pogledati politiku — alternativa je samo uputa korisniku (otvoriti postavke), ne direktan zahtjev.

### 6.4 Privatnost i Data safety
- Politika privatnosti na javnom URL-u (obavezna jer aplikacija koristi lokaciju). Može biti jednostavna statička stranica (GitHub Pages / vlastiti domen). Treba reći: lokacija se snima samo na uređaju, ništa se ne šalje, nema naloga, nema analitike.
- Obrazac Data safety: ako stvarno ništa ne napušta uređaj, izjavljuje se "No data collected / No data shared". Biti iskren: ako dodate oglase, crash izvještaje ili analitiku, to se mora prijaviti.
- Nema korisničkih naloga → pravilo o brisanju naloga ne važi.
- Ako aplikacija nije namijenjena djeci: ciljna dob 18+ / "nije za djecu".

### 6.5 Sadržaj i ocjena
- IARC upitnik za ocjenu sadržaja (brzo, bez nasilja → "Everyone").
- Kategorija: Maps & Navigation ili Tools.
- Opis ne smije obećavati sigurnost života ("navigacija u opasnosti") — dodati napomenu: aplikacija je pomoćni alat, GPS tačnost varira, ne zamjenjuje službenu navigaciju/planinarsku opremu.

### 6.6 Politike koje se lako prekrše
- Zabrana samoažuriranja i dinamičkog učitavanja izvršnog koda izvan Playa. WebView koji učitava JS iz lokalnih asseta je dozvoljen; učitavanje JS-a s interneta (npr. CDN biblioteka u runtimeu) je rizik. U US-SUME se Leaflet/turf/proj4 učitavaju s CDN-a uz lokalni fallback — u novoj app svu JS biblioteku pakovati lokalno i ukloniti CDN `<script>` tagove.
- Metapodaci: ne koristiti tuđe zaštićene nazive/logoe (Google, Garmin, Gaia GPS… u imenu ili opisu).
- Spam/minimalna funkcionalnost: WebView-omot koji samo otvara web stranicu se odbija. Ova app ima pravu native funkciju (GPS servis, offline karte) — u opisu i screenshot-ovima to naglasiti.

## 7. Licence i podaci (komercijalna upotreba — OVDJE se najčešće griješi)

### 7.1 Podloge karte
Ovo je najveći pravni rizik pri prelasku iz interne firmine app u javnu:
- **OpenStreetMap standardni tile server** (`tile.openstreetmap.org`) — politika zabranjuje intenzivnu/komercijalnu upotrebu iz aplikacija; potrebna atribucija "© OpenStreetMap contributors". Za komercijalnu app koristiti vlastitog ili plaćenog ponuđača (MapTiler, Stadia, Thunderforest, Mapbox) s API ključem i njihovim uslovima.
- **OpenTopoMap** — CC-BY-SA, atribucija obavezna, servis traži umjerenu upotrebu; ne računati na njega kao besplatnu infrastrukturu za hiljade korisnika.
- **Esri World Imagery / Hillshade** (`server.arcgisonline.com`) — uslovi korištenja ne dozvoljavaju proizvoljno ugrađivanje u komercijalne aplikacije bez licence/ključa. Zamijeniti Esri licenciranim izvorom ili ukloniti.
- **Google satelit/karte pločice** — zabranjeno koristiti pločice izvan Google Maps SDK-a. Ukloniti "Google satelit" iz brzog izbora u potpunosti.
- **Bing, Wayback (Esri)** — isto: provjeriti uslove ili ukloniti.
- **Terrarium DEM** (`elevation-tiles-prod.s3.amazonaws.com`, Mapzen/AWS Open Data): javni dataset s obaveznom atribucijom (Mapzen, SRTM, NASADEM, ETOPO1, itd.). Preporuka za komercijalnu app: sami preuzeti i hostovati pločice (ili ponuditi korisniku preuzimanje paketa), da ne ovise o tuđem S3 bucketu.
- **Sentinel-2 / Copernicus:** otvoreni podaci, ali API traži korisnički nalog — ostaviti izvan v1.

**Preporučeni model:** korisnik uvozi vlastite offline karte (MBTiles/SQLiteDB) i/ili aplikacija nudi jedan licencirani izvor (npr. MapTiler/OSM-bazirani vektor/raster s ključem u plaćenom planu). Atribucija mora biti vidljiva na karti i u "O aplikaciji".

### 7.2 Biblioteke
Provjeriti i navesti u ekranu "Licence": Leaflet (BSD-2), Turf (MIT), proj4js (MIT), sql.js (MIT), jsQR (Apache-2), qrcode-generator (MIT), shapefile.js (BSD), plugin paketi za Capacitor/AndroidX (Apache-2). Napraviti `THIRD_PARTY_LICENSES.md` i prikaz unutar aplikacije. Nijedna navedena ne zabranjuje komercijalnu upotrebu, ali traži zadržavanje obavijesti o autorskom pravu.

### 7.3 Vaši vlastiti materijali
- Ikona, ime, logo — novi, vlastiti. Ne koristiti grb ili firmin brend.
- Nijedan firmin KML/odsjek/granica ne smije ostati u assetima ili testovima.
- **Provjeriti ugovor s poslodavcem:** ako je kod pisan za firmu/na njihovo vrijeme, vlasništvo nad kodom može pripadati firmi. Prije komercijalne objave riješiti to pismeno (dozvola/licenca ili čist ponovni razvoj). Ovo je pravno pitanje — konsultovati pravnika.

## 8. Redoslijed rada (faze)

**Faza 0 — priprema (1–3 dana)**
- Novi repozitorij, novi applicationId, vlastiti keystore (van repoa).
- Odluka o podlozi karte (7.1) i modelu zarade.
- Pravno: vlasništvo nad kodom.

**Faza 1 — čista osnova (1–2 sedmice)**
- Android projekat + WebView (ili Capacitor), prazna karta, offline start.
- Prenijeti GpsService + GpsBridge + ShareBridge + PrintBridge.
- Lokalni JS (bez CDN-a). Izbaciti Supabase, auth, red za slanje, update.
- IndexedDB sloj za podatke + migracije.

**Faza 2 — jezgro funkcija (3–5 sedmica)** — *implementirano, v. DECISIONS D10–D14; čeka test na uređajima*
- Snimanje traga (+ oporavak, auto-pauza, uglačavanje) — prenijeti zajedno s testovima (trag-povratak, gps-bg-buffer, crash testovi).
- Tačke, fotografije s opisom, mjerenja, profil.
- Offline karte (uvoz MBTiles/SQLiteDB), DEM paket za offline.
- KML/GPX/GeoJSON uvoz i izvoz; ZIP sigurnosna kopija.

**Faza 3 — proizvod (2–3 sedmice)**
- Onboarding: objašnjenje dozvola (prominent disclosure), izbor jedinica, jezika.
- i18n (bs/en), tamna/dnevna tema (već postoji), ekran "O aplikaciji / Licence".
- Bez prijave: aplikacija se odmah otvara na karti (ukloniti `#auth-screen`, `initAuth`, sigurnosnu mrežu za login i offline-first provjeru profila).
- Pregled performansi na slabom uređaju (lite profil već postoji).

**Faza 4 — Play (2–4 sedmice, dio paralelno)**
- Politika privatnosti, Data safety, ocjena sadržaja, screenshot-ovi, opis.
- Interno testiranje → zatvoreno testiranje (12 testera / 14 dana) → produkcija.
- Video za dozvolu lokacije (ako je pozadinska potrebna), deklaracija foreground servisa.

Ukupno realno: 2–4 mjeseca za jednu osobu, uz pretpostavku da se koristi postojeći kod kao polazna tačka.

## 9. Model zarade bez servera

Plaćena aplikacija na Playu: kupiš, skineš, imaš sve. Nema prijave, naloga, ključa ni provjere licence unutar aplikacije — pristup je to što je aplikacija instalirana. Cijenu i države postavlja Play Console (traži merchant profil), a Google vodi plaćanje, povrat novca i ponovno preuzimanje na drugom uređaju.

- Nema Play Billing biblioteke, nema `queryPurchases`, nema "Pro" nivoa i nema zaključanih funkcija: sve je u aplikaciji od prvog starta, i radi bez interneta.
- Cijena se kasnije može mijenjati u Play Console; akcije/popusti su moguće.
- **Ograničenje:** plaćena aplikacija ne može poslije postati besplatna (i obrnuto — besplatna ne može postati plaćena). Odluku donijeti prije prve objave. Ako se želi probna verzija, objaviti zasebnu besplatnu "Lite" aplikaciju s drugim applicationId (npr. samo snimanje traga i tačke).
- Zaštita od kopiranja APK-a nije neprobojna; prihvatiti taj rizik. R8/ProGuard obfuskacija Java dijela je dovoljna razumna mjera.
- Oglase ne koristiti (dodatne dozvole, privatnost, Data safety).

Ako kasnije ipak zatreba server (dijeljenje uživo, cloud backup): dodati kao opcioni, zasebni modul i prijaviti u Data safety — ne miješati u v1.

## 10. Testiranje prije objave
- Svi JS testovi koji ostaju nakon uklanjanja servera (`tests/js`) — prilagoditi, ukloniti one vezane za Supabase/auth. Zadržati: GPS, trag, oporavak, KML, DEM, mjerenja, offline karte, štampa.
- Browser testovi (Playwright) za ključne tokove u novoj aplikaciji; emulator test explorer-offline obrazac za APK.
- Ručno na najmanje 3 stvarna uređaja: jedan slab (≤3 GB RAM, lite profil), jedan Xiaomi/Samsung (agresivan battery manager — snimanje mora preživjeti), jedan najnoviji Android (14/15 pravila foreground servisa).
- Test bez interneta od instalacije: prvi start, snimanje, izvoz, ponovno otvaranje.
- Pre-launch izvještaj u Play Console (automatski testira ruševine/dozvole).

## 11. Rizici i šta NE raditi
- ❌ Ne kopirati firmin `index.html`/`glavni.js` kao jedan komad — nosi firmu, server, auth i dozvole.
- ❌ Ne ostaviti `REQUEST_INSTALL_PACKAGES` ni samoažuriranje.
- ❌ Ne koristiti Google/Esri/OSM-standard pločice bez provjere uslova.
- ❌ Ne objavljivati prije rješavanja pitanja vlasništva nad kodom.
- ❌ Ne gubiti upload keystore (backup na dva mjesta, lozinke u menadžeru).
- ❌ Ne tvrditi u opisu više nego aplikacija radi (npr. "radi uvijek u pozadini" — proizvođači telefona ubijaju procese; ostaviti uputu za battery postavke).
- ⚠ Pozadinsko snimanje je najskuplje za podršku korisnicima: pripremiti ekran "Ako snimanje staje" s uputama po proizvođaču (Xiaomi/Samsung/Huawei/Oppo).

## 12. Brza kontrolna lista za prvu objavu
- [x] Novi applicationId, ime, ikona, bez firmenih tragova *(applicationId + ime: da; ikona: još default Capacitor)*
- [x] Nema Supabase/CDN/REQUEST_INSTALL_PACKAGES u kodu i manifestu *(automatski: `npm run check:policy`)*
- [ ] targetSdk na traženi nivo, AAB potpisan Play App Signing-om *(targetSdk 36: da; potpisivanje: čeka upload ključ)*
- [ ] Prominent disclosure za lokaciju + foreground servis deklaracija *(disclosure u app: da; Play Console deklaracija: ne)*
- [ ] Politika privatnosti na javnom URL-u, Data safety popunjen
- [x] Podloge karte s legalnim uslovima, atribucija vidljiva *(OpenTopoMap ugrađen; satelit samo preko korisničkog URL-a — DECISIONS D15)*
- [ ] Ekran "Licence" + `THIRD_PARTY_LICENSES.md` *(fajl: da; ekran u app: ne)*
- [ ] Pravno riješeno vlasništvo nad kodom
- [ ] Zatvoreno testiranje: 12 testera × 14 dana (ako lični račun)
- [ ] Cijena i države postavljene u Play Console (plaćena app, merchant profil); odluka plaćena/besplatna je konačna
- [ ] Testirano na slabom uređaju, Xiaomi/Samsung i Androidu 14/15
