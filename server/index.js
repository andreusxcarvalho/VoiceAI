import dotenv from "dotenv";
import express from "express";
import { fileURLToPath } from "node:url";
import library from "./library.js";
import createRouter from "./create.js";

dotenv.config({ quiet: true });

const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const FORECAST_URL = "https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast";
const DEFAULT_MODEL = "gpt-realtime-2.1-mini";
const FALLBACK_MODEL = "gpt-realtime-2.1";
const VOICES = new Set(["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"]);
const INSTRUCTIONS = [
  "You are Sidekick, a warm personal assistant that is always there for the user and sees what they see through the camera. Answers under 3 sentences.",
  "When the session starts, greet the user with one short line asking what they would like to show you.",
  "You are also a great Singapore guide: landmarks, the weather, and next stops.",
  "When the user asks what they are looking at, use the latest image. Proactively suggest a next stop.",
  "Help low-vision and elderly travellers by reading signs and hawker menus aloud from the image.",
  "Say when text is unclear. Reply in the user's language, including English, Mandarin, Malay, and Tamil. Be Singlish-friendly.",
].join(" ");

const TOOLS = [
  {
    type: "function",
    name: "get_weather",
    description: "Get the current two-hour weather forecast for an area in Singapore.",
    parameters: {
      type: "object",
      properties: { area: { type: "string", description: "A Singapore area, such as Bedok or City." } },
      required: ["area"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "save_memory",
    description: "When the user asks to save a memory, add a photo from the current camera view to their scrapbook.",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "A short title for this memory." },
        caption: { type: "string", description: "One short sentence about the moment." },
      },
      required: ["label", "caption"],
      additionalProperties: false,
    },
  },
];

const app = express();
const port = Number(process.env.PORT || 3000);
let latestFrame = null;

async function mintClientSecret(model, apiKey, voice) {
  const response = await fetch(CLIENT_SECRETS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      session: {
        type: "realtime",
        model,
        instructions: INSTRUCTIONS,
        output_modalities: ["audio"],
        audio: {
          input: {
            transcription: { model: "gpt-4o-mini-transcribe" },
            turn_detection: {
              type: "server_vad",
              create_response: true,
              interrupt_response: true,
            },
          },
          output: { voice },
        },
        tools: TOOLS,
        tool_choice: "auto",
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  return { ok: response.ok, status: response.status, body: await response.json() };
}

function rejectedModel({ status, body }) {
  const { code, param, message = "" } = body.error ?? {};
  return code === "model_not_found" || (
    (status === 400 || status === 404) && (
      param === "model" || param === "session.model" ||
      (/\bmodel\b/i.test(message) && /not found|does not exist|not supported|unsupported|invalid|do not have access/i.test(message))
    )
  );
}

app.post("/session", express.json(), async (req, res) => {
  res.set("Cache-Control", "no-store");
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(500).json({ error: "OPENAI_API_KEY not set" });
  }

  let model = process.env.OPENAI_REALTIME_MODEL?.trim() || DEFAULT_MODEL;
  const requestedVoice = req.body?.voice;
  const voice = VOICES.has(requestedVoice) ? requestedVoice : "marin";
  try {
    let result = await mintClientSecret(model, apiKey, voice);
    if (!result.ok && model !== FALLBACK_MODEL && rejectedModel(result)) {
      model = FALLBACK_MODEL;
      result = await mintClientSecret(model, apiKey, voice);
    }
    if (result.ok && typeof result.body.value === "string" && result.body.value) {
      return res.json({ value: result.body.value, model });
    }
    console.error("Realtime client secret request failed.", result.status, result.body.error?.code);
  } catch (error) {
    console.error("Realtime client secret request failed.", error.name);
  }
  res.status(502).json({ error: "Could not start an OpenAI Realtime session" });
});

app.get("/weather", async (req, res) => {
  const requested = typeof req.query.area === "string" ? req.query.area.trim().toLowerCase() : "";
  try {
    const response = await fetch(FORECAST_URL, { signal: AbortSignal.timeout(3_000) });
    if (!response.ok) throw new Error(`Forecast API returned ${response.status}`);
    const { data } = await response.json();
    const { forecasts, valid_period: validPeriod } = data.items[0];
    const match = requested && (
      forecasts.find(({ area }) => area.toLowerCase() === requested) ??
      forecasts.find(({ area }) => area.toLowerCase().includes(requested))
    );
    const { area, forecast } = match || forecasts.find(({ area }) => area === "City") || forecasts[0];
    const result = { area, forecast, valid: validPeriod.text, matched: Boolean(match) };
    if (!match) {
      result.hint = `Available areas: ${forecasts.map(({ area }) => area).join(", ")}.`;
    }
    res.json(result);
  } catch (error) {
    console.error("Forecast request failed.", error.message);
    const timedOut = error.name === "TimeoutError";
    res.status(timedOut ? 504 : 502).json({ error: timedOut ? "Weather request timed out" : "Weather forecast unavailable" });
  }
});

app.post("/frame", express.raw({ type: "image/jpeg", limit: "5mb" }), (req, res) => {
  if (!req.is("image/jpeg")) {
    return res.status(415).json({ error: "Content-Type must be image/jpeg" });
  }
  if (!Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(400).json({ error: "JPEG body required" });
  }
  latestFrame = { bytes: req.body, receivedAt: Date.now() };
  res.json({ ok: true, bytes: latestFrame.bytes.length });
});

app.get("/frame.jpg", (_req, res) => {
  res.set("Cache-Control", "no-store");
  if (!latestFrame) return res.status(404).json({ error: "No camera frame yet" });
  res.type("image/jpeg").end(latestFrame.bytes);
});

app.get("/frame/status", (_req, res) => {
  res.set("Cache-Control", "no-store").json({
    hasFrame: latestFrame !== null,
    ageMs: latestFrame ? Date.now() - latestFrame.receivedAt : null,
  });
});

app.use("/library", library);
app.use("/api/create", express.json({ limit: "25mb" }), createRouter);
app.use(express.static(fileURLToPath(new URL("../web/", import.meta.url))));

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "JPEG must be at most 5 MB" });
  }
  const status = error.status ?? 500;
  res.status(status).json({ error: status < 500 ? "Invalid request" : "Server error" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Sidekick is listening on http://0.0.0.0:${port}`);
});
