// Flood model for Oranmore and inner Galway Bay. No I/O: used by both the page and the alert watcher.
// All water levels are metres above Ordnance Datum Malin (mOD). All times are unix seconds.

export const PLACE = { name: 'Oranmore', lat: 53.27, lon: -8.93 };

// Oranmore Bridge gauge (OPW 29015). Gauge zero is 1.080 mOD.
export const MARKS = {
  debi: 3.85,     // 13 Nov 2023: 2.774 m on the gauge + 1.080
  feb2014: 3.66,  // 1 Feb 2014
  yearly: 3.09,   // median yearly highest tide
};
// Oranmore Bridge peaks higher than Galway Port: about 15 cm on ordinary big tides (18 of them, Nov-Dec 2026)
// and 7 cm in Debi and Feb 2014. 12 cm sits between the two.
export const ORANMORE_EXTRA = 0.12;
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
// This behaves like a meteotsunami: a wave built by a sudden change in air pressure racing in with the front.
export const SWING_EXTRA = 1.0;
// The same wave passed the Inis Mor gauge 50 to 60 minutes before the Galway peak in both storms,
// as a jump of about 0.3 m within 45 minutes. A jump this big there, in stormy weather near high tide, trips the alarm.
export const JUMP = 0.25;

// Biggest rise above the normal tide within 45 minutes, over the last 100 minutes of readings.
// The wave takes about an hour to cross the bay, so the alarm has to stay on longer than that.
// outer: { time, level, tide } with one normal-tide value per reading.
export function recentJump(outer, now) {
  if (!outer) return null;
  const raw = outer.time.map((t, i) => [t, outer.level[i] - outer.tide[i]]).filter(p => Number.isFinite(p[1]) && p[0] <= now && p[0] > now - 2.6 * 3600);
  if (raw.length < 6 || now - raw[raw.length - 1][0] > 2400) return null;
  const mid = raw.map((p, i) => { // middle of three, so a single bad reading does nothing
    const w = [raw[Math.max(0, i - 1)][1], p[1], raw[Math.min(raw.length - 1, i + 1)][1]].sort((a, b) => a - b);
    return [p[0], w[1]];
  });
  let best = { rise: 0, time: null };
  for (const [t, v] of mid) {
    if (t < now - 6000) continue;
    for (const [t0, v0] of mid) if (t0 < t && t - t0 <= 2760 && v - v0 > best.rise) best = { rise: v - v0, time: t };
  }
  return best;
}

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
  // The gauge at Oranmore Bridge itself. At low water it only shows the river, so use it on the top half of the tide.
  let local = null;
  if (data.local && now - data.local.time < 1.5 * H) {
    const tide = tideAt(data.local.time), s = modelSurge(data.local.time);
    local = { ...data.local, tide };
    if (tide != null && s != null && tide >= 1.5) {
      local.extra = data.local.level - tide;
      local.correction = Math.min(1.5, Math.max(0, local.extra - s));
    }
  }
  const live = [gauge, local].filter(g => g && g.correction > 0).sort((a, b) => b.correction - a.correction)[0];
  const surgeAt = t => {
    const s = modelSurge(t);
    if (s == null || !live) return s;
    return s + live.correction * Math.max(0, Math.min(1, 1 - (t - live.time) / (6 * H)));
  };

  const jump = recentJump(data.outer, now);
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
    if (top) tides.push(judge(p, series, wx, now, jump));
  }

  const ahead = tides.filter(x => x.peakTime > now - H);
  const worst = ahead.reduce((a, b) => !a || b.rank > a.rank || (b.rank === a.rank && b.rank === 0 && b.peak > a.peak) ? b : a, null);
  return { now, series, tides: ahead, worst, gauge, local, jump, status: worst ? worst.status : null };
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

// Waves on top of a high tide throw stones and seaweed at windows long before the sea reaches the doors.
// Checked against 1,378 high tides in the gauge years 2023 and 2025: this comes up about three times a year.
export const WAVES = { level: 2.7, gust: 75 };

function judge(hw, series, wx, now, jump) {
  const near = series.filter(p => Math.abs(p.t - hw.t) <= 3 * H);
  const top = near.reduce((a, b) => (b.level > a.level ? b : a));
  const maxSurge = Math.max(...near.map(p => p.surge));
  const swing = fastSwing(wx, hw.t);
  const ifLate = hw.tide + maxSurge + (swing ? SWING_EXTRA : 0); // storms often arrive a couple of hours early or late
  const wide = series.filter(p => Math.abs(p.t - hw.t) <= 6.5 * H);
  const surgePeak = wide.reduce((a, b) => (b.surge > a.surge ? b : a));
  const i = nearest(wx.time, top.t);
  const w = { wind: wx.wind[i], gust: wx.gust[i], dir: wx.dir[i], pressure: wx.pressure[i] };

  // The wave has been seen at the mouth of the bay: stormy, a decent tide, and high water close by.
  const tripped = Boolean(jump && jump.rise >= JUMP && hw.tide >= 1.9 && hw.t - now < 3 * H && hw.t - now > -1.5 * H
    && wx.time.some((t, k) => Math.abs(t - now) <= 3 * H && wx.gust[k] >= 55));
  const wave = tripped || (swing && ifLate >= LIMITS.flood); // sudden wave (meteotsunami) risk

  let rank = top.level >= LIMITS.flood || wave ? 3
    : top.level >= LIMITS.prepare || ifLate >= LIMITS.flood ? 2
    : top.level >= LIMITS.watch || ifLate >= LIMITS.prepare ? 1 : 0;
  const waves = top.level >= WAVES.level && wx.time.some((t, k) => Math.abs(t - hw.t) <= 2 * H && wx.gust[k] >= WAVES.gust && onshore(wx.dir[k]) > 0.6);
  if (waves) rank = Math.max(rank, 2);
  // Forecasts more than three days out are only good enough for a heads-up.
  const early = hw.t - now > 72 * H;
  if (early) rank = Math.min(rank, 1);
  return {
    time: hw.t, tide: hw.tide, peakTime: top.t, peak: top.level, surge: top.surge, ifLate, early, swing, tripped, wave: wave && !early, waves: waves && !early, barriersBy: Math.min(top.t, hw.t) - 2 * H,
    rank, status: NAMES[rank], ...w,
    nearMiss: rank === 0 && surgePeak.surge >= 0.8 ? { time: surgePeak.t, surge: surgePeak.surge } : null,
  };
}

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = d => POINTS[Math.round(d / 45) % 8];
export const clock = t => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit', hour12: false }).format(t * 1000);
export const day = t => new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', weekday: 'long' }).format(t * 1000);
// "Saturday 26 December" and "Sat 26 Dec"
export const date = t => `${day(t)} ${new Intl.DateTimeFormat('en-IE', { timeZone: 'Europe/Dublin', day: 'numeric', month: 'long' }).format(t * 1000)}`;
export const shortDate = t => { const [d, n, mon] = date(t).split(' '); return `${d.slice(0, 3)} ${n} ${mon.slice(0, 3)}`; };
export const m = x => x.toFixed(1) + '\u00a0m';

export function compare(level) {
  const d = level - MARKS.debi;
  if (d >= 0.05) return `${Math.round(d * 100)} cm above the Debi flood`;
  if (d > -0.05) return 'the same height as the Debi flood';
  return `${Math.round(-d * 100)} cm below the Debi flood`;
}

function describe(x) {
  if (x.tripped) return `The sea just jumped at Inis Mór and could reach you within the hour.`;
  const tide = `High tide ${clock(x.time)} ${date(x.time)}.`;
  if (x.wave) return `Sudden wave risk, like Debi. ${tide}`;
  return `${tide} Sea ${compare(x.peak)}${x.ifLate > x.peak + 0.15 ? `, but could reach ${m(x.ifLate)}` : ''}.`;
}
// "tonight before bed" is easier to act on than "02:40".
export function deadline(x, now) {
  if (x.barriersBy <= now + 1800) return 'now';
  const h = +clock(x.barriersBy).slice(0, 2);
  if (h >= 22 || h < 8) {
    const eve = x.barriersBy - (h < 8 ? 86400 : 0);
    return x.barriersBy - now < 8 * H ? `before you go to bed, by ${clock(x.barriersBy)} at the latest` : `before bed on ${date(eve)}`;
  }
  return `by ${clock(x.barriersBy)} ${date(x.barriersBy)}`;
}
const TITLES = [null, 'Keep an eye on it', 'Possible flood: clear up outside', 'PUT UP THE BARRIERS'];
const advice = (x, now) => [null, 'Nothing to do yet.',
  x.waves ? `Big waves at high tide could throw stones and seaweed at the windows. Put the window boards up ${deadline(x, now)} and clear up outside. Have the barriers ready.` : 'Clear up outside so nothing can float into the windows. Have the barriers and tape ready.',
  `Do it ${deadline(x, now)}.${x.barriersBy - now > 4 * H ? ' Clear up outside first.' : ''}${x.waves ? ' Window boards too.' : ''}`][x.rank];

// Is a stormy high tide close enough to watch the sea minute by minute?
export function stormTide(result, data, now) {
  const near = result.tides.some(x => x.time - now < 3.5 * H && x.time - now > -1.5 * H && (x.rank >= 2 || x.tide >= 1.9));
  return near && (result.tides[0].rank >= 2 || data.wx.time.some((t, k) => Math.abs(t - now) <= 3 * H && data.wx.gust[k] >= 55));
}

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
      out.push({ kind, title: (x.tripped ? 'WAVE COMING: ' : kind === 'final' ? 'SOON: ' : '') + (x.rank === 2 && x.waves ? 'PUT UP THE WINDOW BOARDS' : TITLES[x.rank]), time: x.time, message: `${x.tripped ? 'Barriers up now, then get upstairs. ' + describe(x) : advice(x, now) + ' ' + describe(x)}${x.rank === 3 ? ' Emergency: 112.' : ''}`, priority: [0, 3, 4, 5][x.rank] });
      cur.sentAt = now;
      cur.rank = x.rank;
      cur.waves = x.waves;
    };
    const left = Math.max(x.peakTime, x.time) - now;
    if (x.tripped && !cur.tripped) { // always worth waking people for, even if already warned
      push('wave');
      cur.tripped = cur.final = true;
    } else if (left > 0 && (x.rank > cur.rank || (x.waves && !cur.waves && x.rank === cur.rank))) {
      push('new');
      if (x.rank >= 2 && left <= 3 * H) cur.final = true;
    } else if (left > 0 && x.rank >= 2 && left <= 3 * H && !cur.final) {
      push('final');
      cur.final = true;
    } else if (cur.tripped) {
      // Never say the risk has dropped while a wave may still be on its way.
    } else if (left > 0 && cur.rank - x.rank >= 2 || (cur.rank > 0 && x.rank === 0 && left > 0)) {
      if (cur.rank >= 2) out.push({ kind: 'clear', title: 'Flood risk has dropped', time: x.time, message: `${date(x.time)} ${clock(x.time)} high tide now looks lower: ${compare(x.peak)}. Keep an eye on it.`, priority: 3 });
      cur.rank = x.rank;
      cur.final = cur.waves = false;
    }
    if (cur.rank > 0) kept.push(cur);
  }
  for (const s of old) if (!used.has(s)) kept.push(s);
  return { alerts: out, state: { ...state, tides: kept } };
}

// Marks our own homework: what we said about 12 hours ahead against what the Oranmore gauge then showed.
// log: [{ time, said, was }]   local: { times, levels }
export function score(log, result, localSeries, now) {
  const out = (log || []).map(e => ({ ...e }));
  for (const x of result.tides) {
    const left = x.time - now;
    if (left < 11 * H || left > 13 * H || out.some(e => Math.abs(e.time - x.time) < 3 * H)) continue;
    out.push({ time: x.time, said: +x.peak.toFixed(2), was: null });
  }
  if (localSeries) for (const e of out) {
    if (e.was != null || now - e.time < 2 * H) continue;
    const near = localSeries.time.map((t, i) => [t, localSeries.level[i]]).filter(p => Math.abs(p[0] - e.time) <= 2 * H);
    if (near.length >= 10) e.was = Math.max(...near.map(p => p[1]));
  }
  return out.filter(e => e.was != null || now - e.time < 36 * H).slice(-120);
}
export function accuracy(log) {
  const d = (log || []).filter(e => e.was != null).map(e => Math.abs(e.said - e.was)).sort((a, b) => a - b);
  return d.length < 4 ? null : { tides: d.length, typical: d[d.length >> 1], worst: d[d.length - 1] };
}

// Met Éireann warnings worth waking someone for: orange or red, for Galway or our sea. Each is told once,
// and again only if it goes up a level or a separate one is issued.
export function seriousWarnings(list, told, now) {
  const RANK = { orange: 2, red: 3 }, kept = (told || []).filter(t => t.to > now - 6 * H).map(t => ({ ...t })), fresh = [];
  for (const w of list || []) {
    const rank = RANK[w.level]; if (!rank) continue;
    const to = Number.isFinite(w.to) ? w.to : now + 24 * H, from = Number.isFinite(w.from) ? w.from : now;
    const same = kept.find(t => t.type === w.type && t.sea === w.sea && from <= t.to + 6 * H);
    if (!same || rank > same.rank) fresh.push(w);
    if (same) { same.rank = Math.max(same.rank, rank); same.to = Math.max(same.to, to); } else kept.push({ type: w.type, sea: w.sea, rank, to });
  }
  const top = fresh.some(w => w.level === 'red') ? 'Red' : 'Orange', day = t => Number.isFinite(t) ? ` From ${shortDate(t)} ${clock(t)}.` : '';
  return { told: kept, alert: fresh.length ? { title: `Met Éireann: ${top} warning`, priority: top === 'Red' ? 5 : 4, message: `${fresh.map(w => `${w.headline}.${day(w.from)}`).join(' ')} Our own flood alarm is separate: it will tell you if you need the barriers.` } : null };
}

// The Marine Institute supplies the official tide and the Inis Mor gauge. Without it the forecast runs on a backup and the
// sudden wave alarm cannot work, so say so once after 3 hours, and once when it is back. state: { since, told } or null
export function outage(state, missing, now) {
  if (!missing.includes('tide') || !missing.includes('outer')) {
    return { state: null, alert: state && state.told ? { title: 'Flood watch is fully working again', message: 'The Marine Institute is back. The sudden wave alarm is on.', priority: 2 } : null };
  }
  const s = state || { since: now, told: false };
  if (s.told || now - s.since < 3 * H) return { state: s, alert: null };
  return { state: { ...s, told: true }, alert: { title: 'Flood watch: wave alarm is off', message: `The Marine Institute has been down since ${clock(s.since)} ${date(s.since)}. We still check tide and wind with a backup, but cannot see a sudden wave coming. In a storm, check met.ie too.`, priority: 3 } };
}
