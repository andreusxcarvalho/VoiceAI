# Sidekick

Sidekick sees what you see. It's a hands-free personal assistant that's always by your side. Point a phone or a clip-on XIAO ESP32-S3 camera at something and ask about it out loud. It reads signs and menus aloud for low-vision and elderly users, checks the live Singapore weather, and saves moments to a scrapbook.

Built for the AI Voice Hackathon, Singapore, 28 Nov 2026 (OpenAI track and Best Real World Impact).

- Live Site: https://sidekick.garfield007.chatgpt.site
- Voice: OpenAI Realtime (`gpt-realtime-2.1-mini` by default, set with `OPENAI_REALTIME_MODEL`) over WebRTC
- Vision: camera stills sent as `input_image` in the same voice session
- Tools: `get_weather` (NEA two-hour forecast, data.gov.sg) and `save_memory` (scrapbook)

## What it does today

**Talk and look**
- Live voice conversation with OpenAI Realtime over WebRTC. It's hands-free: the server detects when you start and stop talking, and you can interrupt Sidekick mid-answer.
- The voice is `marin`. Speech is transcribed with `gpt-4o-mini-transcribe` so both sides show in the chat.
- Every time you start speaking, the app grabs a 640px JPEG from the active camera and sends it as an image, at most one frame every 1.5 seconds.
- Tap the mic with nothing else and Sidekick greets you: "What would you like to show me?"
- Replies follow your language (English, Mandarin, Malay, Tamil, Singlish-friendly) and stay under 3 sentences.

**Home screen (dark, phone-first)**
- "What do you want to show me?" with the tagline "Sees what you see. Your personal assistant, always by your side."
- Three quick buttons. Each one starts the camera and voice, sends its question with a photo, and Sidekick answers:
  - A landmark: "What am I looking at? Tell me its story."
  - A menu or sign: "Read this aloud and translate it for me."
  - Plan my next stop: "Check the weather here and suggest where to go next."
- Typing bar: **+** sends the current camera view, the text box sends a typed question with a photo, and the mic starts or stops voice.
- Status label: Ready, Connecting, Listening, Thinking, Sidekick is speaking, or the error.
- Small live camera tile (tap to enlarge) and a Phone camera / XIAO camera switch.

**Tools**
- `get_weather(area)`: the live NEA two-hour forecast for a Singapore area. Matching ignores case and falls back to the nearest match.
- `save_memory(label, caption)`: snapshots the current frame into a polaroid card (photo, label, caption, time) in the Scrapbook.

**Side menu**
- History: every conversation is saved after each turn (browser storage, last 30). The live one is marked "Live". Tap to read it again, or × to delete it.
- New conversation clears the chat.
- Scrapbook: your saved photo cards (browser storage, last 20).
- On a phone it slides in from the menu button. On a laptop it stays open on the left.

**Cameras**
- Phone: the rear camera through the browser.
- XIAO ESP32-S3 Sense: the board posts a JPEG to the server every 2 seconds, and the page shows the latest frame and uses it for questions.

**Audio**
- Sidekick's voice plays through whatever the phone uses for audio, so connected earbuds or headphones get it. Connect them before you tap the mic.

**Server endpoints**
- `POST /session`: mints an ephemeral Realtime key (retries with `gpt-realtime-2.1` if the default model is rejected). Without a key it returns `OPENAI_API_KEY not set`.
- `GET /weather?area=`: the NEA forecast as `{area, forecast, valid, matched}`.
- `POST /frame` (raw `image/jpeg`), `GET /frame.jpg`, `GET /frame/status`: the XIAO frame relay.

**Not built yet**
- A Configure sheet to pick voice, model and language. The voice is fixed to `marin` and the model is set by `OPENAI_REALTIME_MODEL`.
- Bottom tabs (Home / Scrapbook / Camera).
- A mute button. The mic button starts and stops the whole session.

## Run it locally

Use Node.js 20 or later.

```sh
npm install
cp .env.example .env   # then set OPENAI_API_KEY
npm start
```

Open `http://localhost:3000`, tap the mic or a suggestion, and allow microphone and camera access.

Phone browsers need HTTPS for the mic and camera. Run `npx localtunnel --port 3000` or `cloudflared tunnel --url http://localhost:3000` and open the HTTPS URL on your phone.

## Environment

| Variable | Required | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | yes | none |
| `OPENAI_REALTIME_MODEL` | no | `gpt-realtime-2.1-mini` |
| `PORT` | no | `3000` |

On the ChatGPT Site: ChatGPT Sites → Sidekick → More actions (•••) → Settings → Environment variables → Add variable `OPENAI_API_KEY`, mark it secret, then republish.

## Create studio

Set `OPENAI_API_KEY` in `.env` to generate children's stories and social video scripts from photos. Set `ELEVENLABS_API_KEY` to turn the text into MP3 narration.

- `GET /api/create/status` reports which keys are configured.
- `POST /api/create/story` takes `images`, `audience: "kids"`, and optional `childName` and `language`. It uses the first 12 images in order and returns a title and one page per image.
- `POST /api/create/script` takes `images`. It returns a short voiceover script, one caption per image, and hashtags.
- `POST /api/create/narrate` takes `text` of up to 2,500 characters and an optional `voiceId`. It returns MP3 audio.

Replace the placeholder heading in [server/prompts/create-system.md](server/prompts/create-system.md) with the owner system prompt. Express reads it at startup. For the Site worker, run `npm --prefix site run sync-prompt` from the repo root before building and commit the resulting `site/worker/create-system-prompt.ts`.

Both text endpoints accept an optional `style` object with `instructions` (up to 500 characters), `genre` (from the choices for that format), `imageStyle` (from the studio choices), and `palette` (up to six `#RRGGBB` colours). The script endpoint still accepts `style: "social"` from older clients.

The story and script endpoints accept 1–20 base64 JPEG or PNG data URLs, up to 4 MiB per image and 25 MiB per JSON request. Both accept a `quality` field. If you omit `quality`, `detailed: true` selects Detailed. Otherwise, the default is Quick.

| Studio option | `quality` | Default model | Reasoning | Timeout | Model override |
|---|---|---|---|---|---|
| Quick | `standard` | `gpt-6-luna` | High | 60 seconds | `OPENAI_TEXT_MODEL` |
| Detailed | `detailed` | `gpt-6.1-terra` | Medium | 90 seconds | `OPENAI_DETAILED_MODEL` |
| Most detailed | `max` | `gpt-6.2-sol` | Medium | 150 seconds | `OPENAI_MAX_MODEL` |

The studio speaks its prompts and progress by default. The speaker button controls prompts, and the microphone accepts answers in browsers that support speech recognition. Prompts use browser speech synthesis if ElevenLabs is unavailable. MP3 narration uses `eleven_multilingual_v2` with Darian (`gOupLcAkjEnguROwi4oS`). Set `ELEVENLABS_VOICE_ID` to use a different voice by default.

Darian is a Voice Library voice. Use an ElevenLabs plan with Voice Library API access, or set `ELEVENLABS_VOICE_ID` to a voice your API key can use.

## Layout

- `server/`: Express server. `POST /session` mints an ephemeral Realtime key. `GET /weather?area=` proxies the NEA forecast. `POST /frame` and `GET /frame.jpg` relay frames from the XIAO camera.
- `web/`: the phone-first web app, with no build step.
- `site/`: the ChatGPT Sites build of the same app.
- `firmware/xiao_esp32s3/`: Arduino sketch that posts a JPEG to `/frame` every 2 seconds. See its [README](firmware/xiao_esp32s3/README.md).
- `docs/demo-script.md`: the 2-minute demo script and submission blurb.

## XIAO camera

Follow the [firmware setup](firmware/xiao_esp32s3/README.md), then tap **XIAO camera** at the top of the page. The board and the laptop must be on the same 2.4 GHz hotspot.
