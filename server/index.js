// Tori server: the web app, the episode engine and the phone-call webhooks in one Express app.
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const config = require('./config');
const store = require('./store');
const episodes = require('./episodes');
const speech = require('./speech');
const llm = require('./llm');
const infobip = require('./infobip');
const callflow = require('./callflow');
const { run } = require('./render');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.get('/dashboard', (req, res) => res.redirect(301, '/'));
app.use(express.static(path.join(config.ROOT, 'public'), { extensions: ['html'] }));
app.use('/fonts', express.static(config.FONTS_DIR, { maxAge: '30d' }));
app.use('/media', express.static(config.MEDIA_DIR, { maxAge: '1h' }));

const upload = multer({ dest: path.join(config.MEDIA_DIR, 'uploads'), limits: { fileSize: 15 * 1024 * 1024 } });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(400).json({ error: e.message });
});

app.get('/api/config', (req, res) => {
  res.json({
    languages: config.LANGUAGES,
    subjects: config.SUBJECTS,
    features: { story: llm.enabled(), voice: speech.enabled(), calls: infobip.enabled() && Boolean(config.PUBLIC_URL) },
  });
});

// ---- Episodes ----
app.post('/api/episodes', wrap(async (req, res) => {
  const { language, subject, topic, age, note, channel } = req.body || {};
  if (!config.LANGUAGES[language]) throw new Error('Pick a language');
  if (!config.SUBJECTS[subject]) throw new Error('Pick a subject');
  const ep = await episodes.build({ language, subject, topic: String(topic || '').slice(0, 300), age: age === '3-5' ? '3-5' : '6-9', note: String(note || '').slice(0, 1000), channel: channel === 'studio' ? 'studio' : 'web' });
  res.json(episodes.publicView(ep));
}));

app.get('/api/episodes', (req, res) => {
  const list = Object.values(store.db.episodes)
    .filter((e) => e.status === 'ready')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40)
    .map((e) => ({ id: e.id, title: e.title, titleEn: e.titleEn, language: e.language, languageName: e.languageName, subject: e.subject, subjectName: e.subjectName, topic: e.topic, channel: e.channel, createdAt: e.createdAt, poster: e.segments.part1 && e.segments.part1.video }));
  res.json(list);
});

app.get('/api/episodes/:id', (req, res) => {
  const ep = store.getEpisode(req.params.id);
  if (!ep) return res.status(404).json({ error: 'Not found' });
  res.json(episodes.publicView(ep));
});

app.get('/api/episodes/:id/events', (req, res) => {
  const ep = store.getEpisode(req.params.id);
  if (!ep) return res.status(404).end();
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (p) => res.write(`data: ${JSON.stringify(p)}\n\n`);
  send({ stage: ep.stage, progress: ep.progress || 0, message: ep.message || 'Starting', status: ep.status });
  const fn = (p) => send(p);
  episodes.bus.on(ep.id, fn);
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => { clearInterval(ping); episodes.bus.off(ep.id, fn); });
});

app.post('/api/episodes/:id/answer', wrap(async (req, res) => {
  const out = episodes.answer(req.params.id, req.body.n, req.body.key, 'web');
  if (!out) throw new Error('Unknown question');
  res.json(out);
}));

// ---- Speech to text (the kid speaks their topic on the web) ----
app.post('/api/stt', upload.single('audio'), wrap(async (req, res) => {
  if (!req.file) throw new Error('No audio received');
  const lang = config.LANGUAGES[req.body.language] ? req.body.language : 'en';
  const wav = req.file.path + '.wav';
  try {
    await run('ffmpeg', ['-y', '-i', req.file.path, '-ac', '1', '-ar', '16000', wav]);
    const text = await speech.stt(wav, lang);
    res.json({ text });
  } finally {
    for (const f of [req.file.path, wav]) fs.promises.unlink(f).catch(() => {});
  }
}));

// ---- Phone calls (Infobip) ----
app.post('/api/call', wrap(async (req, res) => {
  const phone = String(req.body.phone || '').trim();
  if (!/^\+?\d{10,15}$/.test(phone.replace(/[\s-]/g, ''))) throw new Error('Enter a phone number like +2348012345678');
  const c = await callflow.startCall(phone.replace(/[\s-]/g, ''), { language: req.body.language });
  res.json({ ok: true, callId: c.id });
}));

app.post('/api/call/episode', wrap(async (req, res) => {
  const phone = String(req.body.phone || '').replace(/[\s-]/g, '');
  if (!/^\+?\d{10,15}$/.test(phone)) throw new Error('Enter a phone number like +2348012345678');
  const c = await callflow.callWithEpisode(phone, req.body.episodeId);
  res.json({ ok: true, callId: c.id });
}));

app.post('/api/ib/step', async (req, res) => {
  try {
    res.json(await callflow.step(req.body || {}));
  } catch (e) {
    console.error('Call step failed:', e);
    res.json({ audio: '', want: '', step: 'end', done: 'yes', digits: '' });
  }
});

app.post('/api/ib/report', (req, res) => {
  callflow.report(req.body).catch((e) => console.error('Report failed:', e.message));
  res.sendStatus(200);
});

// ---- Dashboard ----
function stats() {
  const ev = store.db.events;
  const requests = ev.filter((e) => e.type === 'request' && e.channel !== 'test');
  const answers = ev.filter((e) => e.type === 'answer');
  const count = (arr, key) => arr.reduce((m, e) => { const k = e[key] || 'unknown'; m[k] = (m[k] || 0) + 1; return m; }, {});
  const gaps = {};
  for (const a of answers) {
    const k = a.skill || 'unknown';
    gaps[k] = gaps[k] || { skill: k, subject: a.subject, attempts: 0, wrong: 0, misconceptions: {} };
    gaps[k].attempts++;
    if (!a.correct) {
      gaps[k].wrong++;
      if (a.misconception) gaps[k].misconceptions[a.misconception] = (gaps[k].misconceptions[a.misconception] || 0) + 1;
    }
  }
  const topics = {};
  for (const e of Object.values(store.db.episodes)) {
    if (e.channel === 'test' || !e.topic) continue;
    const k = e.topic.toLowerCase();
    topics[k] = topics[k] || { topic: e.topic, subject: e.subject, count: 0 };
    topics[k].count++;
  }
  return {
    totals: {
      requests: requests.length,
      answers: answers.length,
      correct: answers.filter((a) => a.correct).length,
      calls: requests.filter((r) => r.channel === 'call').length,
      web: requests.filter((r) => r.channel !== 'call').length,
    },
    byLanguage: count(requests, 'language'),
    bySubject: count(requests, 'subject'),
    byChannel: count(requests, 'channel'),
    topics: Object.values(topics).sort((a, b) => b.count - a.count).slice(0, 8),
    gaps: Object.values(gaps).map((g) => ({ ...g, wrongRate: g.attempts ? g.wrong / g.attempts : 0, topMisconception: Object.entries(g.misconceptions).sort((a, b) => b[1] - a[1])[0] || null })).sort((a, b) => b.wrongRate - a.wrongRate).slice(0, 8),
    recent: ev.filter((e) => e.channel !== 'test').slice(-12).reverse(),
  };
}

app.get('/api/stats', (req, res) => res.json(stats()));
app.get('/api/stats/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(`data: ${JSON.stringify(stats())}\n\n`);
  const off = store.onEvent(() => res.write(`data: ${JSON.stringify(stats())}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => { off(); clearInterval(ping); });
});

app.listen(config.PORT, () => {
  console.log(`Tori is running on http://localhost:${config.PORT}`);
  console.log(`  story (Groq): ${llm.enabled() ? 'on' : 'OFF, using the sample episode'}`);
  console.log(`  voices (Spitch): ${speech.enabled() ? 'on' : 'OFF, videos will be silent'}`);
  console.log(`  calls (Infobip): ${infobip.enabled() ? (config.PUBLIC_URL ? 'on' : 'needs PUBLIC_URL') : 'off'}`);
});
