// All settings live in .env (see .env.example). Nothing secret is hard-coded.
require('dotenv').config();
const path = require('path');

const ROOT = path.join(__dirname, '..');

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT || 3000),
  // The address the outside world (Infobip) uses to reach this server, e.g. https://tori.onrender.com
  PUBLIC_URL: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, ''),

  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
  CLAUDE_MODEL: process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',

  SPITCH_API_KEY: process.env.SPITCH_API_KEY || '',

  IB_BASE_URL: process.env.IB_BASE_URL || '',
  IB_API_KEY: process.env.IB_API_KEY || '',
  IB_FROM: process.env.IB_FROM || '',

  DATA_DIR: path.join(ROOT, 'data'),
  MEDIA_DIR: path.join(ROOT, 'data', 'media'),
  FONTS_DIR: path.join(ROOT, 'assets', 'fonts'),
};

// The four demo languages. `code` is what Spitch and Claude get.
module.exports.LANGUAGES = {
  en: { code: 'en', name: 'English', native: 'English' },
  yo: { code: 'yo', name: 'Yoruba', native: 'Yorùbá' },
  ig: { code: 'ig', name: 'Igbo', native: 'Igbo' },
  ha: { code: 'ha', name: 'Hausa', native: 'Hausa' },
};

// The three demo subjects. "English" means English language lessons (reading, words, grammar).
module.exports.SUBJECTS = {
  math: { id: 'math', name: 'Maths' },
  english: { id: 'english', name: 'English' },
  science: { id: 'science', name: 'Science' },
};
