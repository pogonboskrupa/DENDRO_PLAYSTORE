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
