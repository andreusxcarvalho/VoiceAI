import dotenv from "dotenv";
import express from "express";
import { mkdir, readFile, rename, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import library from "./library.js";
import createRouter from "./create.js";
import { CREATE_JSON_LIMIT } from "../site/lib/create.mjs";
import { FALLBACK_MODEL, realtimeOptions } from "../site/lib/realtime-options.mjs";

dotenv.config({ quiet: true });

const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const FORECAST_URL = "https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast";
const INSTRUCTIONS = [
  "You are Sidekick, a warm personal assistant that is always there for the user and sees what they see through the camera. Answers under 3 sentences.",
  "When the session starts, greet the user with one short line asking what they would like to show you.",
  "You are also a great Singapore guide: landmarks, the weather, and next stops.",
  "If the user asks you to make a recap, vlog or bedtime story of today, call make_recap and say the script is ready to review.",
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
  {
    type: "function",
    name: "make_recap",
    description: "When the user asks for a recap, vlog or bedtime story of their trip or today, open the Recap screen " +
      "with today's Scrapbook moments selected and the script drafted for review. Nothing is narrated until they tap Render.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What the recap should be, in the user's words, e.g. a one-minute recap of our zoo day, warm and funny." },
        mode: { type: "string", enum: ["vlog", "bedtime"], description: "vlog for a shareable video; bedtime for a gentle story for a child." },
        kid_name: { type: "string", description: "For bedtime mode, the child's name, or an empty string." },
        kid_age: { type: "integer", description: "For bedtime mode, the child's age, or 0 if unknown." },
      },
      required: ["prompt", "mode", "kid_name", "kid_age"],
      additionalProperties: false,
    },
  },
];

const app = express();
const port = Number(process.env.PORT || 3000);
let latestFrame = null;

async function mintClientSecret(model, apiKey, voice, languageInstruction) {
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
        instructions: INSTRUCTIONS + languageInstruction,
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

  let { model, voice, languageInstruction } = realtimeOptions(req.body, process.env.OPENAI_REALTIME_MODEL);
  try {
    let result = await mintClientSecret(model, apiKey, voice, languageInstruction);
    if (!result.ok && model !== FALLBACK_MODEL && rejectedModel(result)) {
      model = FALLBACK_MODEL;
      result = await mintClientSecret(model, apiKey, voice, languageInstruction);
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
app.use("/api/create", express.json({ limit: CREATE_JSON_LIMIT }), createRouter);

// Scrapbook sync: every saved memory lands in TRIP_DIR as a JPEG plus an entry in
// trip_log.json, ready for the ElevenLabs recap pipeline (travel-recap/recap.py).
const TRIP_DIR = path.resolve(process.env.SIDEKICK_TRIP_DIR || fileURLToPath(new URL("../trip/", import.meta.url)));
const TRIP_LOG = path.join(TRIP_DIR, "trip_log.json");
let tripWrite = Promise.resolve();

async function readTripLog() {
  try {
    const log = JSON.parse(await readFile(TRIP_LOG, "utf8"));
    if (Array.isArray(log?.moments)) return log;
  } catch {}
  return { source: "Sidekick", moments: [] };
}

function clean(text, max) {
  return typeof text === "string" ? text.trim().slice(0, max) : "";
}

async function storeMemory(body) {
  const label = clean(body?.label, 120);
  const caption = clean(body?.caption, 400);
  const time = new Date(body?.time);
  const image = typeof body?.image === "string" ? body.image : "";
  if (!label || !caption || Number.isNaN(time.getTime()) || !image.startsWith("data:image/jpeg;base64,")) {
    const error = new Error("label, caption, time and a JPEG data URL are required");
    error.status = 400;
    throw error;
  }
  await mkdir(TRIP_DIR, { recursive: true });
  const log = await readTripLog();
  const existing = log.moments.find((m) => m.time === time.toISOString() && m.label === label);
  if (existing) return { saved: true, file: existing.file, duplicate: true };

  const stamp = time.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "moment";
  const file = `${stamp}-${slug}.jpg`;
  const jpeg = path.join(TRIP_DIR, file);
  await writeFile(jpeg, Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));
  await utimes(jpeg, time, time); // recap.py orders scenes by capture time

  const conversation = Array.isArray(body?.conversation)
    ? body.conversation.slice(-6).map((t) => ({
        role: t?.role === "user" ? "traveller" : "guide",
        text: clean(t?.text, 400),
      })).filter((t) => t.text)
    : [];
  log.moments.push({ file, label, caption, time: time.toISOString(), conversation });
  log.moments.sort((a, b) => a.time.localeCompare(b.time));
  await writeFile(`${TRIP_LOG}.tmp`, JSON.stringify(log, null, 2));
  await rename(`${TRIP_LOG}.tmp`, TRIP_LOG);
  return { saved: true, file };
}

app.post("/memories", express.json({ limit: "8mb" }), async (req, res, next) => {
  const job = tripWrite.then(() => storeMemory(req.body));
  tripWrite = job.catch(() => {});
  try {
    res.json(await job);
  } catch (error) {
    next(error);
  }
});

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
