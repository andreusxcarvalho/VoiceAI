# Sidekick

Sidekick sees what you see. It's a hands-free personal assistant that's always by your side. Point a phone or a clip-on XIAO ESP32-S3 camera at something and ask about it out loud. It reads signs and menus aloud for low-vision and elderly users, checks the live Singapore weather, and saves moments to a scrapbook.

Built for the AI Voice Hackathon, Singapore, 28 Nov 2026 (OpenAI track and Best Real World Impact).

- Live Site: https://sidekick.garfield007.chatgpt.site
- Voice: OpenAI Realtime (`gpt-realtime-2.1` by default, set with `OPENAI_REALTIME_MODEL`) over WebRTC
- Vision: camera stills sent as `input_image` in the same voice session
- Tools: `get_weather` (NEA two-hour forecast, data.gov.sg) and `save_memory` (scrapbook)

## What it does today

### Voice assistant

- Voice-only mode is the default. Tap the orb or mic to talk. Sidekick replies aloud using OpenAI Realtime over WebRTC.
- Open **Marin · Best** in the composer to pick from 10 voices and set the language to Auto, English, 中文, Bahasa Melayu, or தமிழ்.
- Choose Fast (`gpt-realtime-2.1-mini`) or Best (`gpt-realtime-2.1`, the default), Relaxed (0.85×) or Normal pace, and Hands-free or Push to talk. With earphones, enable **Let me interrupt (use earphones)** to speak mid-reply.
- Semantic voice activity detection uses low eagerness and noise reduction. Sidekick replies only to real transcribed speech and ignores filler and noise.
- The mic mutes by default while Sidekick speaks to prevent feedback.
- If autoplay is blocked, tap **Tap to hear Sidekick**. On laptops, choose speakers or headphones with **Sound output**. On phones, audio follows the connected earphones.
- **Sidekick is speaking** appears during spoken replies. Typed messages also get spoken replies.
- `get_weather` fetches the live NEA two-hour forecast. `save_memory` saves a photo and caption to the Scrapbook.

### Optional camera

- With the camera on, the full-screen preview shows up to two live captions, each held for at least six seconds. Tap **See full chat** for the transcript.
- Tap the large **Look** shutter to send a frame. The preview flashes when Sidekick sends a frame.
- Start the camera with **Turn on camera**, **Look**, or a quick chip. Flip between front and rear cameras on phones or pick a camera on laptops. Mirroring applies only to the front preview.
- Choose **This device** or **XIAO ESP32-S3**. The XIAO source requires the local server.
- Sidekick sends a camera frame only with a real question, **Look**, a quick chip, or a typed message.
- Quick chips include **Just chat**, **A landmark**, **A menu or sign**, and **Plan my next stop**.

### Sidebar

- The sidebar includes **New conversation**, **Library**, **Create**, **History**, **Scrapbook**, **Sound output**, and System, Light, or Dark theme.
- **History** opens past conversations in the main window while a live call continues. Conversation links use `#chat/<id>` and support the browser Back button.
- **Library** is a shared public catalogue of every image sent, with one frame per question plus saved memories. It groups images by day and offers a full-screen viewer and downloads.

### Create studio API

- Open **Create** at `/create/` for the ElevenLabs track. Upload up to 20 photos and videos. Sidekick asks aloud, "What would you like to make?" Answer by tapping, typing, or speaking.
- **Collage** exports a grid, polaroid, or mosaic as a PNG.
- **Storybook for kids** offers page turns, **Read to me** with ElevenLabs narration and word highlighting, autoplay, and print to PDF.
- **Video for socials** combines Ken Burns motion, captions, and narration. Export a Reel, Square, or Wide WebM.
- Story quality options are Quick (`gpt-6-luna`, high effort), Detailed (`gpt-6.1-terra`, medium), and Most detailed (`gpt-6.2-sol`, medium).
- The next merge from `t3/create-style-prompt-plumbing` adds custom instructions, genre, and five image styles (Watercolour, Crayon, Comic, Pastel, and Vintage).
- That merge also adds palettes extracted from uploads or chosen from presets, and an owner system prompt file at `server/prompts/create-system.md`.

## Run it locally

Use Node.js 20 or later.

```sh
npm install
cp .env.example .env   # then set OPENAI_API_KEY
npm start
```

Open `http://localhost:3000`, tap the mic or a suggestion, and allow microphone access. Allow camera access if you turn on the camera.

Phone browsers need HTTPS for the mic and camera. Run `npx localtunnel --port 3000` or `cloudflared tunnel --url http://localhost:3000` and open the HTTPS URL on your phone.

## Environment

| Variable | Required | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | yes | none |
| `ELEVENLABS_API_KEY` | for Create narration | none |
| `ELEVENLABS_VOICE_ID` | no | Darian |
| `OPENAI_REALTIME_MODEL` | no | `gpt-realtime-2.1` |
| `OPENAI_TEXT_MODEL` | no | `gpt-6-luna` |
| `OPENAI_DETAILED_MODEL` | no | `gpt-6.1-terra` |
| `OPENAI_MAX_MODEL` | no | `gpt-6.2-sol` |
| `PORT` | no | `3000` |

On ChatGPT Sites, open **Sidekick** → **More actions (•••)** → **Settings** → **Environment variables**. Add the keys and any model or voice overrides you use, mark API keys as secret, then republish.

## Create studio API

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

Follow the [firmware setup](firmware/xiao_esp32s3/README.md), then select **XIAO ESP32-S3** as the camera source. The board and the laptop must be on the same 2.4 GHz hotspot.
