# ElevenLabs in Sidekick

## Today

- The live assistant (camera + voice) runs on OpenAI Realtime. OpenAI does the listening, thinking, seeing and speaking.
- ElevenLabs is used server-side only, in the Create studio:
  - `POST /api/create/narrate` turns text into MP3 for the storybook's "Read to me", the video voiceover, and the studio's spoken prompts.
  - The key is `ELEVENLABS_API_KEY`. `ELEVENLABS_VOICE_ID` sets the narrator.
- Keys never reach the browser. Every ElevenLabs call goes through our server, or the Site worker on ChatGPT Sites.

## Next steps, in order

### 1. Voice library in Create (small)

- Add `GET /api/create/voices`, which proxies `GET /v1/voices`, so the studio shows a narrator picker with previews.
- The picker uses the same pill-and-popover style as the main app's voice picker.

### 2. Family voice for storybooks (the "pass it to the next generation" moment)

- Add `POST /api/create/clone`: upload a 1–2 minute clip of a parent or grandparent, with their consent, and create an ElevenLabs instant voice clone.
- The storybook is then read in that person's voice. Store the returned `voice_id` with the book.
- The pitch: "Grandma reads your trip to your kids, even years from now."

### 3. Soundtrack and effects for videos

- Generate a short background track with ElevenLabs Music, and optional sound effects, for the social video.
- Mix it under the narration in `makers/video.js`, with the music ducked while narration plays.

### 4. ElevenLabs as an alternative voice engine for the live assistant

There are two ways to do this. Both sit behind one client interface, `voiceEngine`, with `start()`, `stop()`, `sendText()`, `sendImage()` and events for `transcript`, `speaking` and `toolCall`.

- **A. OpenAI brain, ElevenLabs voice.**
  - Run the Realtime session text-only (`output_modalities: ["text"]`).
  - Stream the text deltas into ElevenLabs streaming TTS (WebSocket `stream-input`) and play the audio.
  - Same tools, same vision, ElevenLabs voices, cloned voices included.
  - Costs roughly 300–500 ms of extra latency.
- **B. ElevenLabs Agents end to end.**
  - The server mints a signed URL (`GET /api/eleven/signed-url`) and the browser connects to the agent.
  - Register `get_weather` and `save_memory` as client tools.
  - Send camera frames as image attachments where the agent's model supports them. Otherwise send a caption as a contextual update.
  - This is the cleanest fit for an ElevenLabs-track entry.
- **The switch:** add "Engine: OpenAI | ElevenLabs" to the voice picker. Each engine keeps its own voice list.

## Merging the teammate's ElevenLabs work

- Our Create studio talks to the server through a fixed contract: `/api/create/story`, `/script`, `/narrate` and `/status`. The makers export `makeCollage`, `renderStorybook` and `makeVideo`.
- Her upload, collage or video code can plug in two ways:
  - Replace one maker file, keeping the same function signature.
  - Point the narrate route at her ElevenLabs settings: model, voice, voice settings.
- Push her work to a branch such as `feature/elevenlabs-<name>`, and we merge it into `main` with these seams.

## Not tonight

- Don't switch the live assistant's voice engine before the 9 pm demo. OpenAI Realtime is the tested path.
- Show ElevenLabs through the Create studio: narrated storybook and narrated video.
