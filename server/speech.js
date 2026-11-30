// Voices and ears for Tori, through Spitch (Nigerian speech AI: English, Yoruba, Igbo, Hausa).
// tts(): text -> mp3 file. stt(): audio file -> text.
// Every TTS result is cached on disk by (voice + text), so menu prompts and repeated lines are free.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Spitch, toFile } = require('spitch');
const { SPITCH_API_KEY, MEDIA_DIR } = require('./config');

const client = SPITCH_API_KEY ? new Spitch({ apiKey: SPITCH_API_KEY }) : null;
const enabled = () => Boolean(client);

// Spitch voices by language. First female voice = Ada, second = Mama and the narrator,
// first male voice = Tunde, second = Baba. Override with SPITCH_VOICES='{"yo":{"ada":"sade",...}}'.
const VOICES = {
  en: { female: ['lucy', 'lina'], male: ['jude', 'john'] },
  yo: { female: ['sade', 'funmi'], male: ['femi', 'segun'] },
  ig: { female: ['ngozi', 'amara'], male: ['obinna', 'ebuka'] },
  ha: { female: ['amina', 'zainab'], male: ['aliyu', 'hasan'] },
};
let overrides = {};
try { overrides = JSON.parse(process.env.SPITCH_VOICES || '{}'); } catch {}

function voiceFor(lang, speaker) {
  if (overrides[lang] && overrides[lang][speaker]) return overrides[lang][speaker];
  const v = VOICES[lang] || VOICES.en;
  return { ada: v.female[0], mama: v.female[1], narrator: v.female[1], tunde: v.male[0], baba: v.male[1] }[speaker] || v.female[1];
}

const TTS_DIR = path.join(MEDIA_DIR, 'tts');
fs.mkdirSync(TTS_DIR, { recursive: true });

async function tts(text, { lang = 'en', speaker = 'narrator', speed } = {}) {
  if (!client || !text || !String(text).trim()) return null;
  const voice = voiceFor(lang, speaker);
  const sp = speed || (speaker === 'narrator' ? 0.95 : 1.0);
  const key = crypto.createHash('sha1').update(`${lang}|${voice}|${sp}|${text}`).digest('hex').slice(0, 20);
  const file = path.join(TTS_DIR, key + '.mp3');
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await client.speech.generate({ text: String(text).slice(0, 1500), voice, language: lang, format: 'mp3', speed: sp });
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(file, buf);
      return file;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  console.warn(`TTS failed (${lang}/${voice}):`, lastErr && lastErr.message);
  return null;
}

// Speech to text. `file` is a path; `lang` is en/yo/ig/ha.
async function stt(file, lang = 'en') {
  if (!client) throw new Error('Speech-to-text needs SPITCH_API_KEY in .env');
  const upload = await toFile(fs.createReadStream(file), path.basename(file));
  const out = await client.speech.transcribe({ content: upload, language: lang });
  return (out && out.text ? out.text : '').trim();
}

module.exports = { enabled, tts, stt, voiceFor };
