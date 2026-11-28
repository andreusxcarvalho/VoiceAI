# Sidekick

Sidekick sees what you see. It's a hands-free personal assistant that's always by your side. Point a phone or a clip-on XIAO ESP32-S3 camera at something and ask about it out loud. It reads signs and menus aloud for low-vision and elderly users, checks the live Singapore weather, and saves moments to a scrapbook.

Built for the AI Voice Hackathon, Singapore, 28 Nov 2026 (OpenAI track and Best Real World Impact).

- Live Site: https://jalan-voice-sg.garfield007.chatgpt.site
- Voice: OpenAI Realtime (`gpt-realtime-2.1-mini`, or `gpt-realtime-2.1` under Configure → Model) over WebRTC
- Vision: camera stills sent as `input_image` in the same voice session
- Tools: `get_weather` (NEA two-hour forecast, data.gov.sg) and `save_memory` (scrapbook)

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

On the ChatGPT Site, set `OPENAI_API_KEY` as a secret in the Site's settings.

## Layout

- `server/`: Express server. `POST /session` mints an ephemeral Realtime key. `GET /weather?area=` proxies the NEA forecast. `POST /frame` and `GET /frame.jpg` relay frames from the XIAO camera.
- `web/`: the phone-first web app, with no build step.
- `site/`: the ChatGPT Sites build of the same app.
- `firmware/xiao_esp32s3/`: Arduino sketch that posts a JPEG to `/frame` every 2 seconds. See its [README](firmware/xiao_esp32s3/README.md).
- `docs/demo-script.md`: the 2-minute demo script and submission blurb.

## XIAO camera

Follow the [firmware setup](firmware/xiao_esp32s3/README.md), then pick **Camera → XIAO** in Configure. The board and the laptop must be on the same 2.4 GHz hotspot.
