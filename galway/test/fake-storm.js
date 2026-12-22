// Made-up storms for tests.
const H = 3600;
export function scenario({ now, tideHigh = 2.4, highAt, storm = null, days = 7 }) {
  const time = [], wind = [], gust = [], dir = [], pressure = [], rain = [], level = [];
  for (let t = Math.floor(now / H) * H - 24 * H; t <= now + days * 24 * H; t += H) {
    const k = storm ? Math.exp(-(((t - storm.at) / (3 * H)) ** 2)) : 0;
    time.push(t);
    wind.push(20 + k * ((storm ? storm.wind : 20) - 20));
    gust.push(32 + k * ((storm ? storm.gust : 32) - 32));
    dir.push(storm ? storm.dir : 230);
    pressure.push(1013 - k * (1013 - (storm ? storm.pressure : 1013)));
    rain.push(k * 4);
    level.push(tideHigh * Math.cos(2 * Math.PI * (t - highAt) / (12.42 * H)) * Math.exp(-Math.abs(t - highAt) / (20 * 24 * H)));
  }
  return { now, wx: { time, wind, gust, dir, pressure, rain }, tide: { time, level }, surge: null, gauge: null };
}
