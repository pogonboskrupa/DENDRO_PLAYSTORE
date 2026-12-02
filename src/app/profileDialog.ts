import type { LatLonPoint } from '../core/storage/schema';
import { profileGeometry, type ProfilePoint } from '../features/profile';
import { distanceM, formatDistance } from '../geo/geo';
import { openDialog } from '../ui/dialogs';
import type { App } from './context';

const SVG = 'http://www.w3.org/2000/svg';
const W = 320;
const H = 140;

/** GPS elevations when the track has them, else DEM along the line. */
export async function buildProfile(app: App, pts: readonly (LatLonPoint & { ele?: number })[]): Promise<{ data: ProfilePoint[]; source: 'gps' | 'dem' } | null> {
  const withEle = pts.filter((p) => p.ele !== undefined).length;
  if (pts.length >= 2 && withEle / pts.length > 0.8) {
    let d = 0;
    return {
      source: 'gps',
      data: pts.map((p, i) => {
        if (i > 0) d += distanceM(pts[i - 1]!, p);
        return { d, ele: p.ele ?? null };
      }),
    };
  }
  if (app.dem) return { source: 'dem', data: await app.dem.profile(pts) };
  return null;
}

export async function showProfile(app: App, title: string, pts: readonly (LatLonPoint & { ele?: number })[]): Promise<void> {
  const { t } = app;
  const profile = await buildProfile(app, pts);
  const geom = profile ? profileGeometry(profile.data, W, H) : null;
  if (!profile || !geom) {
    await openDialog(title, [document.createTextNode(t('profile.none'))], [{ value: 'close', label: t('common.close'), primary: true }]);
    return;
  }
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'profile');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('profile.title'));
  const area = document.createElementNS(SVG, 'path');
  area.setAttribute('d', geom.path);
  area.setAttribute('class', 'profile-line');
  svg.append(area);

  const stats = document.createElement('p');
  stats.textContent = `${t('profile.stats', { min: Math.round(geom.minEle), max: Math.round(geom.maxEle), length: formatDistance(geom.totalM) })} · ${t(profile.source === 'gps' ? 'profile.source.gps' : 'profile.source.dem')}`;
  await openDialog(`${t('profile.title')}: ${title}`, [svg, stats], [{ value: 'close', label: t('common.close'), primary: true }], 'wide');
}
