// Fetches live data and turns it into the shape core.js expects.
import { sampler, ORANMORE_EXTRA } from './core.js?v=12';
const WX = 'https://api.open-meteo.com/v1/forecast?latitude=53.15&longitude=-9.30&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl&wind_speed_unit=kmh&timeformat=unixtime&past_days=1&forecast_days=7';
const SEA = 'https://marine-api.open-meteo.com/v1/marine?latitude=53.15&longitude=-9.30&hourly=sea_level_height_msl,invert_barometer_height&timeformat=unixtime&past_days=1&forecast_days=7';
// The backup tide model reads low here. Over 20 high tides (Nov-Dec 2026) the Oranmore gauge came in 32 cm above it on average,
// after wind and pressure, and 41 cm on the three biggest. It was also 27 cm under the official tide when that went down on 24 Dec 2026.
export const BACKUP_TIDE_LOW = 0.3;
const ERD = 'https://erddap.marine.ie/erddap/tabledap/';
const iso = t => new Date(t * 1000).toISOString().slice(0, 19) + 'Z';
const unix = s => Date.parse(s) / 1000;

async function json(fetcher, url) {
  const r = await fetcher(url, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname}: HTTP ${r.status}`);
  return r.json();
}
async function erddap(fetcher, dataset, vars, filters) {
  const q = [vars.join(','), ...filters].join('&').replace(/[<>"]/g, encodeURIComponent);
  const { table } = await json(fetcher, `${ERD}${dataset}.json?${q}`);
  return table.rows.map(r => Object.fromEntries(table.columnNames.map((n, i) => [n, r[i]])));
}

// Met Éireann warnings for County Galway (EI10) and our stretch of sea, Loop Head to Slyne Head (EI818).
// warning_IRELAND.json leaves out the sea warnings, so this reads warning_ALL.json.
export function ourWarnings(list, now) {
  if (!Array.isArray(list)) throw new Error('met.ie: unexpected warnings');
  const rank = { red: 3, orange: 2, yellow: 1 }, text = h => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return list.map(w => {
    const regions = [].concat(w.regions || []).map(String), sea = regions.includes('EI818'), land = regions.includes('EI10') || regions.includes('EI0') || /galway/i.test(`${w.headline} ${w.description}`);
    return { sea: sea && !land, ours: sea || land, type: String(w.type || '').toLowerCase(), level: String(w.level || '').toLowerCase(), headline: text(w.headline || w.type || 'Weather warning').replace(/^status \w+\s*-\s*/i, ''), text: text(w.description), from: unix(w.onset), to: unix(w.expiry) };
  }).filter(w => w.ours && !(w.to <= now)).sort((a, b) => (rank[b.level] || 0) - (rank[a.level] || 0) || a.from - b.from);
}
// Each part is null if Met Éireann could not be reached, so the page never mistakes "no answer" for "no warnings".
export async function metEireann(fetcher, now) {
  const get = async (file, read) => { try { return read(await json(fetcher, `https://www.met.ie/Open_Data/json/${file}.json`)); } catch (e) { console.warn('met.ie', file, e.message); return null; } };
  const [warnings, forecast] = await Promise.all([
    get('warning_ALL', l => ourWarnings(l, now)),
    get('Connacht', f => Object.assign({}, ...f.forecasts[0].regions)),
  ]);
  return { warnings, forecast };
}
function tidy(rows) {
  const ok = rows.filter(r => r.every(Number.isFinite));
  if (ok.length < 24) return null;
  const col = i => ok.map(r => r[i]);
  return { time: col(0), wind: col(1), gust: col(2), dir: col(3), pressure: col(4) };
}
function openMeteoWind(r) {
  if (!r || !r.hourly) return null;
  const w = r.hourly;
  return tidy(w.time.map((t, i) => [t, w.wind_speed_10m[i], w.wind_gusts_10m[i], w.wind_direction_10m[i], w.pressure_msl[i]]));
}
// ECMWF forecast republished by the Marine Institute. It has no gusts, so allow half as much again.
function backupWind(rows) {
  return rows ? tidy(rows.map(r => [unix(r.time), r.WindSpeed * 1.852, r.WindSpeed * 1.852 * 1.5, r.WindDirection, r.AtmosphericPressure])) : null;
}
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];

export async function load(fetcher, now) {
  const span = [`time>=${iso(now - 86400)}`, `time<=${iso(now + 7 * 86400)}`];
  const jobs = {
    wx: json(fetcher, WX),
    wx2: erddap(fetcher, 'GFS-WeatherTimeSeries', ['time', 'WindSpeed', 'WindDirection', 'AtmosphericPressure'], ['stationID="Galway"', ...span]),
    tide: erddap(fetcher, 'imiTidePrediction', ['time', 'Water_Level_ODM'], ['stationID="Galway"', ...span]),
    surge: erddap(fetcher, 'imiSurgePrediction', ['time', 'sea_surface_elevation_due_to_storm_surge'], ['stationID="Galway_Bay"', ...span]),
    gauge: erddap(fetcher, 'IrishNationalTideGaugeNetwork', ['time', 'Water_Level_OD_Malin'], ['station_id="Galway Port"', `time>=${iso(now - 3 * 3600)}`]),
    outer: erddap(fetcher, 'IrishNationalTideGaugeNetwork', ['time', 'Water_Level_OD_Malin'], ['station_id="Inishmore"', `time>=${iso(now - 3 * 3600)}`]),
    outerTide: erddap(fetcher, 'imiTidePrediction', ['time', 'Water_Level_ODM'], ['stationID="Inishmore"', `time>=${iso(now - 4 * 3600)}`, `time<=${iso(now + 3600)}`]),
    buoys: erddap(fetcher, 'IWBNetwork', ['station_id', 'time', 'AtmosphericPressure', 'WindDirection', 'Gust', 'WaveHeight'], ['station_id=~"M3|M6"', `time>=${iso(now - 5 * 3600)}`]),
  };
  const got = {}, missing = [];
  await Promise.all(Object.entries(jobs).map(async ([k, p]) => {
    try { got[k] = await p; } catch (e) { missing.push(k); console.warn(k, e.message); }
  }));
  const wx = openMeteoWind(got.wx) || backupWind(got.wx2);
  if (!wx) throw new Error('No wind forecast available');
  const data = {
    now, wx, missing, surge: null, gauge: null,
  };
  if (got.tide && got.tide.length) data.tide = { time: got.tide.map(r => unix(r.time)), level: got.tide.map(r => r.Water_Level_ODM) };
  else {
    // Backup tide from a global model, with its own pressure effect taken out so it is not counted twice.
    const s = (await json(fetcher, SEA)).hourly;
    data.tide = { time: s.time, level: s.sea_level_height_msl.map((v, i) => v == null ? NaN : v - (s.invert_barometer_height[i] || 0) + BACKUP_TIDE_LOW) };
    data.backupTide = true;
  }
  if (got.surge && got.surge.length) data.surge = { time: got.surge.map(r => unix(r.time)), value: got.surge.map(r => r.sea_surface_elevation_due_to_storm_surge) };
  const g = (got.gauge || []).filter(r => Number.isFinite(r.Water_Level_OD_Malin) && Math.abs(r.Water_Level_OD_Malin) < 6).slice(-5);
  // Middle of the last five readings, so one bad reading cannot set off an alarm.
  if (g.length >= 3) data.gauge = { time: unix(g[g.length - 1].time), level: median(g.map(r => r.Water_Level_OD_Malin)) };
  // Atlantic weather buoys, the ones fishermen check. Shown for information; they do not set off alerts.
  data.buoys = ['M6', 'M3'].map(id => {
    const r = (got.buoys || []).filter(b => b.station_id === id && Number.isFinite(b.WaveHeight)).sort((a, b) => unix(a.time) - unix(b.time)), last = r[r.length - 1];
    if (!last) return null;
    const back = r.find(b => unix(last.time) - unix(b.time) <= 3 * 3600);
    return { id, time: unix(last.time), wave: last.WaveHeight, gust: last.Gust * 1.852, pressure: last.AtmosphericPressure, change: last.AtmosphericPressure - back.AtmosphericPressure };
  }).filter(Boolean);
  // Inis Mor sits at the mouth of the bay and feels a sudden wave first.
  if (got.outer && got.outer.length && got.outerTide && got.outerTide.length) {
    const tide = sampler(got.outerTide.map(r => unix(r.time)), got.outerTide.map(r => r.Water_Level_ODM));
    const time = got.outer.map(r => unix(r.time));
    data.outer = { time, level: got.outer.map(r => Math.abs(r.Water_Level_OD_Malin) < 6 ? r.Water_Level_OD_Malin : NaN), tide: time.map(tide) };
  }
  return data;
}

// The biggest normal tides of the next four months, grouped into runs of days.
export async function bigTides(fetcher, now) {
  const rows = await erddap(fetcher, 'imiTidePrediction', ['time', 'Water_Level_ODM'], ['stationID="Galway"', `time>=${iso(now)}`, `time<=${iso(now + 120 * 86400)}`, 'Water_Level_ODM>=2.5']);
  const groups = [];
  for (const row of rows) {
    const t = unix(row.time), level = row.Water_Level_ODM + ORANMORE_EXTRA, g = groups[groups.length - 1];
    if (g && t - g.to < 2 * 86400) { g.to = t; if (level > g.top) { g.top = level; g.topTime = t; } }
    else groups.push({ from: t, to: t, top: level, topTime: t });
  }
  return groups;
}

// The OPW gauge at Oranmore Bridge, in metres above Malin datum. waterlevel.ie does not let web pages read it
// directly, so the watcher fetches it and passes the latest reading to the page. Data: OPW, CC BY 4.0.
export async function oranmoreGauge(fetcher) {
  const r = await fetcher('https://waterlevel.ie/data/day/29015_OD.csv', { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`waterlevel.ie: HTTP ${r.status}`);
  const rows = (await r.text()).trim().split('\n').slice(1).map(l => l.trim().split(',')).map(([t, v]) => [Date.parse(t.replace(' ', 'T') + 'Z') / 1000, v ? Number(v) : NaN])
    .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0.5 && p[1] < 6).sort((a, b) => a[0] - b[0]);
  if (rows.length < 3) throw new Error('waterlevel.ie: no readings');
  return { time: rows.map(p => p[0]), level: rows.map(p => p[1]), last: { time: rows[rows.length - 1][0], level: median(rows.slice(-3).map(p => p[1])) } };
}
