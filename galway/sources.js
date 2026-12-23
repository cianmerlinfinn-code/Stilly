// Fetches live data and turns it into the shape core.js expects.
import { sampler } from './core.js?v=5';
const WX = 'https://api.open-meteo.com/v1/forecast?latitude=53.15&longitude=-9.30&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl&wind_speed_unit=kmh&timeformat=unixtime&past_days=1&forecast_days=7';
const SEA = 'https://marine-api.open-meteo.com/v1/marine?latitude=53.15&longitude=-9.30&hourly=sea_level_height_msl,invert_barometer_height&timeformat=unixtime&past_days=1&forecast_days=7';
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

// Met Éireann warnings that cover County Galway (EI10).
function galwayWarnings(list) {
  return (Array.isArray(list) ? list : []).filter(w => {
    const regions = [].concat(w.regions || []).map(String);
    return regions.includes('EI10') || regions.includes('EI0') || /galway/i.test(`${w.headline} ${w.description}`);
  }).map(w => ({ level: String(w.level || ''), headline: String(w.headline || w.type || 'Weather warning'), onset: w.onset || null, expiry: w.expiry || null }));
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
    warnings: json(fetcher, 'https://www.met.ie/Open_Data/json/warning_IRELAND.json'),
  };
  const got = {}, missing = [];
  await Promise.all(Object.entries(jobs).map(async ([k, p]) => {
    try { got[k] = await p; } catch (e) { missing.push(k); console.warn(k, e.message); }
  }));
  const wx = openMeteoWind(got.wx) || backupWind(got.wx2);
  if (!wx) throw new Error('No wind forecast available');
  const data = {
    now, wx, missing, surge: null, gauge: null, warnings: galwayWarnings(got.warnings),
  };
  if (got.tide && got.tide.length) data.tide = { time: got.tide.map(r => unix(r.time)), level: got.tide.map(r => r.Water_Level_ODM) };
  else {
    // Backup tide from a global model, with its own pressure effect taken out so it is not counted twice.
    const s = (await json(fetcher, SEA)).hourly;
    data.tide = { time: s.time, level: s.sea_level_height_msl.map((v, i) => v - (s.invert_barometer_height[i] || 0)) };
  }
  if (got.surge && got.surge.length) data.surge = { time: got.surge.map(r => unix(r.time)), value: got.surge.map(r => r.sea_surface_elevation_due_to_storm_surge) };
  const g = (got.gauge || []).filter(r => Number.isFinite(r.Water_Level_OD_Malin) && Math.abs(r.Water_Level_OD_Malin) < 6).slice(-5);
  // Middle of the last five readings, so one bad reading cannot set off an alarm.
  if (g.length >= 3) data.gauge = { time: unix(g[g.length - 1].time), level: median(g.map(r => r.Water_Level_OD_Malin)) };
  // Inis Mor sits at the mouth of the bay and feels a sudden wave first.
  if (got.outer && got.outer.length && got.outerTide && got.outerTide.length) {
    const tide = sampler(got.outerTide.map(r => unix(r.time)), got.outerTide.map(r => r.Water_Level_ODM));
    const time = got.outer.map(r => unix(r.time));
    data.outer = { time, level: got.outer.map(r => Math.abs(r.Water_Level_OD_Malin) < 6 ? r.Water_Level_OD_Malin : NaN), tide: time.map(tide) };
  }
  return data;
}
