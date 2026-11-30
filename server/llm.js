// The story writer, running on Groq (OpenAI-compatible API, no SDK needed).
// It writes the episodes: story, dialogue in the child's language, questions woven into the plot,
// and a flat illustrated background for every scene, returned as JSON that matches a schema.
const fs = require('fs');
const path = require('path');
const { GROQ_API_KEY, GROQ_MODEL, LANGUAGES, SUBJECTS, DATA_DIR } = require('./config');

const enabled = () => Boolean(GROQ_API_KEY);

// One chat call that must come back as JSON matching `schema`.
// First try Groq's structured outputs; if the model or request refuses, fall back to plain JSON mode.
async function chatJson({ system, user, schema, name, maxTokens = 16000 }) {
  if (!GROQ_API_KEY) throw new Error('Story writing needs GROQ_API_KEY in .env');
  const base = {
    model: GROQ_MODEL,
    temperature: 0.8,
    max_completion_tokens: maxTokens,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: user },
    ],
  };
  if (/gpt-oss/.test(GROQ_MODEL)) base.reasoning_effort = 'low';
  const attempts = [
    { ...base, response_format: { type: 'json_schema', json_schema: { name, schema, strict: false } } },
    {
      ...base,
      messages: [...base.messages.slice(0, -1), { role: 'user', content: `${user}\n\nReply with ONLY one JSON object that matches this JSON Schema:\n${JSON.stringify(schema)}` }],
      response_format: { type: 'json_object' },
    },
  ];
  let lastErr;
  for (const body of attempts) {
    for (let tries = 0; tries < 2; tries++) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(180000),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 429) { await new Promise((r) => setTimeout(r, 4000)); throw new Error('Groq rate limit, retrying'); }
        if (!res.ok) throw new Error(`Groq ${res.status}: ${(data.error && data.error.message) || 'request failed'}`);
        const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        return JSON.parse(String(text).replace(/^```(?:json)?\s*|\s*```$/g, ''));
      } catch (e) {
        lastErr = e;
        if (/Groq 4(0[01]|04)/.test(e.message) && !/json|schema|response_format/i.test(e.message)) throw e;
      }
    }
  }
  throw lastErr;
}

const LINE = {
  type: 'object',
  properties: {
    speaker: { type: 'string', enum: ['narrator', 'ada', 'tunde', 'mama', 'baba'] },
    mood: { type: 'string', enum: ['happy', 'talking', 'thinking', 'surprised', 'sad'] },
    text: { type: 'string', description: 'What is said, in the episode language. One or two short sentences.' },
    text_en: { type: 'string', description: 'English meaning of text, for teachers and the dashboard.' },
  },
  required: ['speaker', 'mood', 'text', 'text_en'],
};

const EPISODE_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Catchy episode title in the episode language, max 6 words.' },
      title_en: { type: 'string' },
      topic_en: { type: 'string', description: 'The topic in plain English, 2-5 words, e.g. "subtraction with money".' },
      skill_en: { type: 'string', description: 'The exact skill practised, 2-5 words, used to group results on the dashboard.' },
      scenes: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', enum: ['s1', 's2', 's3'] },
            setting_en: { type: 'string' },
            palette: { type: 'string', enum: ['market', 'school', 'home', 'farm', 'night'] },
            background_svg: { type: 'string', description: 'Full <svg> 1280x720 background. Rules in the system prompt.' },
            characters: {
              type: 'array',
              minItems: 1,
              maxItems: 3,
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', enum: ['ada', 'tunde', 'mama', 'baba'] },
                  mood: { type: 'string', enum: ['happy', 'talking', 'thinking', 'surprised', 'sad'] },
                },
                required: ['id', 'mood'],
              },
            },
            lines: { type: 'array', minItems: 2, maxItems: 5, items: LINE },
          },
          required: ['id', 'setting_en', 'palette', 'background_svg', 'characters', 'lines'],
        },
      },
      questions: {
        type: 'array',
        minItems: 2,
        maxItems: 2,
        items: {
          type: 'object',
          properties: {
            after_scene: { type: 'string', enum: ['s2', 's3'] },
            asker: { type: 'string', enum: ['ada', 'tunde', 'mama', 'baba'] },
            prompt: { type: 'string', description: 'The question, spoken to the child by name-free "you", in the episode language. Must end by reading the options with their numbers, e.g. "Press 1 for ..., press 2 for ...".' },
            prompt_en: { type: 'string' },
            short_prompt: { type: 'string', description: 'The question alone, max 12 words, in the episode language, for the screen.' },
            options: {
              type: 'array',
              minItems: 2,
              maxItems: 3,
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string', description: 'Answer option, max 3 words or a number, in the episode language.' },
                  text_en: { type: 'string' },
                  correct: { type: 'boolean' },
                  misconception_en: { type: 'string', description: 'If wrong: the likely misunderstanding behind picking it, in one short English phrase.' },
                },
                required: ['text', 'text_en', 'correct'],
              },
            },
            right_lines: { type: 'array', minItems: 1, maxItems: 2, items: LINE },
            wrong_lines: { type: 'array', minItems: 2, maxItems: 4, items: LINE, description: 'A character kindly re-teaches the idea step by step, then states the right answer.' },
          },
          required: ['after_scene', 'asker', 'prompt', 'prompt_en', 'short_prompt', 'options', 'right_lines', 'wrong_lines'],
        },
      },
      ending: { type: 'array', minItems: 1, maxItems: 2, items: LINE },
    },
    required: ['title', 'title_en', 'topic_en', 'skill_en', 'scenes', 'questions', 'ending'],
};

function systemPrompt() {
  return `You are the head writer and illustrator of Tori, a Nollywood-style learning series for Nigerian children.

THE CAST (always the same; never invent new on-screen characters):
- ada: a clever, brave 9-year-old girl who helps at her mother's provision shop.
- tunde: Ada's best friend, funny and curious, sometimes gets things wrong.
- mama: Ada's mother, warm, firm, runs the shop.
- baba: an old wise neighbour who knows everything about nature and history.
- narrator: the storyteller voice (not on screen).

STORY RULES
- One short episode, 3 scenes, set in everyday Nigerian life (market, school, home, farm, bus park, rainy season, NEPA taking light, etc).
- A real little problem the characters must solve, and the lesson IS the way to solve it. Cliffhanger before each question.
- Two questions: one after scene s2, one after scene s3. Each has 2-3 options and exactly one correct answer.
- When the child is wrong, a character re-teaches kindly in small steps (counting up, sounding out, a picture in words), never shames.
- Spoken lines must be SHORT: 6-18 words each. This is read aloud by a text-to-speech voice and shown as captions.
- Write ALL text fields in the episode language using correct standard orthography (with Yoruba/Igbo tone marks and Hausa hooked letters where normal). Numbers may be digits. Use naira (₦) for money.
- Age-appropriate: for ages 3-5 keep words very simple and maths within 10; for ages 6-9, within the Nigerian primary curriculum.
- If the child's request is unclear, unsafe or off-topic, quietly pick a closely related safe topic in the chosen subject.

BACKGROUND SVG RULES (one per scene)
- A complete <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"> ... </svg>.
- Flat, bold, modern children's-cartoon style: solid fills, rounded shapes, no gradients, no filters, no text, no images, no people or animals with faces (the cast is drawn on top separately).
- Bright palette that fits the place: sunny yellow #FFC93C, coral #FF6B4A, leaf green #1FA463, sky #DCEBFF, navy #1E1B4B, warm sand #E0B47A, plus tints.
- Ground/floor fills the bottom from about y=560; keep 260..1020 x 300..640 fairly open because characters stand there. Put the interesting detail (stalls, buildings, trees, blackboard, sun, clouds, sky) in the top two-thirds and at the sides.
- Include 2-4 objects that matter to the story (e.g. bags of rice with price tags drawn as shapes, a blackboard, a rain cloud, a seed growing).
- Keep each SVG under 5000 characters.`;
}

async function generateEpisode({ language = 'en', subject = 'math', topic = '', age = '6-9', note = '' }) {
  const lang = LANGUAGES[language] || LANGUAGES.en;
  const subj = SUBJECTS[subject] || SUBJECTS.math;
  const ask = [
    `Episode language: ${lang.name} (${lang.code}).`,
    `Subject: ${subj.name}${subject === 'english' ? ' (English language skills: reading, phonics, spelling, vocabulary, grammar; the lesson content is English words even if the story is told in ' + lang.name + ')' : ''}.`,
    `Age group: ${age}.`,
    topic ? `What the child asked to learn (may be in ${lang.name}, may be messy speech-to-text): "${String(topic).slice(0, 300)}"` : 'The child did not name a topic: pick a fun, useful one in this subject.',
    note ? `Teacher's lesson note: "${String(note).slice(0, 800)}"` : '',
    'Write the episode now as one JSON object.',
  ].filter(Boolean).join('\n');

  const ep = await chatJson({ system: systemPrompt(), user: ask, schema: EPISODE_SCHEMA, name: 'episode' });
  validate(ep);
  return ep;
}

function validate(ep) {
  if (!ep || !Array.isArray(ep.scenes) || ep.scenes.length < 3) throw new Error('Episode is missing scenes');
  if (!Array.isArray(ep.questions) || ep.questions.length < 1) throw new Error('Episode is missing questions');
  for (const q of ep.questions) {
    const right = q.options.filter((o) => o.correct).length;
    if (right !== 1) {
      const keep = Math.max(0, q.options.findIndex((x) => x.correct));
      q.options.forEach((o, i) => { o.correct = i === keep; });
    }
  }
}

// Phone menu prompts, translated once per language and cached on disk.
const PROMPTS_FILE = path.join(DATA_DIR, 'prompts.json');
let promptCache = {};
try { promptCache = JSON.parse(fs.readFileSync(PROMPTS_FILE, 'utf8')); } catch {}

async function translatePrompts(lang, english) {
  if (lang === 'en') return english;
  const key = lang + ':' + Object.keys(english).join(',') + ':' + Object.values(english).join('|').length;
  if (promptCache[key]) return promptCache[key];
  if (!enabled()) return english;
  const translated = await chatJson({
    name: 'translations',
    maxTokens: 4000,
    schema: { type: 'object', properties: Object.fromEntries(Object.keys(english).map((k) => [k, { type: 'string' }])), required: Object.keys(english) },
    user: `Translate these short phone-menu prompts for children into natural, simple, warm ${LANGUAGES[lang].name} as spoken in Nigeria, with correct orthography and tone marks. Keep digits as digits and keep {placeholders} unchanged. Reply as JSON with the same keys.\n\n${JSON.stringify(english, null, 2)}`,
  });
  const out = { ...english, ...(translated || {}) };
  promptCache[key] = out;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PROMPTS_FILE, JSON.stringify(promptCache, null, 2));
  return out;
}

module.exports = { enabled, generateEpisode, translatePrompts };
