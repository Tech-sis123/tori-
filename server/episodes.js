// The episode pipeline: Groq writes it -> Spitch voices every line -> each line becomes a shot ->
// shots are joined into video segments (and matching audio for the phone).
//
// Segments and the order the player (web) and the call (phone) go through them:
//   part1  (title + scenes 1-2 + question 1)  ->  q1-right | q1-wrong
//   part2  (scene 3 + question 2)             ->  q2-right | q2-wrong
//   ending
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { MEDIA_DIR, LANGUAGES, SUBJECTS, ROOT } = require('./config');
const llm = require('./llm');
const speech = require('./speech');
const render = require('./render');
const store = require('./store');

const bus = new EventEmitter();
bus.setMaxListeners(200);

const newId = () => 'ep_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  });
  await Promise.all(workers);
  return out;
}

function progress(ep, stage, pct, message) {
  ep.stage = stage;
  ep.progress = Math.round(pct);
  ep.message = message;
  store.putEpisode(ep);
  bus.emit(ep.id, { stage, progress: ep.progress, message, status: ep.status });
}

// Builds the list of shots for every segment. A shot = { scene, line } or a special card.
function plan(story, ep) {
  const scene = (id) => story.scenes.find((s) => s.id === id) || story.scenes[0];
  const q1 = story.questions.find((q) => q.after_scene === 's2') || story.questions[0];
  const q2 = story.questions.find((q) => q !== q1) || null;
  const lines = (sc) => sc.lines.map((line) => ({ kind: 'line', scene: sc, line }));
  const ask = (q) => ({
    kind: 'question',
    scene: scene(q.after_scene),
    q,
    line: { speaker: q.asker, mood: 'thinking', text: q.prompt, text_en: q.prompt_en },
  });
  const reaction = (q, which) => {
    const sc = scene(q.after_scene);
    const ls = which === 'right' ? q.right_lines : q.wrong_lines;
    return ls.map((line) => ({ kind: 'line', scene: sc, line }));
  };
  const seg = {
    part1: [{ kind: 'title', line: { speaker: 'narrator', text: story.title } }, ...lines(scene('s1')), ...lines(scene('s2')), ask(q1)],
    'q1-right': reaction(q1, 'right'),
    'q1-wrong': reaction(q1, 'wrong'),
  };
  if (q2) {
    seg.part2 = [...lines(scene('s3')), ask(q2)];
    seg['q2-right'] = reaction(q2, 'right');
    seg['q2-wrong'] = reaction(q2, 'wrong');
  } else {
    seg.part2 = lines(scene('s3'));
  }
  seg.ending = story.ending.map((line) => ({ kind: 'line', scene: scene('s3'), line }));
  return { seg, q1, q2 };
}

async function build({ language = 'en', subject = 'math', topic = '', age = '6-9', note = '', channel = 'web', phone = null, callId = null }) {
  const ep = {
    id: newId(),
    createdAt: new Date().toISOString(),
    status: 'working',
    language,
    languageName: (LANGUAGES[language] || LANGUAGES.en).name,
    subject,
    subjectName: (SUBJECTS[subject] || SUBJECTS.math).name,
    topicAsked: topic,
    age,
    channel,
    phone,
    callId,
    segments: {},
  };
  store.putEpisode(ep);
  store.logEvent({ type: 'request', channel, language, subject, topicAsked: topic, episodeId: ep.id });
  run(ep, { note }).catch((e) => {
    console.error('Episode failed:', e);
    ep.status = 'failed';
    ep.error = e.message;
    progress(ep, 'failed', 100, e.message);
  });
  return ep;
}

async function run(ep, { note }) {
  const dir = path.join(MEDIA_DIR, 'episodes', ep.id);
  fs.mkdirSync(dir, { recursive: true });

  // 1. Write
  progress(ep, 'writing', 5, 'Writing the story');
  let story;
  if (llm.enabled()) {
    story = await llm.generateEpisode({ language: ep.language, subject: ep.subject, topic: ep.topicAsked, age: ep.age, note });
  } else {
    story = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'sample-episode.json'), 'utf8'));
    ep.sample = true;
  }
  ep.title = story.title;
  ep.titleEn = story.title_en;
  ep.topic = story.topic_en;
  ep.skill = story.skill_en;
  ep.story = story;
  progress(ep, 'voicing', 22, 'Recording the voices');

  const { seg, q1, q2 } = plan(story, ep);
  ep.questions = [q1, q2].filter(Boolean).map((q, i) => ({
    n: i + 1,
    prompt: q.short_prompt || q.prompt,
    promptEn: q.prompt_en,
    options: q.options.map((o, k) => ({ key: String(k + 1), text: o.text, textEn: o.text_en, correct: !!o.correct, misconception: o.misconception_en || '' })),
  }));

  // 2. Voice every line (cached, 4 at a time)
  const allShots = Object.values(seg).flat();
  let done = 0;
  await pool(allShots, 4, async (s) => {
    s.audio = await speech.tts(s.line.text, { lang: ep.language, speaker: s.line.speaker });
    done++;
    progress(ep, 'voicing', 22 + (done / allShots.length) * 28, `Recording the voices (${done}/${allShots.length})`);
  });

  // 3. Draw + film every shot. One ffmpeg job at a time by default so small servers (Render free,
  //    512 MB) don't run out of memory. Set FILM_JOBS=3 on a bigger machine for faster videos.
  const meta = { ...story, subjectName: ep.subjectName, languageName: ep.languageName };
  let filmed = 0;
  await pool(allShots, Math.max(1, Number(process.env.FILM_JOBS || 1)), async (s, i) => {
    const png = path.join(dir, `shot${i}.png`);
    const mp4 = path.join(dir, `shot${i}.mp4`);
    let svg;
    if (s.kind === 'title') svg = render.titleSvg(meta);
    else if (s.kind === 'question') svg = render.questionSvg(s.scene, { label: '', prompt: s.q.short_prompt || s.q.prompt, options: s.q.options });
    else svg = render.frameSvg(s.scene, s.line);
    render.toPng(svg, png);
    s.video = mp4;
    await render.shot(png, s.audio, mp4, s.kind === 'question' ? 4 : 2.5);
    fs.unlinkSync(png);
    filmed++;
    progress(ep, 'filming', 50 + (filmed / allShots.length) * 45, `Filming (${filmed}/${allShots.length} shots)`);
  });

  // 4. Join into segments: one mp4 for the web, one mp3 for the phone
  for (const [name, shots] of Object.entries(seg)) {
    const video = path.join(dir, `${name}.mp4`);
    await render.concatVideos(shots.map((s) => s.video), video);
    const audio = await render.concatAudio(shots.map((s) => s.audio), path.join(dir, `${name}.mp3`));
    ep.segments[name] = {
      video: `/media/episodes/${ep.id}/${name}.mp4`,
      audio: audio ? `/media/episodes/${ep.id}/${name}.mp3` : null,
      captions: shots.filter((s) => s.kind !== 'title').map((s) => ({ speaker: s.line.speaker, text: s.line.text, en: s.line.text_en })),
    };
  }
  for (const s of allShots) { try { fs.unlinkSync(s.video); } catch {} }

  ep.status = 'ready';
  ep.readyAt = new Date().toISOString();
  progress(ep, 'ready', 100, 'Ready to play');
  bus.emit('ready', ep);
}

// A child answered a question (web tap or phone keypress).
function answer(epId, n, key, channel = 'web') {
  const ep = store.getEpisode(epId);
  if (!ep || !ep.questions) return null;
  const q = ep.questions.find((x) => x.n === Number(n));
  if (!q) return null;
  const opt = q.options.find((o) => o.key === String(key));
  const correct = Boolean(opt && opt.correct);
  store.logEvent({
    type: 'answer', channel, language: ep.language, subject: ep.subject, skill: ep.skill || ep.topic,
    episodeId: ep.id, question: q.n, key: String(key), picked: opt ? opt.textEn : null, correct,
    misconception: !correct && opt ? opt.misconception : '',
  });
  return { correct, next: correct ? `q${q.n}-right` : `q${q.n}-wrong` };
}

function publicView(ep) {
  if (!ep) return null;
  const { story, phone, ...rest } = ep;
  return rest;
}

module.exports = { build, answer, bus, publicView };
