import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, decideAlerts, estimateSurge, LIMITS } from '../core.js';
import { scenario } from './fake-storm.js';
const H = 3600, now = 1800000000, highAt = now + 10 * H;
const debi = { at: highAt, wind: 80, gust: 115, dir: 260, pressure: 978 };
const first = d => assess(d).tides.find(x => Math.abs(x.time - highAt) < H);

test('a Debi-type storm on a big tide is a flood', () => assert.equal(first(scenario({ now, highAt, tideHigh: 2.5, storm: debi })).status, 'flood'));
test('the same storm at low tide is a near miss', () => {
  const r = assess(scenario({ now, highAt, tideHigh: 2.5, storm: { ...debi, at: highAt + 6.2 * H } }));
  assert.ok(r.tides.slice(0, 2).every(x => x.rank < 3));
});
test('the same storm from the east does not flood', () => assert.ok(first(scenario({ now, highAt, storm: { ...debi, dir: 90 } })).rank < 2));
test('a big tide in calm weather is fine', () => assert.equal(first(scenario({ now, highAt, tideHigh: 2.6 })).status, 'ok'));
test('more than three days out is never more than a watch', () => {
  const at = now + 100 * H;
  const x = assess(scenario({ now, highAt: at, tideHigh: 2.6, storm: { ...debi, at } })).tides.find(y => Math.abs(y.time - at) < H);
  assert.equal(x.status, 'watch');
});
test('water already running high at the port raises the next tide', () => {
  const d = scenario({ now, highAt: now + 2 * H });
  const before = assess(d).tides[0].peak;
  const i = d.tide.time.findIndex(t => t >= now);
  d.gauge = { time: d.tide.time[i], level: d.tide.level[i] + 1.2 };
  assert.ok(assess(d).tides[0].peak > before + 0.6);
});
test('a stale gauge is ignored', () => {
  const d = scenario({ now, highAt });
  d.gauge = { time: now - 5 * H, level: 9 };
  assert.equal(assess(d).gauge, null);
});
test('alerts: once when it appears, once shortly before, no repeats', () => {
  let state = {}; const kinds = [];
  for (let t = now; t < highAt + 5 * H; t += 900) {
    const r = decideAlerts(assess({ ...scenario({ now, highAt, tideHigh: 2.5, storm: debi }), now: t }), state, t);
    state = r.state; kinds.push(...r.alerts.filter(a => a.priority === 5).map(a => a.kind));
  }
  assert.deepEqual(kinds, ['new', 'final']);
});
test('alerts: stands down when the forecast improves', () => {
  const a = decideAlerts(assess(scenario({ now, highAt, tideHigh: 2.5, storm: debi })), {}, now);
  const b = decideAlerts(assess(scenario({ now, highAt, tideHigh: 2.5 })), a.state, now + 900);
  assert.ok(b.alerts.some(x => x.kind === 'clear'));
  assert.equal(b.state.tides.length, 0);
});
test('calm weather sends nothing', () => assert.equal(decideAlerts(assess(scenario({ now, highAt })), {}, now).alerts.length, 0));
test('surge estimate is in the range seen for Debi and Eowyn', () => {
  assert.ok(estimateSurge(70, 260, 980) > 0.9 && estimateSurge(70, 260, 980) < 1.6);
  assert.ok(LIMITS.watch > 3.09);
});

// Real storms: measured tides and winds (Marine Institute), 12 hours before the peak.
import { readFileSync } from 'node:fs';
const storm = n => JSON.parse(readFileSync(new URL(`../storms/${n}.json`, import.meta.url)));
const verdict = n => {
  const s = storm(n), r = assess({ now: s.peak - 12 * H, wx: s.wx, tide: s.tide, surge: null, gauge: null });
  return r.tides.reduce((a, b) => (Math.abs(b.time - s.peak) < Math.abs(a.time - s.peak) ? b : a));
};
for (const n of ['debi', 'eleanor', 'feb2014', 'jan2014']) test(`${n}: flood is flagged 12 hours ahead`, () => assert.ok(verdict(n).rank >= 2));
for (const n of ['debi', 'eleanor']) test(`${n}: recognised as a fast wind swing`, () => assert.ok(verdict(n).swing));
test('eowyn: huge storm, no flood, no alarm', () => { assert.equal(verdict('eowyn').status, 'ok'); assert.ok(verdict('eowyn').nearMiss); });
