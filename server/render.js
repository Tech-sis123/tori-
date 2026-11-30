// Turns an episode's scenes into real video files.
// Every "shot" is one line of dialogue: background + characters + caption, rendered to a PNG with
// resvg, then ffmpeg gives it a slow camera push and lays that line's voice audio over it.
// Shots are joined into segments (story part 1, question, right branch, wrong branch, ...).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { Resvg } = require('@resvg/resvg-js');
const { FONTS_DIR } = require('./config');
const { drawCharacter, CAST } = require('./characters');

const W = 1280;
const H = 720;
const FPS = 25;
const FONT_FILES = fs.readdirSync(FONTS_DIR).filter((f) => /\.(ttf|otf)$/i.test(f)).map((f) => path.join(FONTS_DIR, f));

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 1 << 26 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${cmd} failed: ${String(stderr).slice(-800)}`));
      resolve(stdout);
    });
  });
}

async function durationOf(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nk=1:nw=1', file]);
  return parseFloat(out) || 0;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Keep only drawing elements from the AI's background SVG. No scripts, links, external images.
function cleanBackground(svg) {
  if (typeof svg !== 'string' || !/<svg[\s>]/i.test(svg)) return null;
  let s = svg
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<image[\s\S]*?(\/>|<\/image>)/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '') // words in backgrounds render badly; captions carry the words
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/(xlink:)?href="(?!#)[^"]*"/gi, '');
  const vb = (s.match(/viewBox="([^"]+)"/i) || [])[1] || `0 0 ${W} ${H}`;
  const inner = s.replace(/^[\s\S]*?<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  return `<svg x="0" y="0" width="${W}" height="${H}" viewBox="${esc(vb)}" preserveAspectRatio="xMidYMid slice">${inner}</svg>`;
}

function fallbackBackground(palette = 'market') {
  const sky = { market: '#FFE9B8', school: '#DCEBFF', home: '#FFE3DB', farm: '#DDF3E6', night: '#2B2766' }[palette] || '#FFE9B8';
  return `<rect width="${W}" height="${H}" fill="${sky}"/><circle cx="1080" cy="130" r="70" fill="#FFC93C"/><rect y="560" width="${W}" height="160" fill="#E0B47A"/><rect y="560" width="${W}" height="14" fill="#C99A5E"/>`;
}

function wrap(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) { lines.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

// A caption bar at the bottom: speaker name tag + the line.
function caption(speaker, text) {
  let size = 34;
  let lines = wrap(text, 58);
  if (lines.length > 3) { size = 28; lines = wrap(text, 72); }
  if (lines.length > 4) lines = lines.slice(0, 4);
  const lh = size * 1.3;
  const boxH = 40 + lines.length * lh;
  const y0 = H - boxH - 24;
  const who = CAST[speaker] ? CAST[speaker].name : (speaker === 'narrator' ? '' : String(speaker || ''));
  const tagColor = { ada: '#FF6B4A', tunde: '#4C8DF6', mama: '#1FA463', baba: '#1E1B4B' }[speaker] || '#5B5785';
  let out = `<rect x="40" y="${y0}" width="${W - 80}" height="${boxH}" rx="26" fill="#FFFFFF" opacity="0.96"/>`;
  if (who) {
    const tw = who.length * 17 + 36;
    out += `<rect x="70" y="${y0 - 22}" width="${tw}" height="44" rx="22" fill="${tagColor}"/><text x="${70 + tw / 2}" y="${y0 + 8}" text-anchor="middle" font-family="Andika" font-weight="700" font-size="26" fill="#fff">${esc(who)}</text>`;
  }
  lines.forEach((l, i) => {
    out += `<text x="80" y="${y0 + 28 + size + i * lh - size * 0.25}" font-family="Andika" font-size="${size}" fill="#1E1B4B" font-style="${who ? 'normal' : 'italic'}">${esc(l)}</text>`;
  });
  return out;
}

function frameSvg(scene, line, extra = '') {
  const bg = cleanBackground(scene.background_svg) || fallbackBackground(scene.palette);
  const people = (scene.characters || []).slice(0, 3);
  const slots = people.length === 1 ? [520] : people.length === 2 ? [380, 900] : [280, 640, 1000];
  let chars = '';
  people.forEach((p, i) => {
    const speaking = p.id === line.speaker;
    const mood = speaking && line.mood ? line.mood : p.mood || 'happy';
    const x = typeof p.x === 'number' ? Math.max(160, Math.min(1120, p.x)) : slots[i];
    chars += drawCharacter(p.id, { x, mood, speaking, scale: speaking ? 1.04 : 1 });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${bg}${chars}${caption(line.speaker, line.text)}${extra}</svg>`;
}

// A big question card: the question and numbered options (matches the phone keypad numbers).
function questionSvg(scene, q) {
  const bg = cleanBackground(scene.background_svg) || fallbackBackground(scene.palette);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${bg}<rect width="${W}" height="${H}" fill="#1E1B4B" opacity="0.72"/>`;
  out += `<text x="${W / 2}" y="120" text-anchor="middle" font-family="Andika" font-weight="700" font-size="40" fill="#FFC93C">${esc(q.label || 'Your turn!')}</text>`;
  wrap(q.prompt, 44).slice(0, 3).forEach((l, i) => {
    out += `<text x="${W / 2}" y="${190 + i * 56}" text-anchor="middle" font-family="Andika" font-weight="700" font-size="44" fill="#fff">${esc(l)}</text>`;
  });
  const n = q.options.length;
  const bw = Math.min(340, (W - 160 - (n - 1) * 30) / n);
  const startX = (W - (n * bw + (n - 1) * 30)) / 2;
  q.options.forEach((o, i) => {
    const x = startX + i * (bw + 30);
    out += `<rect x="${x}" y="400" width="${bw}" height="190" rx="32" fill="#fff"/>`;
    out += `<circle cx="${x + bw / 2}" cy="400" r="34" fill="#FF6B4A"/><text x="${x + bw / 2}" y="414" text-anchor="middle" font-family="Andika" font-weight="700" font-size="38" fill="#fff">${i + 1}</text>`;
    wrap(o.text, 14).slice(0, 2).forEach((l, j, arr) => {
      out += `<text x="${x + bw / 2}" y="${505 + (j - (arr.length - 1) / 2) * 50}" text-anchor="middle" font-family="Andika" font-weight="700" font-size="${o.text.length > 14 ? 36 : 46}" fill="#1E1B4B">${esc(l)}</text>`;
    });
  });
  return out + '</svg>';
}

function titleSvg(ep) {
  const bg = cleanBackground(ep.scenes[0] && ep.scenes[0].background_svg) || fallbackBackground();
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${bg}<rect width="${W}" height="${H}" fill="#1E1B4B" opacity="0.55"/>`;
  out += drawCharacter('ada', { x: 1010, mood: 'happy', speaking: true, scale: 1.15 });
  out += `<text x="90" y="200" font-family="Andika" font-weight="700" font-size="64" fill="#fff">tori<tspan fill="#FF6B4A">.</tspan></text>`;
  wrap(ep.title, 22).slice(0, 3).forEach((l, i) => {
    out += `<text x="90" y="${320 + i * 84}" font-family="Andika" font-weight="700" font-size="76" fill="#FFC93C">${esc(l)}</text>`;
  });
  out += `<text x="90" y="600" font-family="Andika" font-weight="700" font-size="32" fill="#fff">${esc(ep.subjectName + ' · ' + ep.languageName)}</text>`;
  return out + '</svg>';
}

function toPng(svg, file) {
  const r = new Resvg(svg, {
    fitTo: { mode: 'width', value: W },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Andika' },
  });
  fs.writeFileSync(file, r.render().asPng());
}

// One shot: still image + audio (or silence) -> short mp4 with a gentle camera push.
async function shot(png, audio, out, minSeconds = 2.5) {
  let dur = minSeconds;
  if (audio && fs.existsSync(audio)) dur = Math.max(minSeconds, (await durationOf(audio)) + 0.45);
  const frames = Math.ceil(dur * FPS);
  const inputs = ['-y', '-loop', '1', '-framerate', String(FPS), '-i', png];
  if (audio && fs.existsSync(audio)) inputs.push('-i', audio);
  else inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono');
  const zoom = `scale=${Math.round(W * 1.25)}:-2,zoompan=z='min(1+0.0009*on,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS}`;
  await run('ffmpeg', [
    ...inputs,
    '-filter_complex', `[0:v]${zoom},format=yuv420p[v];[1:a]aresample=44100,apad[a]`,
    '-map', '[v]', '-map', '[a]',
    '-t', dur.toFixed(2),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', String(FPS),
    '-threads', String(process.env.FFMPEG_THREADS || 2),
    '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-ar', '44100',
    out,
  ]);
  return dur;
}

async function concatVideos(parts, out) {
  const list = out + '.txt';
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]);
  fs.unlinkSync(list);
}

// Joins line audio clips into one file for the phone (with a short gap between lines).
async function concatAudio(parts, out) {
  const real = parts.filter((p) => p && fs.existsSync(p));
  if (!real.length) return null;
  const args = ['-y'];
  real.forEach((p) => args.push('-i', p));
  const filter = real.map((_, i) => `[${i}:a]aresample=16000,apad=pad_dur=0.35[a${i}]`).join(';') + ';' + real.map((_, i) => `[a${i}]`).join('') + `concat=n=${real.length}:v=0:a=1[o]`;
  await run('ffmpeg', [...args, '-filter_complex', filter, '-map', '[o]', '-ac', '1', '-ar', '16000', '-b:a', '48k', out]);
  return out;
}

module.exports = { frameSvg, questionSvg, titleSvg, toPng, shot, concatVideos, concatAudio, durationOf, run };
