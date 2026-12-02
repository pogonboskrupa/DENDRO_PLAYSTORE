# Third-party licences

Runtime libraries bundled into the app. Keep in sync with `package.json` `dependencies` and the in-app "Licences" screen (Phase 3).

| Library | Version | Licence | Copyright |
|---|---|---|---|
| Leaflet | 1.9.4 | BSD-2-Clause | © 2010–2023 Volodymyr Agafonkin, © 2010–2011 CloudMade |
| idb | 8.0.3 | ISC | © 2016 Jake Archibald |
| fflate | 0.8.3 | MIT | © 2023 Arjun Barrett |
| zod | 4.6.7 | MIT | © 2025 Colin McDonnell |
| @capacitor/core, @capacitor/android | 8.6.3 | MIT | © 2017–present Drifty Co. |
| @capacitor/filesystem | 8.1.6 | MIT | © 2020–present Ionic |
| @capacitor/share | 8.0.3 | MIT | © 2020–present Ionic |
| AndroidX (appcompat, core, coordinatorlayout, webkit, splashscreen) | see `android/variables.gradle` | Apache-2.0 | © The Android Open Source Project |

Full licence texts must ship in the app (Phase 3: generate from `node_modules/*/LICENSE` at build time).

## Map data
| Source | Licence | Attribution shown on map |
|---|---|---|
| OpenTopoMap (online, default base map) | CC-BY-SA 3.0; data ODbL (OpenStreetMap), SRTM | Karta: © OpenTopoMap (CC-BY-SA) · Podaci: © OpenStreetMap saradnici, SRTM |

User-added online maps and imported MBTiles are the user's responsibility; their host or metadata attribution is shown on the map.
