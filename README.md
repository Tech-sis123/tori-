# Tori

**Kids don't watch Tori. They play inside the lesson.**

A child says what they want to learn, in English, Yorùbá, Igbo or Hausa. Tori writes a short Nollywood-style episode starring Ada, Tunde, Mama and Baba, voices every character in that language and films it into a real MP4. The lesson is the plot: at each cliffhanger the child answers to help Ada. A right answer moves the story on, and a wrong one makes Mama or Baba re-teach the idea.

Kids without a smartphone get the same story over an ordinary phone call. They pick options on the keypad and say their topic out loud.

Every tap and keypress lands on a live dashboard. It shows what kids are asking for, where they get stuck and the most common misunderstanding behind wrong answers.

Built for the 10Alytics Global Data Hackathon 2026 (education, SDG 4).

## What's inside

| Part | What it does | Powered by |
|---|---|---|
| Dashboard `/` | The front door: Tori, the way in for kids and for teachers, and live insights | Server-sent events |
| Kids' app `/kids` | Pick a language and subject, type or **speak** a topic, watch the episode, answer, earn stars | Spitch speech-to-text |
| Episode engine | Story, dialogue, questions, misconceptions and illustrated scene backgrounds | Groq API |
| Voices | Every line voiced per character in the episode language | Spitch text-to-speech |
| Video | Each line is rendered as a frame (background, cast and caption) with a camera push, then joined into MP4 segments with ffmpeg | resvg + ffmpeg |
| Phone calls | Language menu, subject menu, "say what you want to learn", call back with the episode, keypad answers | Infobip IVR + Spitch |
| Tori Studios `/studio` | Teachers turn a lesson note into a video for their pupils (shows in the kids' app as "From your teacher"), read the script, ring a judge's phone | |

The four characters are drawn in code (`server/characters.js`), so they look the same in every episode. The AI writer only chooses who is in a scene, their mood and the background.

## Run it

Needs Node 20+ and ffmpeg.

```bash
npm install
cp .env.example .env        # add your keys
npm start                   # http://localhost:3000
```

With no keys it still runs. It uses `assets/sample-episode.json` and silent audio so you can check the video pipeline (`npm run test:video`).

### Keys

- `GROQ_API_KEY`: from console.groq.com. Groq writes the episodes (default model `openai/gpt-oss-120b`, change with `GROQ_MODEL`).
- `SPITCH_API_KEY`: from spitch.app. Handles all voices and transcription in en/yo/ig/ha.
- `IB_BASE_URL`, `IB_API_KEY`, `IB_FROM`: Infobip voice. The same account as Tapnod works.
- `PUBLIC_URL`: the public https address of this server. Infobip fetches audio and posts call steps here.

## Deploy (needed for phone calls)

Infobip has to reach the server, so localhost won't work for calls.

- **Render / Railway:** deploy this repo with the included `Dockerfile` (it installs ffmpeg) and set the env vars. Use a persistent disk mounted at `/app/data` if you want episodes to survive restarts.
- **Local + tunnel:** `ngrok http 3000`, then put the https URL in `PUBLIC_URL`.

## How the phone call works

```
Call 1 (child asks)                   Call 2 (Tori calls back, ~2 min later)
 language menu  (1 EN 2 YO 3 IG 4 HA)  "Your story is ready"
 subject menu   (1 Maths 2 English 3 Science)   part 1 + question 1  -> press 1/2/3
 "after the beep, say what you want"   right/wrong branch
 "your story is cooking, bye"          part 2 + question 2  -> press 1/2/3
 -> recording -> Spitch STT -> episode -> right/wrong branch, ending, goodbye
```

Ways to start a call:

1. **"Call me"** on the kids' app, or **"Ring a judge's phone"** in Tori Studios. Tori dials out. On an Infobip **trial** account this only rings the number you verified at sign-up.
2. **Inbound:** buy an Infobip voice number, then in Channels and Numbers set the number's action to **Forward to IVR** with the `tori-...` scenario (it's created the first time Tori dials out, or set `IB_SCENARIO_ID`).
3. **Studio "Ring":** plays a ready episode straight to a phone. This is the fastest live demo.

The spoken topic needs IVR call recording on your Infobip account. If no recording comes back, Tori still makes an episode from the subject the child picked.

The whole call is driven by one looping Infobip scenario. Each turn asks `/api/ib/step` what to play next, so the flow lives in `server/callflow.js`.

## Data the dashboard uses

Every request and answer is stored in `data/db.json` as an event: channel, language, subject, skill, the option picked, right or wrong, and the misconception the AI attached to that wrong option. Nothing on the dashboard is pre-filled.

## Project layout

```
server/
  index.js        routes, SSE, dashboard stats
  claude.js       episode writer + phone-prompt translation
  speech.js       Spitch TTS/STT, voice per character per language
  characters.js   the fixed cast, drawn as SVG
  render.js       frames -> PNG -> MP4 shots -> segments, phone audio
  episodes.js     the pipeline and answer logging
  infobip.js      IVR scenario, dial, recordings
  callflow.js     the call, step by step
public/           kids' app, studio, dashboard
assets/           fonts (Andika for captions, made for early readers with full Yorùbá/Igbo/Hausa support), sample episode
```

Fonts: Andika (SIL) and Baloo 2, both under the SIL Open Font License.
