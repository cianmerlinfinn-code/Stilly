// Runs on a schedule (see .github/workflows/galway-flood-watch.yml). Sends phone alerts through ntfy.
// Usage: node watch.js <state-dir>      Test message: node watch.js <state-dir> --test
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, metEireann, oranmoreGauge } from './sources.js';
import { assess, decideAlerts, outage, score, seriousWarnings, stormTide } from './core.js';

const dir = process.argv[2] || '.';
const file = join(dir, 'status.json');
const topic = process.env.NTFY_TOPIC;
const community = process.env.COMMUNITY_TOPIC; // optional: neighbours get only the serious ones
const page = process.env.PAGE_URL;

async function send({ title, message, priority, open = '#todo', label = 'Show me what to do' }, topic = process.env.NTFY_TOPIC) {
  if (!topic) { console.log('NOT SENT (no NTFY_TOPIC):', title, '|', message); return; }
  const r = await fetch('https://ntfy.sh/', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic, title, message, priority, tags: [priority >= 4 ? 'rotating_light' : 'ocean'], ...(page ? { click: page + open, actions: [{ action: 'view', label, url: page + open }] } : {}) }),
  });
  if (!r.ok) throw new Error(`ntfy: HTTP ${r.status}`);
}

// Email: post the alert as an issue on this project that names its owner. GitHub then emails the owner,
// so no address or password is kept here, and it still works if ntfy is down.
async function email({ title, message }) {
  const { GH_TOKEN, GITHUB_REPOSITORY: repo } = process.env;
  if (!GH_TOKEN || !repo) { console.log('NOT EMAILED (not on GitHub):', title); return; }
  const r = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'flood-watch' },
    body: JSON.stringify({ title, body: `**${message}**\n\n${page ? `[Show me what to do](${page}#todo)\n\n` : ''}Home-made forecast, not an official warning. For @${repo.split('/')[0]}` }),
  });
  if (!r.ok) throw new Error(`GitHub email: HTTP ${r.status}`);
}

// Both ways at once. Only a failed phone alert is tried again; an email that went out is not repeated.
async function tell(a, status) {
  const key = `${a.title}|${Math.round((a.time || 0) / 21600)}`, mailed = (status.mailed || []).slice(-20);
  const [phone, mail] = await Promise.allSettled([send(a), mailed.includes(key) ? null : email(a)]);
  if (mail.status === 'fulfilled') status.mailed = mailed.includes(key) ? mailed : [...mailed, key]; else console.error(mail.reason.message);
  if (phone.status === 'rejected') throw phone.reason;
  if (!topic && mail.status === 'rejected') throw mail.reason;
}

if (process.argv.includes('--test')) {
  await email({ title: 'Test: Oranmore Flood Watch', message: 'This is only a test. Your email alerts are working.' });
  if (!topic) { console.log('Test email sent. NTFY_TOPIC is not set, so no phone alert.'); process.exit(0); }
  await send({ title: 'Test: Oranmore Flood Watch', message: 'This is only a test. Your phone alerts are working.', priority: 4 });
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
    if ((old.failures || 0) >= 6) alerts.push({ title: 'Flood watch is working again', time: now, message: 'Live data is back.', priority: 2 });
    for (const a of alerts) await tell(a, status);
    if (community) {
      for (const a of alerts.filter(a => a.priority === 5 || a.kind === 'clear')) {
        const note = { ...a, title: a.kind === 'clear' ? a.title : 'Sea flood risk at Oranmore', message: `${a.message} Home-made forecast, not an official warning: check met.ie.` };
        await send(note, community).catch(e => console.error('Neighbours not told:', e.message)); // never hold up the household's own alert
      }
    }
    Object.assign(status, { state, ok: now, failures: 0, worst: result.worst, local: bridge ? bridge.last : old.local, log: score(old.log, result, bridge, now) });
    danger = stormTide(result, data, now);
    // Phone only. Kept apart, so trouble sending this never holds up a flood alert.
    try {
      const o = outage(old.outage, data.missing, now);
      if (o.alert) await send({ ...o.alert, open: '', label: 'Open the app' });
      status.outage = o.state;
    } catch (e) { console.error('Outage note not sent, will try again:', e.message); }
    console.log(new Date(now * 1000).toISOString(), result.worst.status, `peak ${result.worst.peak.toFixed(2)} m`, `Oranmore Bridge ${bridge ? bridge.last.level.toFixed(2) + ' m' : 'down'}`, `Inis Mor jump ${result.jump ? result.jump.rise.toFixed(2) + ' m' : 'unknown'}`, `${alerts.length} alert(s)`);
  } catch (e) {
    // State is left as it was, so an alert that could not be sent is tried again next time.
    failed = e;
    console.error(e);
    status.failures = (old.failures || 0) + 1;
    if (status.failures === 6) {
      await tell({ title: 'Flood watch cannot see', time: now, message: 'No live data for a while. Check met.ie yourself until this clears.', priority: 3 }, status).catch(() => {});
    }
  }
  // Met Éireann's own serious warnings. Kept apart, so it still works if our forecast fails. Phone only, no email.
  try {
    const { told, alert } = seriousWarnings((await metEireann(fetch, now)).warnings, old.met, now);
    if (alert) await send({ ...alert, open: '#met', label: 'Read the warning' });
    status.met = told;
  } catch (e) { console.error('Met Éireann warning not sent, will try again:', e.message); }
  writeFileSync(file, JSON.stringify(status));
  if (process.env.SAVE) try { execFileSync('sh', [process.env.SAVE, dir], { stdio: 'inherit' }); } catch (e) { console.error('Not saved:', e.message); }
  old = status;
  return { danger, failed };
}

// GitHub often starts these runs an hour apart. That is too slow to catch a sudden wave, so around a stormy high tide
// stay on and check every 4 minutes until it has passed.
const until = Date.now() + 5 * 3600000;
let last = await check(), close = last.danger;
while (close && Date.now() < until) {
  await new Promise(done => setTimeout(done, 4 * 60000));
  last = await check();
  if (!last.failed) close = last.danger;
}
if (last.failed) process.exitCode = 1;
