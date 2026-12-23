// The six sleep sounds. White, pink, brown and delta are made on the phone; rain and ocean are Stilly's own recordings.
export const SOUNDS = [
  { id: 'white', name: 'White', say: 'White noise: a steady hush, like a fan. Best for covering up other sounds.', icon: '<path d="M6 8h.01M13 6h.01M20 9h.01M26 6h.01M9 14h.01M16 13h.01M23 15h.01M5 20h.01M12 21h.01M19 20h.01M26 22h.01M8 27h.01M16 27h.01M23 27h.01" stroke-width="3"/>' },
  { id: 'pink', name: 'Pink', say: 'Pink noise: softer than white, like steady rain far away.', icon: '<path d="M3 10c4-6 7-6 11 0s7 6 11 0q2-3 4-4M3 18c4-5 7-5 11 0s7 5 11 0q2-2 4-3M3 26c4-4 7-4 11 0s7 4 11 0q2-1 4-2"/>' },
  { id: 'brown', name: 'Brown', say: 'Brown noise: deep and low, like a distant waterfall.', icon: '<path d="M3 23c5 0 6-13 13-13s8 13 13 13M8 27h16"/>' },
  { id: 'rain', name: 'Rain', say: 'Real rain falling on leaves.', icon: '<path d="M9 5c-3 5-4 7-4 9a4 4 0 0 0 8 0c0-2-1-4-4-9zM23 5c-3 5-4 7-4 9a4 4 0 0 0 8 0c0-2-1-4-4-9zM16 16c-3 5-4 7-4 9a4 4 0 0 0 8 0c0-2-1-4-4-9z"/>' },
  { id: 'ocean', name: 'Ocean', say: 'Slow, deep waves.', icon: '<path d="M3 21c4 0 6-10 13-10 5 0 7 4 5 7s-5 2-5 0 2-3 3-1M3 27c5 0 8-2 13-2s8 2 13 2"/>' },
  { id: 'delta', name: 'Delta', say: 'Headphones on. Two low tones that beat together three times a second, close to the rhythm of deep sleep.', icon: '<path d="M6 20v-4a10 10 0 0 1 20 0v4"/><rect x="4" y="19" width="5" height="8" rx="2"/><rect x="23" y="19" width="5" height="8" rx="2"/>' },
];
const FADE_IN = 4, FADE_OUT = 300, files = {};
let ctx;

// Join the end of a sound to its beginning with a crossfade, so it loops with no click.
function seamless(c, chans, rate, over) {
  const n = chans[0].length, k = Math.min(Math.floor(over * rate), n >> 1), buf = c.createBuffer(2, n - k, rate);
  for (let ch = 0; ch < 2; ch++) {
    const from = chans[ch % chans.length], to = buf.getChannelData(ch);
    for (let i = 0; i < n - k; i++) to[i] = i < k ? from[i] * Math.sin(i / k * Math.PI / 2) + from[n - k + i] * Math.cos(i / k * Math.PI / 2) : from[i];
  }
  return buf;
}
function noise(c, kind) {
  const n = c.sampleRate * 24, chans = [0, 1].map(() => {
    const d = new Float32Array(n); let l = 0, a = 0, b = 0, e = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'brown') { l = l * .996 + w * .03; d[i] = l; }
      else { a = .99765 * a + w * .099046; b = .963 * b + w * .2965164; e = .57 * e + w * 1.0526913; d[i] = (a + b + e + w * .1848) * .2; }
    }
    return d;
  });
  return seamless(c, chans, c.sampleRate, 1);
}
async function recording(c, name) {
  if (!files[name]) files[name] = fetch(`../snd/${name}.mp3`).then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); }).catch(e => { delete files[name]; throw e; });
  const b = await c.decodeAudioData((await files[name]).slice(0)), cut = Math.floor(.1 * b.sampleRate);
  return seamless(c, [...Array(b.numberOfChannels).keys()].map(i => b.getChannelData(i).slice(cut, b.length - cut)), b.sampleRate, 2);
}
// LEVEL evens out how loud the six sound next to each other.
const LEVEL = { white: .1, pink: .3, brown: .8, rain: 1, ocean: 1, delta: 1 };
export async function build(c, id, out) {
  const made = [], g = c.createGain(); g.gain.value = LEVEL[id]; g.connect(out);
  const loop = (buffer, to, rate = 1, at = 0) => { const s = c.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, at * buffer.duration); made.push(s); };
  const low = (f, to) => { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = f; q.connect(to); return q; };
  if (id === 'rain') loop(await recording(c, 'rain'), low(6000, g));
  else if (id === 'ocean') { const b = await recording(c, 'sea'), f = low(1300, g); loop(b, f, .86); loop(b, f, .8, .5); }
  else if (id === 'delta') {
    [[-1, 108.5], [1, 111.5]].forEach(([side, hz]) => { const o = c.createOscillator(), p = c.createStereoPanner(), v = c.createGain(); o.frequency.value = hz; p.pan.value = side; v.gain.value = .13; o.connect(v).connect(p).connect(g); o.start(); made.push(o); });
    const bed = c.createGain(); bed.gain.value = .25; bed.connect(g); loop(noise(c, 'brown'), bed);
  } else loop(noise(c, id), id === 'white' ? low(9000, g) : g);
  return made;
}

// Plays one sound. Fades are set on the audio clock, so they still happen with the phone locked.
export async function start(id, { volume, minutes, ended }) {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not supported */ }
  if (!ctx || ctx.state === 'closed') ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
  const c = ctx; c.resume().catch(() => {});
  const fade = c.createGain(), vol = c.createGain(); fade.gain.value = 0; fade.connect(vol);
  const limit = c.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 20; limit.attack.value = .002; vol.connect(limit).connect(c.destination); // no sudden loud drops
  const loud = v => v * v * 1.6; vol.gain.value = loud(volume);
  const made = await build(c, id, fade), t0 = c.currentTime; let timer, over = false;
  const p = {
    endsAt: 0,
    setVolume(v) { vol.gain.setTargetAtTime(loud(v), c.currentTime, .1); },
    setMinutes(m) {
      const now = c.currentTime, g = fade.gain, at = Math.min(1, (now - t0) / FADE_IN), end = now + m * 60;
      clearTimeout(timer); g.cancelScheduledValues(0); g.setValueAtTime(at, now); g.linearRampToValueAtTime(1, now + FADE_IN * (1 - at) + .01);
      p.endsAt = Date.now() + m * 60000;
      if (m) { g.setValueAtTime(1, end - Math.min(FADE_OUT, m * 30)); g.linearRampToValueAtTime(0, end); check(end); }
    },
    stop() {
      if (over) return; over = true; clearTimeout(timer);
      const now = c.currentTime, g = fade.gain, at = g.value; g.cancelScheduledValues(0); g.setValueAtTime(at, now); g.linearRampToValueAtTime(0, now + .6);
      made.forEach(s => s.stop(now + .7)); setTimeout(() => { vol.disconnect(); limit.disconnect(); }, 900);
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'none';
    },
  };
  const check = end => { timer = setTimeout(() => { if (c.currentTime < end) return check(end); p.stop(); ended(); }, Math.max(500, (end - c.currentTime) * 1000)); };
  p.setMinutes(minutes);
  if (navigator.mediaSession && window.MediaMetadata) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: SOUNDS.find(s => s.id === id).name, artist: 'Stilly Sleep' });
    navigator.mediaSession.playbackState = 'playing';
    ['pause', 'stop'].forEach(a => { try { navigator.mediaSession.setActionHandler(a, () => { p.stop(); ended(); }); } catch { /* not supported */ } });
  }
  return p;
}
