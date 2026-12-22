// Flood model for Oranmore and inner Galway Bay. No I/O: used by both the page and the alert watcher.
// All water levels are metres above Ordnance Datum Malin (mOD). All times are unix seconds.

export const PLACE = { name: 'Oranmore', lat: 53.27, lon: -8.93 };

// Oranmore Bridge gauge (OPW 29015). Gauge zero is 1.080 mOD.
export const MARKS = {
  debi: 3.85,     // 13 Nov 2023: 2.774 m on the gauge + 1.080
  feb2014: 3.66,  // 1 Feb 2014
  yearly: 3.09,   // median yearly highest tide
};
// Oranmore Bridge peaks about 7 cm higher than the Galway Port gauge (same in Feb 2014 and in Debi).
export const ORANMORE_EXTRA = 0.07;
// 3.6 takes in the four highest seas in the gauge years checked: Jan 2014, Feb 2014, Eleanor 2018, Debi 2023.
export const LIMITS = { flood: 3.6, prepare: 3.4, watch: 3.1 };
export const RANK = { ok: 0, watch: 1, prepare: 2, flood: 3 };
const NAMES = ['ok', 'watch', 'prepare', 'flood'];
const H = 3600, STEP = 600;

// The bay opens to the west-southwest, so wind from there piles water up at Oranmore.
const BAY_AXIS = 250;
// Wind set-up in metres per (m/s)^2. See galway/README.md for how it was checked.
export const SETUP = 0.0022;

// In both Debi and Eleanor a fast front swung the wind round to the west near high tide, and the sea
// jumped over a metre in about an hour: roughly 1 m more than steady wind and pressure explain.
export const SWING_EXTRA = 1.0;

export function onshore(dir) { return Math.max(0, Math.cos((dir - BAY_AXIS) * Math.PI / 180)); }
export function estimateSurge(windKmh, dir, hPa) {
  const v = windKmh / 3.6;
  return (1013 - hPa) * 0.01 + SETUP * v * v * onshore(dir);
}

// Smooth (Catmull-Rom) lookup in an evenly or unevenly spaced series; null outside it or across gaps.
export function sampler(times, values, maxGap = 2 * H) {
  const pts = [];
  times.forEach((t, i) => { if (Number.isFinite(values[i])) pts.push([t, values[i]]); });
  return t => {
    if (!pts.length || t < pts[0][0] || t > pts[pts.length - 1][0]) return null;
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] <= t) lo = m; else hi = m; }
    if (lo === hi) return pts[lo][1];
    const [t1, p1] = pts[lo], [t2, p2] = pts[hi];
    if (t2 - t1 > maxGap) return null;
    const p0 = (pts[lo - 1] || pts[lo])[1], p3 = (pts[hi + 1] || pts[hi])[1], u = (t - t1) / (t2 - t1);
    return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3);
  };
}

function nearest(times, t) {
  let b = 0;
  for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[b] - t)) b = i;
  return b;
}

// data: { now, wx:{time,wind,gust,dir,pressure}, tide:{time,level}, surge:{time,value}|null, gauge:{time,level}|null }
export function assess(data) {
  const { now, wx } = data;
  const tideAt = sampler(data.tide.time, data.tide.level.map(x => x + ORANMORE_EXTRA));
  const windSurge = sampler(wx.time, wx.time.map((_, i) => estimateSurge(wx.wind[i], wx.dir[i], wx.pressure[i])), 7 * H); // some wind forecasts are 3- or 6-hourly later in the week
  const official = data.surge ? sampler(data.surge.time, data.surge.value) : () => null;
  const modelSurge = t => {
    const a = windSurge(t), b = official(t);
    return a == null ? b : b == null ? a : Math.max(a, b); // the higher of the two: a missed flood is worse than a false alarm
  };

  // If the sea at Galway Port is already higher than forecast, carry that forward, fading over 6 hours.
  let gauge = null;
  if (data.gauge && now - data.gauge.time < 2 * H) {
    const tide = tideAt(data.gauge.time), s = modelSurge(data.gauge.time);
    if (tide != null && s != null) {
      const extra = data.gauge.level + ORANMORE_EXTRA - tide;
      gauge = { time: data.gauge.time, level: data.gauge.level + ORANMORE_EXTRA, tide, extra, correction: Math.min(1.5, Math.max(0, extra - s)) };
    }
  }
  const surgeAt = t => {
    const s = modelSurge(t);
    if (s == null || !gauge) return s;
    return s + gauge.correction * Math.max(0, Math.min(1, 1 - (t - gauge.time) / (6 * H)));
  };

  const start = Math.ceil((now - 6 * H) / STEP) * STEP;
  const end = Math.min(wx.time[wx.time.length - 1], data.tide.time[data.tide.time.length - 1]);
  const series = [];
  for (let t = start; t <= end; t += STEP) {
    const tide = tideAt(t), surge = surgeAt(t);
    if (tide != null && surge != null) series.push({ t, tide, surge, level: tide + surge });
  }

  const tides = [];
  for (let i = 3; i < series.length - 3; i++) {
    const p = series[i];
    if (p.t < now - 2 * H || p.tide < 0) continue;
    let top = true;
    for (let j = Math.max(0, i - 18); j <= Math.min(series.length - 1, i + 18); j++)
      if (series[j].tide > p.tide || (series[j].tide === p.tide && j < i)) { top = false; break; }
    if (top) tides.push(judge(p, series, wx, now));
  }

  const ahead = tides.filter(x => x.peakTime > now - H);
  const worst = ahead.reduce((a, b) => !a || b.rank > a.rank || (b.rank === a.rank && b.rank === 0 && b.peak > a.peak) ? b : a, null);
  return { now, series, tides: ahead, worst, gauge, status: worst ? worst.status : null };
}

// Does a fast Debi/Eleanor-type wind swing cross within three hours of time t?
export function fastSwing(wx, t) {
  for (let i = 0; i < wx.time.length; i++) {
    if (Math.abs(wx.time[i] - t) > 3 * H || !(wx.dir[i] >= 250 && wx.dir[i] <= 340) || wx.gust[i] < 65) continue;
    for (let j = i - 1; j >= 0 && wx.time[i] - wx.time[j] <= 3 * H; j--) {
      if (wx.dir[j] < 30 || wx.dir[j] > 215) continue;
      let low = Infinity, before = -Infinity;
      for (let k = 0; k < wx.time.length; k++) {
        if (wx.time[k] >= wx.time[j] - 3 * H && wx.time[k] <= wx.time[i]) { low = Math.min(low, wx.pressure[k]); before = Math.max(before, wx.pressure[k]); }
      }
      if (low <= 992 && before - low >= 5) return true;
    }
  }
  return false;
}

function judge(hw, series, wx, now) {
  const near = series.filter(p => Math.abs(p.t - hw.t) <= 3 * H);
  const top = near.reduce((a, b) => (b.level > a.level ? b : a));
  const maxSurge = Math.max(...near.map(p => p.surge));
  const swing = fastSwing(wx, hw.t);
  const ifLate = hw.tide + maxSurge + (swing ? SWING_EXTRA : 0); // storms often arrive a couple of hours early or late
  const wide = series.filter(p => Math.abs(p.t - hw.t) <= 6.5 * H);
  const surgePeak = wide.reduce((a, b) => (b.surge > a.surge ? b : a));
  const i = nearest(wx.time, top.t);
  const w = { wind: wx.wind[i], gust: wx.gust[i], dir: wx.dir[i], pressure: wx.pressure[i] };

  let rank = top.level >= LIMITS.flood ? 3
    : top.level >= LIMITS.prepare || ifLate >= LIMITS.flood ? 2
    : top.level >= LIMITS.watch || ifLate >= LIMITS.prepare ? 1 : 0;
  // Big onshore waves can overtop walls before the still water does.
  if (rank === 0 && w.gust >= 80 && onshore(w.dir) > 0.6 && top.level >= 2.9) rank = 1;
  // Forecasts more than three days out are only good enough for a heads-up.
  const early = hw.t - now > 72 * H;
  if (early) rank = Math.min(rank, 1);
  return {
    time: hw.t, tide: hw.tide, peakTime: top.t, peak: top.level, surge: top.surge, ifLate, early, swing,
    rank, status: NAMES[rank], ...w,
    nearMiss: rank === 0 && surgePeak.surge >= 0.8 ? { time: surgePeak.t, surge: surgePeak.surge } : null,
  };
}

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = d => POINTS[Math.round(d / 45) % 8];
export const clock = t => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit', hour12: false }).format(t * 1000);
export const day = t => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', weekday: 'long' }).format(t * 1000);
export const m = x => x.toFixed(1) + '\u00a0m';

export function compare(level) {
  const d = level - MARKS.debi;
  if (d >= 0.05) return `${Math.round(d * 100)} cm above the Debi flood`;
  if (d > -0.05) return 'the same height as the Debi flood';
  return `${Math.round(-d * 100)} cm below the Debi flood`;
}

function describe(x) {
  const worse = x.ifLate > x.peak + 0.15 ? ` Could reach ${m(x.ifLate)} if the storm's timing shifts.` : '';
  const swing = x.swing ? ' Fast wind swing to the west, as in Debi and Eleanor: water can jump over a metre within the hour.' : '';
  return `High water about ${clock(x.peakTime)} ${day(x.peakTime)}: ${m(x.peak)}, ${compare(x.peak)}. Wind ${compass(x.dir)}, gusts ${Math.round(x.gust)} km/h.${worse}${swing}`;
}
const TITLES = [null, 'Flood watch: Oranmore', 'Get ready: flooding possible', 'FLOOD LIKELY: Oranmore'];
const ADVICE = [null, 'No need to act yet. Check the app again later.',
  'Move cars and valuables, and get sandbags or barriers ready.',
  'Put barriers up, move cars, get upstairs or to higher ground. Stay away from the shore. Emergency: 112.'];

// Decide which phone alerts to send. state: { tides:[{time,rank,sentAt,final}] }
export function decideAlerts(result, state, now) {
  const out = [], kept = [];
  const old = ((state && state.tides) || []).filter(s => s.time > now - 3 * H);
  const used = new Set();
  for (const x of result.tides) {
    const s = old.find(o => !used.has(o) && Math.abs(o.time - x.time) < 3 * H);
    if (s) used.add(s);
    const cur = s ? { ...s, time: x.time } : { time: x.time, rank: 0, sentAt: 0, final: false };
    const push = kind => {
      const title = x.rank === 2 && x.swing ? 'FLOOD RISK: Debi-type storm' : TITLES[x.rank];
      out.push({ kind, title: (kind === 'final' ? 'SOON - ' : '') + title, message: `${describe(x)} ${ADVICE[x.rank]}`, priority: x.rank === 2 && x.swing ? 5 : [0, 3, 4, 5][x.rank] });
      cur.sentAt = now;
      cur.rank = x.rank;
    };
    const left = x.peakTime - now;
    if (left > 0 && x.rank > cur.rank) {
      push('new');
      if (x.rank >= 2 && left <= 3 * H) cur.final = true;
    } else if (left > 0 && x.rank >= 2 && left <= 3 * H && !cur.final) {
      push('final');
      cur.final = true;
    } else if (left > 0 && cur.rank - x.rank >= 2 || (cur.rank > 0 && x.rank === 0 && left > 0)) {
      if (cur.rank >= 2) out.push({ kind: 'clear', title: 'Flood risk has dropped', message: `${day(x.time)} ${clock(x.time)} high tide now looks lower: ${compare(x.peak)}. Keep an eye on it.`, priority: 3 });
      cur.rank = x.rank;
      cur.final = false;
    }
    if (cur.rank > 0) kept.push(cur);
  }
  for (const s of old) if (!used.has(s)) kept.push(s);
  return { alerts: out, state: { ...state, tides: kept } };
}
