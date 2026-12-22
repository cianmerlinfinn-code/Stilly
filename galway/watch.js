// Runs on a schedule (see .github/workflows/galway-flood-watch.yml). Sends phone alerts through ntfy.
// Usage: node watch.js <state-dir>      Test message: node watch.js <state-dir> --test
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from './sources.js';
import { assess, decideAlerts } from './core.js';

const dir = process.argv[2] || '.';
const file = join(dir, 'status.json');
const topic = process.env.NTFY_TOPIC;
const page = process.env.PAGE_URL;
const now = Math.floor(Date.now() / 1000);

async function send({ title, message, priority }) {
  if (!topic) { console.log('NOT SENT (no NTFY_TOPIC):', title, '|', message); return; }
  const r = await fetch('https://ntfy.sh/', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic, title, message, priority, tags: [priority >= 4 ? 'rotating_light' : 'ocean'], ...(page ? { click: page } : {}) }),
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

const status = { ...old, checked: now, alertsOn: Boolean(topic) };
let failed = null;
try {
  const result = assess(await load(fetch, now));
  if (!result.worst) throw new Error('No tides could be worked out');
  const { alerts, state } = decideAlerts(result, old.state || {}, now);
  if ((old.failures || 0) >= 6) alerts.push({ title: 'Flood watch is working again', message: 'Live data is back.', priority: 2 });
  for (const a of alerts) await send(a);
  Object.assign(status, { state, ok: now, failures: 0, worst: result.worst });
  console.log(result.worst.status, `peak ${result.worst.peak.toFixed(2)} m`, `${alerts.length} alert(s)`);
} catch (e) {
  // State is left as it was, so an alert that could not be sent is tried again next time.
  failed = e;
  status.failures = (old.failures || 0) + 1;
  if (status.failures === 6) {
    await send({ title: 'Flood watch cannot see', message: 'No live data for over an hour. Check met.ie yourself until this clears.', priority: 3 }).catch(() => {});
  }
}
writeFileSync(file, JSON.stringify(status));
if (failed) { console.error(failed); process.exitCode = 1; }
