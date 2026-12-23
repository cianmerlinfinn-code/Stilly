// Moon phase and distance, from the main terms of Meeus, Astronomical Algorithms (chapters 47 and 48).
// Good to about an hour for phase times and a few hundred km for distance.
const rad = Math.PI / 180, DAY = 86400, MONTH = 29.530588 * DAY;

export function moon(t) {
  const T = (t / DAY + 2440587.5 + 0.0008 - 2451545) / 36525;
  const D = (297.8501921 + 445267.1114034 * T - 0.0018819 * T * T) * rad; // elongation from the sun
  const M = (357.5291092 + 35999.0502909 * T) * rad, N = (134.9633964 + 477198.8675055 * T + 0.0087414 * T * T) * rad, F = (93.272095 + 483202.0175233 * T) * rad;
  const s = Math.sin, c = Math.cos;
  const lon = 6.288774 * s(N) + 1.274027 * s(2 * D - N) + 0.658314 * s(2 * D) + 0.213618 * s(2 * N) - 0.185116 * s(M) - 0.114332 * s(2 * F) + 0.058793 * s(2 * D - 2 * N) + 0.057066 * s(2 * D - M - N) + 0.053322 * s(2 * D + N) + 0.045758 * s(2 * D - M) - 0.040923 * s(M - N) - 0.03472 * s(D) - 0.030383 * s(M + N);
  const sun = 1.914602 * s(M) + 0.019993 * s(2 * M);
  const angle = (((D / rad + lon - sun) % 360) + 360) % 360; // 0 new, 90 first quarter, 180 full
  const km = 385000.56 - 20905.355 * c(N) - 3699.111 * c(2 * D - N) - 2955.968 * c(2 * D) - 569.925 * c(2 * N) + 48.888 * c(M) + 246.158 * c(2 * D - 2 * N) - 204.586 * c(2 * D - M) - 170.733 * c(2 * D + N) - 152.138 * c(2 * D - M - N) - 129.62 * c(M - N) + 108.743 * c(D) + 104.755 * c(M + N);
  return { angle, km, lit: (1 - Math.cos(angle * rad)) / 2 };
}

// The full or new moon nearest to time t. Both pull the biggest tides, a day or two later.
export function nearestSyzygy(t) {
  let best = null;
  for (const [name, target] of [['New moon', 0], ['Full moon', 180]]) {
    let x = t;
    for (let i = 0; i < 6; i++) x += ((target - moon(x).angle + 540) % 360 - 180) / 360 * MONTH;
    if (!best || Math.abs(x - t) < Math.abs(best.time - t)) best = { name, time: x, km: moon(x).km };
  }
  return { ...best, close: best.km < 361000 }; // close = a "supermoon", full or new
}
