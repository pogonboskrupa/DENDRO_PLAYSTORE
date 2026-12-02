# BiH Šumar

Offline terenska aplikacija za Android: karta, GPS trag, tačke. Bez servera, bez naloga, bez analitike — podaci ostaju na uređaju.

- Plan i Play zahtjevi: [docs/PLAN.md](docs/PLAN.md)
- Arhitektonske odluke: [docs/DECISIONS.md](docs/DECISIONS.md)

## Stack
Capacitor 8 · TypeScript (strict) · Vite · Leaflet · IndexedDB (idb) · Vitest · Playwright

```
src/
  config/        app identitet (APP_ID, APP_NAME)
  core/i18n/     bs (izvor) + en, tipizirani ključevi
  core/storage/  IndexedDB šema + migracije, postavke
  core/platform/ BgLocation plugin (TS ugovor + web fallback s journalom)
  geo/           udaljenost, površina, nagib
  map/           Leaflet, offline karte, DEM sampler
  rec/           snimanje, filter (spike/jitter/auto-pauza), statistika, oporavak
  features/      tačke, fotografije, mjerenja, profil
  io/            GPX/KML/KMZ/GeoJSON, ZIP backup, dijeljenje
  app/           UI kontroleri (panel, dijalozi, mjerenje)
  ui/            DOM helperi, stilovi
android/app/src/main/java/com/bihsumar/app/gps/    LocationService + FixJournal + plugin
android/app/src/main/java/com/bihsumar/app/maps/   MBTiles/SQLiteDB tile server + SAF uvoz
scripts/check-policy.mjs                          Play/privatnost pravila kao test
```

## Razvoj
Node ≥ 22. Za dodavanje paketa koristiti npm 11 (`npx npm@11 i …`): npm 10.9 pada u peer-resolveru (`edgesOut`). `npm ci` radi s oba.

```bash
npm ci
```

```bash
npm run dev
```

Provjere (iste kao CI):

```bash
npm run typecheck && npm test && npm run build && npm run check:policy && npm run test:e2e
```

JVM testovi native koda:

```bash
cd android && ./gradlew testDebugUnitTest
```

Android (traži Android SDK / Android Studio):

```bash
npm run cap:sync && cd android && ./gradlew assembleDebug
```

## Release
1. Napraviti upload ključ **van repoa** i backup na dva mjesta.
2. `android/keystore.properties` (u `.gitignore`): `storeFile`, `storePassword`, `keyAlias`, `keyPassword`.
3. Podići `version` u `package.json` (versionCode se računa iz nje).
4. `npm run cap:sync && cd android && ./gradlew bundleRelease` → `app/build/outputs/bundle/release/app-release.aab`.
