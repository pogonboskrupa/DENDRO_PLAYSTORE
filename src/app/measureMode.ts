import L from 'leaflet';
import type { LatLonPoint, MeasurementKind } from '../core/storage/schema';
import { canSave, endToEndSlope, measure, saveMeasurement } from '../features/measure';
import { formatArea, formatDistance } from '../geo/geo';
import { promptDialog } from '../ui/dialogs';
import { byId, toast } from '../ui/dom';
import { h } from '../ui/h';
import { describeError, type App } from './context';

/** Tap-to-measure. One instance at a time; map clicks are captured only while active. */
export class MeasureMode {
  private kind: MeasurementKind = 'line';
  private points: LatLonPoint[] = [];
  private active = false;
  private slopeToken = 0;

  constructor(private readonly app: App) {
    app.view.map.on('click', (e: L.LeafletMouseEvent) => {
      if (!this.active) return;
      this.points.push({ lat: e.latlng.lat, lon: e.latlng.lng });
      this.render();
    });
  }

  get isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.active = true;
    this.points = [];
    byId('measure-bar', HTMLDivElement).hidden = false;
    document.body.classList.add('measuring');
    this.render();
  }

  stop(): void {
    this.active = false;
    this.points = [];
    this.app.view.draft.clearLayers();
    byId('measure-bar', HTMLDivElement).hidden = true;
    document.body.classList.remove('measuring');
  }

  private async finish(): Promise<void> {
    const { t } = this.app;
    if (!canSave(this.kind, this.points)) return;
    const n = (await this.app.db.count('measurements')) + 1;
    const name = await promptDialog(t, t('measure.finish'), t('measure.defaultName', { n }));
    if (name === null) return;
    try {
      await saveMeasurement(this.app.db, this.kind, name, this.points);
      this.stop();
      await this.app.refresh();
    } catch (err) {
      toast(describeError(t, err));
    }
  }

  render(): void {
    const { t, view } = this.app;
    view.draft.clearLayers();
    const latlngs = this.points.map((p): L.LatLngTuple => [p.lat, p.lon]);
    const style = { color: '#7048e8', weight: 3, dashArray: '6 6' };
    if (this.kind === 'polygon' && latlngs.length >= 3) L.polygon(latlngs, { ...style, fillOpacity: 0.15 }).addTo(view.draft);
    else if (latlngs.length >= 2) L.polyline(latlngs, style).addTo(view.draft);
    for (const p of latlngs) L.circleMarker(p, { radius: 5, color: '#7048e8', fillColor: '#fff', fillOpacity: 1, weight: 2 }).addTo(view.draft);

    const r = measure(this.kind, this.points);
    const result =
      this.points.length < 2
        ? t('measure.hint')
        : this.kind === 'line'
          ? t('measure.result.line', { length: formatDistance(r.lengthM) })
          : t('measure.result.polygon', { area: formatArea(r.areaM2), perimeter: formatDistance(r.perimeterM) });
    const slope = h('span', { class: 'muted' });
    const bar = byId('measure-bar', HTMLDivElement);
    const seg = (kind: MeasurementKind, label: string) =>
      h('button', {
        type: 'button',
        'aria-pressed': String(this.kind === kind),
        onclick: () => {
          this.kind = kind;
          this.render();
        },
      }, label);
    bar.replaceChildren(
      h('div', { class: 'seg' }, seg('line', t('measure.line')), seg('polygon', t('measure.polygon'))),
      h('div', { class: 'measure-result', role: 'status' }, result, ' ', slope),
      h(
        'div',
        { class: 'measure-actions' },
        h('button', { type: 'button', onclick: () => (this.points.pop(), this.render()), disabled: this.points.length === 0 }, t('measure.undo')),
        h('button', { type: 'button', onclick: () => this.stop() }, t('action.cancel')),
        h('button', { type: 'button', class: 'primary', onclick: () => void this.finish(), disabled: !canSave(this.kind, this.points) }, t('measure.finish')),
      ),
    );

    // DEM slope between first and last point, line mode only; ignore stale async results.
    const dem = this.app.dem;
    if (dem && this.kind === 'line' && this.points.length >= 2) {
      const token = ++this.slopeToken;
      const a = this.points[0]!;
      const b = this.points[this.points.length - 1]!;
      void Promise.all([dem.elevation(a), dem.elevation(b)]).then(([ea, eb]) => {
        const s = endToEndSlope(r.lengthM, ea, eb);
        if (token === this.slopeToken && s !== null) slope.textContent = t('measure.slope', { slope: s.toFixed(1) });
      });
    }
  }
}
