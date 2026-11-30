// Infobip Voice (IVR) for Tori. Same pattern as Tapnod: ONE scenario that loops and asks this
// server what to do next, so the whole call flow lives in callflow.js, not in Infobip's portal.
//
// Each loop turn:
//   1. Infobip POSTs to /api/ib/step with the call id, step and the digits just pressed.
//   2. We answer { audio, want, step, done, cid, tok }. Every field becomes a scenario variable.
//   3. Infobip plays ${audio} (an mp3 on this server, voiced by Spitch in the child's language),
//      then collects 1 key (want=choice), records the child speaking (want=record) or just carries on.
//   4. It loops until done = yes, then hangs up and posts a report to /api/ib/report.
//
// Trial accounts can only call the number you verified when you signed up.
const crypto = require('crypto');
const { IB_BASE_URL, IB_API_KEY, IB_FROM } = require('./config');

const BASE = IB_BASE_URL.replace(/^https?:\/\//, '').replace(/\/+$/, '');
const FROM = IB_FROM.replace(/[^\d]/g, '');
const enabled = () => Boolean(BASE && IB_API_KEY);

async function ib(method, path, body, { raw = false } = {}) {
  const res = await fetch(`https://${BASE}${path}`, {
    method,
    headers: { Authorization: 'App ' + IB_API_KEY, 'Content-Type': 'application/json', Accept: raw ? '*/*' : 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (raw) {
    if (!res.ok) throw new Error(`Infobip ${res.status} downloading file`);
    return Buffer.from(await res.arrayBuffer());
  }
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!res.ok) {
    const err = data.requestError && data.requestError.serviceException;
    throw new Error(`Infobip ${res.status}: ${(err && (err.text || err.messageId)) || text.slice(0, 300)}`);
  }
  return data;
}

function script(stepUrl) {
  const body = '{"c":"${cid}","t":"${tok}","step":"${step}","digits":"${digits}"}';
  return [
    {
      repeat: [
        { request: stepUrl, options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, collectResponse: true } },
        { playFromUrl: '${audio}' },
        {
          switch: 'want',
          case: {
            choice: [{ collectInto: 'digits', options: { maxInputLength: 1, timeout: 10 } }],
            record: [{ record: 7, options: { beep: true, maxSilence: 2, identifier: '${cid}' } }],
            __default: [{ pause: 1 }],
          },
        },
      ],
      while: "${done == 'no'}",
    },
    'hangup',
  ];
}

// One scenario per public address, found by name or created. Use its id to route an inbound
// Infobip number to Tori (Channels and Numbers > your number > Forward to IVR > this scenario).
const scenarios = new Map();
async function scenarioFor(origin) {
  if (process.env.IB_SCENARIO_ID) return process.env.IB_SCENARIO_ID;
  if (scenarios.has(origin)) return scenarios.get(origin);
  const s = script(origin + '/api/ib/step');
  const name = 'tori-' + crypto.createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 10);
  let id = '';
  try {
    const found = await ib('GET', '/voice/ivr/1/scenarios?name=' + encodeURIComponent(name));
    const list = Array.isArray(found) ? found : found.results || [];
    const hit = list.find((x) => x.name === name);
    if (hit) id = hit.id;
  } catch (e) { console.warn('Infobip scenario lookup failed, creating one:', e.message); }
  if (!id) {
    const made = await ib('POST', '/voice/ivr/1/scenarios', {
      name,
      description: 'Tori: learning stories over a phone call',
      script: s,
      notifyUrl: origin + '/api/ib/report',
      notifyContentType: 'application/json',
    });
    id = made.id;
    console.log(`Infobip scenario created: ${id} (${name})`);
  }
  scenarios.set(origin, id);
  return id;
}

// Ring a child. `to` like +2348012345678. `params` become the first scenario variables.
async function dial(to, origin, params) {
  const scenarioId = await scenarioFor(origin);
  const msg = {
    scenarioId,
    destinations: [{ to: String(to).replace(/[^\d]/g, '') }],
    parameters: { audio: '', want: '', done: 'no', digits: '', ...params },
    notifyUrl: `${origin}/api/ib/report`,
    notifyContentType: 'application/json',
    callbackData: params.cid,
    ringTimeout: 45,
  };
  if (FROM) msg.from = FROM;
  const data = await ib('POST', '/voice/ivr/1/messages', { messages: [msg] });
  const m = (data.messages || [])[0] || {};
  const group = m.status && m.status.groupName;
  if (group && !['PENDING', 'DELIVERED'].includes(group)) throw new Error(`Infobip refused the call: ${m.status.description || m.status.name || group}`);
  return m.messageId || data.bulkId || '';
}

// The child's recorded topic (the "say what you want to learn" step). Recordings can take a few
// seconds to appear after the call ends, so we poll.
async function fetchRecording(messageId, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try {
      const data = await ib('GET', '/voice/ivr/1/files?messageId=' + encodeURIComponent(messageId));
      const files = data.files || data.results || [];
      const f = files.find((x) => x.url) || null;
      if (f) {
        const url = f.url.startsWith('http') ? new URL(f.url) : null;
        const path = url ? url.pathname + url.search : f.url;
        return await ib('GET', path, null, { raw: true });
      }
    } catch (e) { console.warn('Recording not ready:', e.message); }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

module.exports = { enabled, dial, scenarioFor, fetchRecording };
