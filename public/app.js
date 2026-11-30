// Tori kid app. Three screens: home (ask), cooking (progress), player (watch + answer), reward.
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const api = async (url, opts = {}) => {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && typeof opts.body !== 'string' && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
};

const LANGS = [
  { code: 'en', label: 'English', hello: 'Hello, superstar!' },
  { code: 'yo', label: 'Yorùbá', hello: 'Ẹ n lẹ́, ìràwọ̀!' },
  { code: 'ig', label: 'Igbo', hello: 'Ndewo, kpakpando!' },
  { code: 'ha', label: 'Hausa', hello: 'Sannu, tauraro!' },
];
const state = { language: localStorage.getItem('tori.lang') || 'en', subject: 'math', age: '6-9', stars: Number(localStorage.getItem('tori.stars') || 0) };

function show(id) {
  ['home', 'cooking', 'player', 'reward'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== id));
  window.scrollTo(0, 0);
}

// ---------- HOME ----------
function renderLangs() {
  $('#langs').innerHTML = '';
  for (const l of LANGS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = l.label;
    b.setAttribute('aria-pressed', String(l.code === state.language));
    b.onclick = () => { state.language = l.code; localStorage.setItem('tori.lang', l.code); renderLangs(); };
    $('#langs').appendChild(b);
  }
  $('#hello').textContent = LANGS.find((l) => l.code === state.language).hello;
}
$$('.world').forEach((b) => (b.onclick = () => { state.subject = b.dataset.subject; $$('.world').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
$$('[data-age]').forEach((b) => (b.onclick = () => { state.age = b.dataset.age; $$('[data-age]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
$('#starCount').textContent = state.stars;

async function loadLibrary() {
  try {
    const list = await api('/api/episodes');
    const teacher = list.filter((e) => e.channel === 'studio');
    const kids = list.filter((e) => e.channel !== 'studio');
    $('#fromTeacher').classList.toggle('hidden', !teacher.length);
    fill($('#libT'), teacher.slice(0, 6));
    fill($('#lib'), kids.slice(0, 6));
  } catch {}
}
function fill(lib, list) {
  {
    lib.innerHTML = '';
    if (!list.length) { lib.innerHTML = '<p class="sub" style="grid-column:1/-1;font-size:15px">Be the first! Make a story and it shows up here.</p>'; return; }
    for (const e of list) {
      const a = document.createElement('a');
      a.href = '#' + e.id;
      a.innerHTML = `<video src="${e.poster}#t=1" muted preload="metadata"></video><div><b></b><small></small></div>`;
      a.querySelector('b').textContent = e.title;
      a.querySelector('small').textContent = `${e.subjectName} · ${e.languageName}`;
      lib.appendChild(a);
    }
  }
}

// Voice input: record, send to Spitch speech-to-text in the chosen language.
let rec = null;
$('#mic').onclick = async () => {
  const hint = $('#micHint');
  if (rec && rec.state === 'recording') { rec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      $('#mic').classList.remove('rec');
      hint.textContent = 'Listening to you...';
      const fd = new FormData();
      fd.append('audio', new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), 'ask.webm');
      fd.append('language', state.language);
      try {
        const { text } = await api('/api/stt', { method: 'POST', body: fd, headers: {} });
        $('#topic').value = text;
        hint.textContent = text ? 'Got it! Tap "Make my story".' : 'I did not catch that. Try again?';
      } catch (e) { hint.textContent = e.message; }
    };
    rec.start();
    $('#mic').classList.add('rec');
    hint.textContent = 'I am listening... tap again when you finish.';
    setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 8000);
  } catch { hint.textContent = 'Allow the microphone, or type your topic.'; }
};

$('#make').onclick = async () => {
  $('#homeErr').textContent = '';
  $('#make').disabled = true;
  try {
    const ep = await api('/api/episodes', { method: 'POST', body: { language: state.language, subject: state.subject, topic: $('#topic').value, age: state.age } });
    location.hash = ep.id;
  } catch (e) { $('#homeErr').textContent = e.message; }
  $('#make').disabled = false;
};

$('#callMe').onclick = async () => {
  $('#callErr').textContent = '';
  try {
    await api('/api/call', { method: 'POST', body: { phone: $('#phone').value, language: state.language } });
    $('#callErr').style.color = 'var(--leaf-ink)';
    $('#callErr').textContent = 'Ringing your phone now. Pick up!';
  } catch (e) { $('#callErr').style.color = ''; $('#callErr').textContent = e.message; }
};

// ---------- COOKING ----------
const TIPS = [
  'Ada is practising her lines...',
  'Tunde wants to be in this one too.',
  'Mama is setting up the shop.',
  'Baba is looking for his cap.',
  'Drawing the market, one stall at a time...',
  'Every story is made just for you.',
];
let tipTimer;
function cook(id) {
  show('cooking');
  let i = 0;
  $('#tip').textContent = TIPS[0];
  clearInterval(tipTimer);
  tipTimer = setInterval(() => { $('#tip').textContent = TIPS[++i % TIPS.length]; }, 3500);
  const order = ['writing', 'voicing', 'filming'];
  const es = new EventSource(`/api/episodes/${id}/events`);
  es.onmessage = (m) => {
    const p = JSON.parse(m.data);
    $('#cookBar').style.width = (p.progress || 2) + '%';
    $('#cookMsg').textContent = p.message || '';
    const at = order.indexOf(p.stage);
    order.forEach((s, k) => {
      const li = $('#st-' + s);
      li.classList.toggle('on', k === at);
      li.classList.toggle('done', k < at || p.stage === 'ready');
    });
    if (p.stage === 'ready') { es.close(); clearInterval(tipTimer); play(id); }
    if (p.stage === 'failed') { es.close(); clearInterval(tipTimer); $('#cookErr').textContent = 'The pot burnt: ' + p.message; }
  };
}

// ---------- PLAYER ----------
let ep = null;
let queue = [];
let pos = 0;
let showEn = false;
const video = $('#video');

function buildQueue() {
  const q = [{ seg: 'part1', after: 1 }];
  q.push({ seg: 'part2', after: ep.questions.length > 1 ? 2 : null });
  q.push({ seg: 'ending', after: null, last: true });
  return q;
}

async function play(id) {
  ep = await api('/api/episodes/' + id);
  if (ep.status !== 'ready') return cook(id);
  show('player');
  $('#pTitle').textContent = ep.title;
  $('#pMeta').textContent = `${ep.subjectName} · ${ep.languageName}${ep.titleEn && ep.titleEn !== ep.title ? ' · ' + ep.titleEn : ''}`;
  queue = buildQueue();
  pos = 0;
  $('#dots').innerHTML = queue.map(() => '<i></i>').join('');
  $('#tapPlay').classList.remove('hidden');
  $('#quiz').classList.add('hidden');
  loadSeg(queue[0].seg, false);
}

let caps = [];
function loadSeg(name, autoplay = true) {
  const seg = ep.segments[name];
  video.src = seg.video;
  caps = seg.captions || [];
  $('#capt').textContent = '';
  if (autoplay) video.play().catch(() => $('#tapPlay').classList.remove('hidden'));
}
$('#tapPlay').onclick = () => { $('#tapPlay').classList.add('hidden'); video.play(); };

// Caption under the video follows roughly where we are in the segment.
video.ontimeupdate = () => {
  if (!caps.length || !video.duration) return;
  const k = Math.min(caps.length - 1, Math.floor((video.currentTime / video.duration) * caps.length));
  const c = caps[k];
  const who = { ada: 'Ada', tunde: 'Tunde', mama: 'Mama', baba: 'Baba' }[c.speaker];
  $('#capt').innerHTML = '';
  const p = document.createElement('div');
  p.innerHTML = who ? `<b></b> ` : '';
  if (who) p.querySelector('b').textContent = who + ':';
  p.append(c.text);
  $('#capt').appendChild(p);
  if (showEn && c.en && c.en !== c.text) { const s = document.createElement('small'); s.textContent = c.en; $('#capt').appendChild(s); }
};
$('#showEn').onclick = () => { showEn = !showEn; $('#showEn').setAttribute('aria-pressed', String(showEn)); };

video.onended = () => {
  const item = queue[pos];
  if (item.branch) return next();
  if (item.after) return ask(item.after);
  if (item.last) return finish();
  next();
};

function next() {
  pos++;
  [...$('#dots').children].forEach((d, i) => d.classList.toggle('on', i < Math.ceil(pos / 1)));
  if (pos >= queue.length) return finish();
  loadSeg(queue[pos].seg);
}

function ask(n) {
  const q = ep.questions.find((x) => x.n === n);
  $('#qText').textContent = q.prompt;
  const box = $('#qOpts');
  box.innerHTML = '';
  for (const o of q.options) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.innerHTML = `<em>${o.key}</em>`;
    b.append(o.text);
    b.onclick = async () => {
      $$('.opt').forEach((x) => (x.disabled = true));
      let res;
      try { res = await api(`/api/episodes/${ep.id}/answer`, { method: 'POST', body: { n, key: o.key } }); } catch { res = { correct: o.correct, next: o.correct ? `q${n}-right` : `q${n}-wrong` }; }
      b.classList.add(res.correct ? 'right' : 'wrong');
      if (res.correct) { confetti(); addStars(1); }
      setTimeout(() => {
        $('#quiz').classList.add('hidden');
        queue.splice(pos + 1, 0, { seg: res.next, branch: true });
        $('#dots').innerHTML = queue.map(() => '<i></i>').join('');
        next();
      }, 900);
    };
    box.appendChild(b);
  }
  $('#quiz').classList.remove('hidden');
}

// ---------- REWARD ----------
const PRIZES = [
  ['A money box', '<svg width="52" height="52" viewBox="0 0 56 56"><rect x="8" y="16" width="40" height="30" rx="6" fill="#FF6B4A"/><rect x="14" y="22" width="28" height="8" rx="3" fill="#fff"/><rect x="20" y="8" width="16" height="10" rx="3" fill="#B23A1E"/></svg>'],
  ['A shop lamp', '<svg width="52" height="52" viewBox="0 0 56 56"><circle cx="28" cy="24" r="14" fill="#FFC93C"/><rect x="22" y="36" width="12" height="12" rx="3" fill="#1E1B4B"/></svg>'],
  ['A weighing scale', '<svg width="52" height="52" viewBox="0 0 56 56"><rect x="10" y="38" width="36" height="10" rx="4" fill="#1E1B4B"/><rect x="26" y="14" width="4" height="26" fill="#1E1B4B"/><rect x="8" y="12" width="40" height="6" rx="3" fill="#4C8DF6"/></svg>'],
  ['A new radio', '<svg width="52" height="52" viewBox="0 0 56 56"><rect x="8" y="18" width="40" height="28" rx="6" fill="#1FA463"/><circle cx="20" cy="32" r="7" fill="#fff"/><rect x="32" y="26" width="10" height="4" rx="2" fill="#fff"/><path d="M14 18L36 8" stroke="#1E1B4B" stroke-width="3"/></svg>'],
];
function addStars(n) { state.stars += n; localStorage.setItem('tori.stars', state.stars); $('#starCount').textContent = state.stars; }
function finish() {
  show('reward');
  addStars(1);
  const star = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="#FFC93C" aria-hidden="true"><path d="M12 2l3 6.5 7 .9-5.1 4.8 1.3 7-6.2-3.5-6.2 3.5 1.3-7L2 9.4l7-.9z"/></svg>`;
  $('#bigStars').innerHTML = star(56) + star(84) + star(56);
  $('#rTitle').textContent = ep.title;
  $('#rText').textContent = `You finished a ${ep.subjectName.toLowerCase()} story in ${ep.languageName}. You now have ${state.stars} stars!`;
  const p = PRIZES[state.stars % PRIZES.length];
  $('#prizeName').textContent = p[0];
  $('#prizeIco').innerHTML = p[1];
  confetti();
}
$('#again').onclick = () => { location.hash = ''; };
$('#replay').onclick = () => play(ep.id);

// ---------- confetti ----------
function confetti() {
  const c = $('#confetti');
  const x = c.getContext('2d');
  c.width = innerWidth; c.height = innerHeight;
  const colors = ['#FFC93C', '#FF6B4A', '#1FA463', '#4C8DF6', '#1E1B4B'];
  const bits = Array.from({ length: 140 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, r: 4 + Math.random() * 6, vy: 3 + Math.random() * 4, vx: -2 + Math.random() * 4, a: Math.random() * 6, col: colors[(Math.random() * colors.length) | 0] }));
  let t = 0;
  (function frame() {
    x.clearRect(0, 0, c.width, c.height);
    for (const b of bits) { b.y += b.vy; b.x += b.vx; b.a += 0.1; x.fillStyle = b.col; x.save(); x.translate(b.x, b.y); x.rotate(b.a); x.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); x.restore(); }
    if (t++ < 160) requestAnimationFrame(frame); else x.clearRect(0, 0, c.width, c.height);
  })();
}

// ---------- routing ----------
async function route() {
  const id = location.hash.slice(1);
  if (!id) { show('home'); renderLangs(); loadLibrary(); return; }
  try {
    const e = await api('/api/episodes/' + id);
    if (e.status === 'ready') play(id); else if (e.status === 'failed') { show('home'); $('#homeErr').textContent = e.error; } else cook(id);
  } catch { location.hash = ''; }
}
window.onhashchange = route;
route();
