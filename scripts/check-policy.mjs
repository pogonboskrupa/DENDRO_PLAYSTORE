#!/usr/bin/env node
// Fails the build on anything that would get the app rejected on Play or break the
// "no server, nothing leaves the device" promise. See docs/PLAN.md §6 and §11.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const errors = [];
const fail = (msg) => errors.push(msg);

// 1. Manifest permissions
const manifest = read('android/app/src/main/AndroidManifest.xml');
const permissions = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
const FORBIDDEN_PERMISSIONS = [
  'android.permission.REQUEST_INSTALL_PACKAGES', // self-update: Device and Network Abuse
  'android.permission.ACCESS_BACKGROUND_LOCATION', // foreground service covers screen-off recording
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.READ_PHONE_STATE',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.QUERY_ALL_PACKAGES',
];
for (const p of FORBIDDEN_PERMISSIONS) if (permissions.includes(p)) fail(`Forbidden permission in manifest: ${p}`);
const ALLOWED_PERMISSIONS = new Set([
  'android.permission.INTERNET',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
]);
for (const p of permissions) {
  if (!ALLOWED_PERMISSIONS.has(p)) fail(`Unreviewed permission ${p}: justify it in docs/DECISIONS.md and add it to the allowlist`);
}
if (!/android:foregroundServiceType="location"/.test(manifest)) fail('LocationService must declare foregroundServiceType="location"');

// 2. App identity consistent everywhere (applicationId is immutable after first upload)
const appId = read('src/config/app.ts').match(/APP_ID = '([^']+)'/)?.[1];
const gradle = read('android/app/build.gradle');
if (!appId) fail('APP_ID not found in src/config/app.ts');
if (!gradle.includes(`applicationId "${appId}"`)) fail(`build.gradle applicationId != ${appId}`);
if (!gradle.includes(`namespace = "${appId}"`)) fail(`build.gradle namespace != ${appId}`);
if (/(^|\.)ba\.|pogonboskrupa|usume|sume\.ba/i.test(appId ?? '')) fail('applicationId must not reference the former employer');

// 3. No remote code: every script/stylesheet in built HTML must be local
const html = existsSync(join(root, 'dist/index.html')) ? read('dist/index.html') : null;
if (!html) fail('dist/index.html missing: run `npm run build` first');
else {
  for (const m of html.matchAll(/<(script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:)?\/\//i.test(m[2])) fail(`Remote ${m[1]} in dist/index.html: ${m[2]}`);
  }
  const csp = html.match(/Content-Security-Policy"\s+content="([^"]+)"/)?.[1];
  if (!csp) fail('CSP meta tag missing from dist/index.html');
  else {
    const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
    // Remote images (map tiles) are fine; remote code or data connections are not.
    for (const name of ['script-src', 'connect-src', 'default-src']) {
      if (/https?:|\*/.test(directive(name))) fail(`CSP ${name} must stay local-only: "${directive(name)}"`);
    }
  }
}

// 4. No server SDKs, analytics or ad libraries in dependencies
const pkg = JSON.parse(read('package.json'));
const deps = Object.keys({ ...pkg.dependencies });
const FORBIDDEN_DEPS = /supabase|firebase|analytics|sentry|amplitude|mixpanel|admob|google-mobile-ads|onesignal|@capacitor\/geolocation-background/i;
for (const d of deps) if (FORBIDDEN_DEPS.test(d)) fail(`Forbidden runtime dependency: ${d} (would require a Data safety declaration)`);

// 5. Source must not reference employer infrastructure
const BANNED_SOURCE = /supabase|pogonboskrupa|Unsko-sanske|ŠPD|_LIVE_BASE|tile\.openstreetmap\.org|arcgisonline|mt[0-3]?\.google|khms\.google|virtualearth/i;
const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });
for (const file of [...walk('src'), ...walk('android/app/src/main/java')]) {
  const hit = read(file).match(BANNED_SOURCE);
  if (hit) fail(`${relative(root, join(root, file))}: banned reference "${hit[0]}"`);
}

if (errors.length) {
  console.error(`Policy check failed (${errors.length}):\n` + errors.map((e) => `  ✗ ${e}`).join('\n'));
  process.exit(1);
}
console.log(`Policy check passed (${permissions.length} permissions reviewed).`);
