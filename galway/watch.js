// Runs on a schedule (see .github/workflows/galway-flood-watch.yml). Sends phone alerts through ntfy.
// Usage: node watch.js <state-dir>      Test message: node watch.js <state-dir> --test
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load, oranmoreGauge } from './sources.js';
import { assess, decideAlerts, score, stormTide } from './core.js';

const dir = process.argv[2] || '.';
const file = join(dir, 'status.json');
const topic = process.env.NTFY_TOPIC;
const community = process.env.COMMUNITY_TOPIC; // optional: neighbours get only the serious ones
const page = process.env.PAGE_URL;

async function send({ title, message, priority }, topic = process.env.NTFY_TOPIC) {
  if (!topic) { console.log('NOT SENT (no NTFY_TOPIC):', title, '|', message); return; }
  const r = await fetch('https://ntfy.sh/', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic, title, message, priority, tags: [priority >= 4 ? 'rotating_light' : 'ocean'], ...(page ? { click: `${page}#todo`, actions: [{ action: 'view', label: 'Show me what to do', url: `${page}#todo` }] } : {}) }),
  });
  if (!r.ok) throw new Error(`ntfy: HTTP ${r.status}`);
}

if (process.argv.includes('--test')) {
  if (!topic) throw new Error('NTFY_TOPIC is not set');
  await send({ title: 'Test: Galway flood watch', message: 'This is only a test. Your phone alerts are working.', priority: 4 });
  console.log('Test alert sent');
  process.exit(0);
}

let old = {};
try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }

async function check() {
  const now = Math.floor(Date.now() / 1000);
  const status = { ...old, checked: now, alertsOn: Boolean(topic) };
  let danger = false, failed = null;
  try {
    const data = await load(fetch, now);
    const bridge = await oranmoreGauge(fetch).catch(e => { console.warn(e.message); return null; });
    if (bridge) data.local = bridge.last;
    const result = assess(data);
    if (!result.worst) throw new Error('No tides could be worked out');
    const { alerts, state } = decideAlerts(result, old.state || {}, now);
    if ((old.failures || 0) >= 6) alerts.push({ title: 'Flood watch is working again', message: 'Live data is back.', priority: 2 });
    for (const a of alerts) await send(a);
    if (community) {
      for (const a of alerts.filter(a => a.priority === 5 || a.kind === 'clear')) {
        const note = { ...a, title: a.kind === 'clear' ? a.title : 'Sea flood risk at Oranmore', message: `${a.message} Home-made forecast, not an official warning: check met.ie.` };
        await send(note, community).catch(e => console.error('Neighbours not told:', e.message)); // never hold up the household's own alert
      }
    }
    Object.assign(status, { state, ok: now, failures: 0, worst: result.worst, local: bridge ? bridge.last : old.local, log: score(old.log, result, bridge, now) });
    danger = stormTide(result, data, now);
    console.log(new Date(now * 1000).toISOString(), result.worst.status, `peak ${result.worst.peak.toFixed(2)} m`, `Oranmore Bridge ${bridge ? bridge.last.level.toFixed(2) + ' m' : 'down'}`, `Inis Mor jump ${result.jump ? result.jump.rise.toFixed(2) + ' m' : 'unknown'}`, `${alerts.length} alert(s)`);
  } catch (e) {
    // State is left as it was, so an alert that could not be sent is tried again next time.
    failed = e;
    console.error(e);
    status.failures = (old.failures || 0) + 1;
    if (status.failures === 6) {
      await send({ title: 'Flood watch cannot see', message: 'No live data for a while. Check met.ie yourself until this clears.', priority: 3 }).catch(() => {});
    }
  }
  writeFileSync(file, JSON.stringify(status));
  old = status;
  return { danger, failed };
}

// Every 15 minutes is too slow to catch a sudden wave, so stay and check every 4 minutes around a stormy high tide.
const until = Date.now() + 50 * 60000;
let last = await check(), close = last.danger;
while (close && Date.now() < until) {
  await new Promise(done => setTimeout(done, 4 * 60000));
  last = await check();
  if (!last.failed) close = last.danger;
}
if (last.failed) process.exitCode = 1;
