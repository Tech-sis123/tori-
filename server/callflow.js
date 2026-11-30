// What happens on a Tori phone call, step by step. Works for Infobip (see infobip.js).
//
// CALL 1 (the child asks):            CALL 2 (Tori calls back with the episode):
//   start   -> pick a language          ep_part1 -> story + question 1   (press 1/2/3)
//   lang    -> pick a subject           ep_q1    -> right or wrong branch
//   subject -> "say what you want"      ep_part2 -> story + question 2   (press 1/2/3)
//   record  -> "it's cooking, bye"      ep_q2    -> right or wrong branch
//   (hang up: transcribe, write, voice, ep_end   -> ending, goodbye
//    then ring back as call 2)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PUBLIC_URL, MEDIA_DIR, LANGUAGES } = require('./config');
const store = require('./store');
const speech = require('./speech');
const claude = require('./claude');
const episodes = require('./episodes');
const infobip = require('./infobip');

const SECRET = process.env.CALL_SECRET || crypto.randomBytes(16).toString('hex');
const sign = (cid) => crypto.createHmac('sha256', SECRET).update(cid).digest('hex').slice(0, 24);
const newCid = () => 'call_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const LANG_KEYS = { 1: 'en', 2: 'yo', 3: 'ig', 4: 'ha' };
const SUBJECT_KEYS = { 1: 'math', 2: 'english', 3: 'science' };

// English source for every spoken prompt. Translated by Claude once per language, then voiced by Spitch.
const PROMPTS = {
  subjects: 'Press 1 for Maths. Press 2 for English. Press 3 for Science.',
  ask: 'After the beep, tell me what you want to learn today. Then wait.',
  cooking: 'Wonderful! Your story is cooking. Tori will call you back in about two minutes. Bye bye!',
  noKey: 'I did not hear a key. Let us try again.',
  again: 'Press a number on your phone to help.',
  bye: 'Thank you for learning with Tori. Come back tomorrow for a new story. Bye bye!',
  callback: 'Hello! It is Tori. Your story is ready. Listen well!',
};
const LANGUAGE_MENU = {
  en: 'Welcome to Tori! For English, press 1.',
  yo: 'Fún Yorùbá, tẹ 2.',
  ig: 'Maka Igbo, pịa 3.',
  ha: 'Don Hausa, danna 4.',
};

const abs = (p) => (p && !p.startsWith('http') ? PUBLIC_URL + p : p);
function mediaUrl(file) {
  if (!file) return '';
  return abs('/media/' + path.relative(MEDIA_DIR, file).split(path.sep).join('/'));
}

async function line(lang, key) {
  const t = await claude.translatePrompts(lang, PROMPTS);
  const file = await speech.tts(t[key] || PROMPTS[key], { lang, speaker: 'narrator' });
  return mediaUrl(file);
}

// The language menu says each option in its own language, joined into one clip.
async function languageMenu() {
  const out = path.join(MEDIA_DIR, 'tts', 'language-menu.mp3');
  if (fs.existsSync(out)) return mediaUrl(out);
  const parts = [];
  for (const [lang, text] of Object.entries(LANGUAGE_MENU)) parts.push(await speech.tts(text, { lang, speaker: 'narrator' }));
  const { concatAudio } = require('./render');
  return mediaUrl(await concatAudio(parts, out));
}

const reply = (c, audio, want, step, done = 'no') => ({ cid: c.id, tok: sign(c.id), audio, want, step, done, digits: '' });

// Infobip asks what to do next.
async function step({ c: cid, t: tok, step: st, digits }) {
  let c = cid && store.getCall(cid);
  if (c && tok !== sign(c.id)) c = null;
  if (!c) {
    // A new inbound call (the child dialled our number), or an unknown id: start fresh.
    c = store.putCall({ id: newCid(), direction: 'inbound', createdAt: new Date().toISOString(), state: 'start' });
    st = 'start';
  }
  const d = String(digits || '').replace(/[^\d]/g, '');
  const lang = c.language || 'en';

  switch (st || 'start') {
    case 'start':
      return reply(c, await languageMenu(), 'choice', 'lang');
    case 'lang':
      if (!LANG_KEYS[d]) return reply(c, await languageMenu(), 'choice', 'lang');
      c.language = LANG_KEYS[d];
      store.putCall(c);
      return reply(c, await line(c.language, 'subjects'), 'choice', 'subject');
    case 'subject':
      if (!SUBJECT_KEYS[d]) return reply(c, await line(lang, 'subjects'), 'choice', 'subject');
      c.subject = SUBJECT_KEYS[d];
      store.putCall(c);
      return reply(c, await line(lang, 'ask'), 'record', 'recorded');
    case 'recorded':
      c.state = 'waiting_for_hangup';
      store.putCall(c);
      return reply(c, await line(lang, 'cooking'), '', 'end', 'yes');

    // ---- Call 2: the episode ----
    case 'ep_part1': {
      const hello = await line(lang, 'callback');
      c.segmentsPlayed = ['hello'];
      store.putCall(c);
      return reply(c, hello, '', 'ep_part1b');
    }
    case 'ep_part1b':
      return reply(c, abs(store.getEpisode(c.episodeId).segments.part1.audio), 'choice', 'ep_q1');
    case 'ep_q1':
    case 'ep_q2': {
      const n = st === 'ep_q1' ? 1 : 2;
      const ep = store.getEpisode(c.episodeId);
      if (!d) {
        c.misses = (c.misses || 0) + 1;
        store.putCall(c);
        if (c.misses < 2) return reply(c, await line(lang, 'noKey'), '', n === 1 ? 'ep_part1b' : 'ep_part2');
      }
      const res = episodes.answer(ep.id, n, d || '0', 'call');
      const seg = ep.segments[res ? res.next : `q${n}-wrong`];
      return reply(c, abs(seg.audio), '', n === 1 ? 'ep_part2' : 'ep_end');
    }
    case 'ep_part2': {
      const ep = store.getEpisode(c.episodeId);
      const hasQ2 = ep.segments['q2-right'];
      return reply(c, abs(ep.segments.part2.audio), hasQ2 ? 'choice' : '', hasQ2 ? 'ep_q2' : 'ep_end');
    }
    case 'ep_end': {
      const ep = store.getEpisode(c.episodeId);
      return reply(c, abs(ep.segments.ending.audio), '', 'ep_bye');
    }
    case 'ep_bye':
      return reply(c, await line(lang, 'bye'), '', 'end', 'yes');
    default:
      return reply(c, await line(lang, 'bye'), '', 'end', 'yes');
  }
}

// Start call 1 ourselves (the "Call me" button on the web, or the demo dashboard).
async function startCall(phone, { language } = {}) {
  if (!infobip.enabled()) throw new Error('Phone calls need IB_BASE_URL and IB_API_KEY in .env');
  if (!PUBLIC_URL) throw new Error('Set PUBLIC_URL in .env so Infobip can reach this server');
  if (!speech.enabled()) throw new Error('Phone calls need SPITCH_API_KEY in .env for the voices');
  const c = store.putCall({ id: newCid(), direction: 'outbound', phone, createdAt: new Date().toISOString(), state: 'start' });
  const params = { cid: c.id, tok: sign(c.id), step: 'start' };
  if (language && LANGUAGES[language]) { c.language = language; params.step = 'lang'; params.digits = Object.keys(LANG_KEYS).find((k) => LANG_KEYS[k] === language); }
  c.messageId = await infobip.dial(phone, PUBLIC_URL, params);
  store.putCall(c);
  return c;
}

// Infobip's end-of-call report. For call 1 this is our cue to make the episode.
async function report(body) {
  const results = (body && (body.results || body.reports)) || [body];
  for (const r of results) {
    const cid = r.callbackData;
    let c = cid && store.getCall(cid);
    const from = r.from || (r.voiceCall && r.voiceCall.from);
    if (!c) {
      // Inbound call: match the most recent inbound call still waiting for its hang-up.
      c = Object.values(store.db.calls).filter((x) => x.direction === 'inbound' && x.state === 'waiting_for_hangup' && !x.phone).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (c) { c.phone = from ? '+' + String(from).replace(/[^\d]/g, '') : null; c.messageId = r.messageId; }
    }
    if (!c) continue;
    c.lastReport = { status: r.status && (r.status.groupName || r.status.name), at: new Date().toISOString() };
    store.putCall(c);
    if (c.state === 'waiting_for_hangup') makeEpisodeForCall(c).catch((e) => console.error('Callback episode failed:', e.message));
  }
}

async function makeEpisodeForCall(c) {
  c.state = 'cooking';
  store.putCall(c);
  let topic = '';
  try {
    const audio = c.messageId ? await infobip.fetchRecording(c.messageId) : null;
    if (audio) {
      const file = path.join(MEDIA_DIR, 'recordings', c.id + '.wav');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, audio);
      topic = await speech.stt(file, c.language || 'en');
      c.heard = topic;
    }
  } catch (e) { console.warn('Could not transcribe the call:', e.message); }
  store.putCall(c);
  const ep = await episodes.build({ language: c.language || 'en', subject: c.subject || 'math', topic, channel: 'call', phone: c.phone, callId: c.id });
  c.episodeId = ep.id;
  store.putCall(c);
  await new Promise((resolve, reject) => {
    episodes.bus.on(ep.id, (p) => { if (p.stage === 'ready') resolve(); if (p.stage === 'failed') reject(new Error(p.message)); });
  });
  if (!c.phone) throw new Error('No phone number to call back');
  const back = store.putCall({ id: newCid(), direction: 'outbound', phone: c.phone, language: c.language, subject: c.subject, episodeId: ep.id, parent: c.id, createdAt: new Date().toISOString(), state: 'episode' });
  back.messageId = await infobip.dial(c.phone, PUBLIC_URL, { cid: back.id, tok: sign(back.id), step: 'ep_part1' });
  store.putCall(back);
  c.state = 'called_back';
  store.putCall(c);
}

// Play a ready episode to a phone straight away (demo shortcut from the dashboard).
async function callWithEpisode(phone, episodeId) {
  const ep = store.getEpisode(episodeId);
  if (!ep || ep.status !== 'ready') throw new Error('That episode is not ready yet');
  const c = store.putCall({ id: newCid(), direction: 'outbound', phone, language: ep.language, subject: ep.subject, episodeId, createdAt: new Date().toISOString(), state: 'episode' });
  c.messageId = await infobip.dial(phone, PUBLIC_URL, { cid: c.id, tok: sign(c.id), step: 'ep_part1' });
  store.putCall(c);
  return c;
}

module.exports = { step, startCall, report, callWithEpisode };
