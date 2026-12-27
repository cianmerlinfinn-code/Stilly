import test from 'node:test';
import assert from 'node:assert/strict';
import { recentJump, JUMP, assess, decideAlerts, estimateSurge, LIMITS } from '../core.js';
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
for (const n of ['debi', 'eleanor', 'feb2014', 'jan2014']) test(`${n}: barriers up is called 12 hours ahead`, () => assert.equal(verdict(n).status, 'flood'));
for (const n of ['debi', 'eleanor']) test(`${n}: recognised as a sudden wave risk`, () => assert.ok(verdict(n).wave));
test('eowyn: huge storm, no flood, no alarm', () => { assert.equal(verdict('eowyn').status, 'ok'); assert.ok(verdict('eowyn').nearMiss); });
for (const n of ['debi', 'eleanor']) test(`${n}: the Inis Mor gauge trips the alarm before the Galway peak`, () => {
  const s = storm(n); let first = null;
  for (let t = s.peak - 6 * H; t < s.peak && !first; t += 300) {
    // Readings reach us about 12 minutes late.
    const k = s.outer.time.filter(x => x <= t - 720).length;
    const outer = { time: s.outer.time.slice(0, k), level: s.outer.level.slice(0, k), tide: s.outer.tide.slice(0, k) };
    if (assess({ now: t, wx: s.wx, tide: s.tide, surge: null, gauge: null, outer }).tides.some(x => x.tripped)) first = t;
  }
  assert.ok(first, 'never tripped');
  console.log(`# ${n}: tripped ${(s.peak - first) / 60} minutes before the peak`);
  assert.ok(s.peak - first >= 25 * 60);
});
test('a single bad Inis Mor reading does not trip it', () => {
  const time = Array.from({ length: 24 }, (_, i) => now - 7200 + i * 300), tide = time.map(() => 0), level = time.map((_, i) => (i === 20 ? 2 : 0));
  assert.ok(recentJump({ time, level, tide }, now).rise < JUMP);
});
test('dates are written out', async () => { const { date, shortDate } = await import('../core.js'); assert.equal(date(1798266000), 'Saturday 26 December'); assert.equal(shortDate(1798266000), 'Sat 26 Dec'); });
for (const n of ['debi', 'eleanor']) test(`${n}: the wave alarm stays on until the peak and is never called off early`, () => {
  const s = storm(n); let state = {}, tripped = false;
  for (let t = s.peak - 6 * H; t <= s.peak; t += 240) {
    const k = s.outer.time.filter(x => x <= t - 720).length;
    const r = assess({ now: t, wx: s.wx, tide: s.tide, surge: null, gauge: null, outer: { time: s.outer.time.slice(0, k), level: s.outer.level.slice(0, k), tide: s.outer.tide.slice(0, k) } });
    const d = decideAlerts(r, state, t); state = d.state;
    if (r.tides.some(x => x.tripped)) tripped = true; else assert.ok(!tripped, 'alarm went off too soon');
    assert.ok(!d.alerts.some(a => a.kind === 'clear'));
  }
  assert.ok(tripped);
});
test('moon: matches published full and new supermoons', async () => {
  const { nearestSyzygy } = await import('../moon.js');
  for (const [at, name, km] of [['2026-12-24T01:28Z', 'Full moon', 356740], ['2018-01-02T02:24Z', 'Full moon', 356600]]) {
    const t = Date.parse(at) / 1000, x = nearestSyzygy(t + 40000);
    assert.equal(x.name, name); assert.ok(Math.abs(x.time - t) < H); assert.ok(Math.abs(x.km - km) < 500); assert.ok(x.close);
  }
});
test('Oranmore gauge running high raises the next tide, but not when it only shows the river', () => {
  const d = scenario({ now, highAt: now + H }), base = assess(d).tides[0].peak;
  const i = d.tide.time.findIndex(t => t >= now);
  assert.ok(assess({ ...d, local: { time: now, level: d.tide.level[i] + 1 } }).tides[0].peak > base + 0.5);
  const low = scenario({ now, highAt: now + 6 * H });
  assert.equal(assess({ ...low, local: { time: now, level: 1.5 } }).tides[0].peak, assess(low).tides[0].peak);
});
test('scores its own forecasts', async () => {
  const { score, accuracy } = await import('../core.js');
  const d = scenario({ now, highAt: now + 12 * H }), log = score([], assess(d), null, now);
  assert.equal(log.length, 1);
  const time = Array.from({ length: 30 }, (_, i) => log[0].time - 2 * H + i * 480), level = time.map(() => log[0].said + 0.1);
  const done = score(log, { tides: [] }, { time, level }, log[0].time + 2.5 * H);
  assert.ok(Math.abs(done[0].was - done[0].said - 0.1) < 1e-9);
  assert.equal(accuracy(done), null);
  assert.ok(Math.abs(accuracy([...done, ...done, ...done, ...done]).typical - 0.1) < 1e-9);
});
test('waves on a high tide: board the windows, once, without calling for the barriers', () => {
  const at = now + 10 * H, d = scenario({ now, tideHigh: 2.5, highAt: at, storm: { at, wind: 45, gust: 85, dir: 250, pressure: 1005 } });
  const r = assess(d); assert.equal(r.worst.rank, 2); assert.ok(r.worst.waves);
  const a = decideAlerts(r, {}, now); assert.equal(a.alerts[0].title, 'PUT UP THE WINDOW BOARDS'); assert.match(a.alerts[0].message, /window boards up/i);
  assert.equal(decideAlerts(r, a.state, now + 600).alerts.length, 0);
  const offshore = scenario({ now, tideHigh: 2.5, highAt: at, storm: { at, wind: 45, gust: 85, dir: 70, pressure: 1005 } });
  assert.ok(!assess(offshore).worst.waves);
});

test('Met Éireann warnings: ours only, worst first, sea ones included, finished ones dropped', async () => {
  const { ourWarnings, metEireann } = await import('../sources.js');
  const now = Date.parse('2026-12-23T21:00:00Z') / 1000, w = (level, regions, headline, onset, expiry) => ({ level, regions, headline, description: '<p>Winds &amp; rain.</p>', onset, expiry });
  const a = ourWarnings([
    w('yellow', ['EI818'], 'Small Craft warning', '2026-12-22T16:00:00Z', '2026-12-23T23:59:00Z'),
    w('orange', ['EI10', 'EI11'], 'Status Orange - Wind warning for Galway', '2026-12-24T00:00:00Z', '2026-12-24T09:00:00Z'),
    w('red', ['EI805'], 'Gale elsewhere', '2026-12-23T00:00:00Z', '2026-12-24T00:00:00Z'),
    w('red', ['EI10'], 'Finished', '2026-12-22T00:00:00Z', '2026-12-23T20:00:00Z'),
  ], now);
  assert.deepEqual(a.map(x => [x.level, x.sea, x.headline, x.text]), [['orange', false, 'Wind warning for Galway', 'Winds & rain.'], ['yellow', true, 'Small Craft warning', 'Winds & rain.']]);
  const down = await metEireann(async () => { throw new Error('offline'); }, now);
  assert.equal(down.warnings, null); // no answer must not look like no warnings
});

test('Met Éireann phone alerts: only orange and red, once each, again if it gets worse', async () => {
  const { seriousWarnings } = await import('../core.js');
  const now = 1800000000, w = (level, from = now + 3600, type = 'wind', sea = false) => ({ level, type, sea, headline: `${type} warning`, from, to: from + 36000 });
  assert.equal(seriousWarnings([w('yellow')], [], now).alert, null);
  const a = seriousWarnings([w('orange')], undefined, now);
  assert.equal(a.alert.priority, 4); assert.match(a.alert.title, /Orange/);
  assert.equal(seriousWarnings([w('orange')], a.told, now + 900).alert, null);
  const b = seriousWarnings([w('red')], a.told, now + 900);
  assert.equal(b.alert.priority, 5);
  assert.equal(seriousWarnings([w('orange')], b.told, now + 1800).alert, null); // easing off does not buzz
  assert.ok(seriousWarnings([w('orange', now + 5 * 86400)], a.told, now + 4 * 86400).alert); // next storm does
  const none = seriousWarnings(null, a.told, now + 900); // met.ie down: stay quiet and remember
  assert.equal(none.alert, null); assert.equal(none.told.length, 1);
});

test('Marine Institute down: the backup tide is lifted to match the Oranmore gauge, and the page is told', async () => {
  const { load, BACKUP_TIDE_LOW } = await import('../sources.js');
  const time = Array.from({ length: 48 }, (_, i) => now + i * H), fill = v => time.map(() => v);
  const fetcher = async url => {
    if (url.includes('erddap')) throw new Error('fetch failed');
    const hourly = url.includes('marine-api') ? { time, sea_level_height_msl: [...fill(2).slice(1), null], invert_barometer_height: fill(0.1) }
      : { time, wind_speed_10m: fill(20), wind_gusts_10m: fill(30), wind_direction_10m: fill(250), pressure_msl: fill(1003) };
    return { ok: true, json: async () => ({ hourly }) };
  };
  const d = await load(fetcher, now);
  assert.ok(d.backupTide);
  assert.ok(Math.abs(d.tide.level[0] - (1.9 + BACKUP_TIDE_LOW)) < 1e-9);
  assert.ok(Number.isNaN(d.tide.level[47])); // a gap is a gap, not low water
});
test('Marine Institute down: told once after 3 hours, once when back, nothing for a short blip', async () => {
  const { outage } = await import('../core.js');
  const down = ['tide', 'outer', 'gauge'], sent = []; let state;
  const at = (h, missing) => { const o = outage(state, missing, now + h * H); state = o.state; if (o.alert) sent.push([h, o.alert.priority]); };
  at(0, down); at(1, down); at(2, []); at(3, down); at(5, down); at(6, down); at(7, down); at(20, down); at(21, ['surge']); at(22, []);
  assert.deepEqual(sent, [[6, 3], [21, 2]]);
});
