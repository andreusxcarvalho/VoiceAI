import { z } from "zod";

const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const FORECAST_URL = "https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast";
const DEFAULT_MODEL = "gpt-realtime-2.1-mini";
const FALLBACK_MODEL = "gpt-realtime-2.1";
const defaultVoice = "marin";
const modelChoice = z.enum([DEFAULT_MODEL, FALLBACK_MODEL]);
const voiceChoice = z.enum([defaultVoice, "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"]);
const sessionSettings = z.object({
  model: z.unknown().optional(),
  voice: z.unknown().optional(),
  language: z.unknown().optional(),
}).catch({});

const instructions = [
  "You are Sidekick, a warm Singapore travel guide. Answers under 3 sentences.",
  "When the user asks what they are looking at, use the latest image. Proactively suggest a next stop.",
  "Help low-vision and elderly travellers by reading signs and hawker menus aloud from the image.",
  "Say when text is unclear. Reply in the user's language, including English, Mandarin, Malay, and Tamil. Be Singlish-friendly.",
].join(" ");

const tools = [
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

const secretSuccess = z.object({ value: z.string().min(1) });
const secretFailure = z.object({
  error: z.object({ code: z.string().nullish(), param: z.string().nullish(), message: z.string().optional() }),
});

async function mintClientSecret({ model, apiKey, voice, language }: {
  model: string;
  apiKey: string;
  voice: string;
  language: string;
}) {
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
        instructions: language === "Auto" ? instructions : `${instructions} Always reply in ${language}.`,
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
        tools,
        tool_choice: "auto",
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const body: unknown = await response.json();
  if (response.ok) return { kind: "issued", ...secretSuccess.parse(body) } as const;

  const error = secretFailure.safeParse(body).data?.error;
  const message = error?.message ?? "";
  const rejectedModel = error?.code === "model_not_found" || (
    (response.status === 400 || response.status === 404) && (
      error?.param === "model" || error?.param === "session.model" ||
      (/\bmodel\b/i.test(message) && /not found|does not exist|not supported|unsupported|invalid|do not have access/i.test(message))
    )
  );
  return { kind: "rejected", rejectedModel, status: response.status } as const;
}

export async function startSession(request: Request, env: Cloudflare.Env) {
  const headers = { "Cache-Control": "no-store" };
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return Response.json({ error: "OPENAI_API_KEY not set" }, { status: 503, headers });
  }

  let body: unknown;
  try {
    if (request.body) body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400, headers });
  }
  const settings = sessionSettings.parse(body);
  const voice = voiceChoice.safeParse(settings.voice).data ?? defaultVoice;
  const language = typeof settings.language === "string" && /^[\p{L}][\p{L} -]{0,39}$/u.test(settings.language)
    ? settings.language
    : "Auto";
  const requestedModel = settings.model ?? env.OPENAI_REALTIME_MODEL?.trim();
  let model = modelChoice.safeParse(requestedModel).data ?? DEFAULT_MODEL;
  try {
    let result = await mintClientSecret({ model, apiKey, voice, language });
    if (result.kind === "rejected" && result.rejectedModel && model !== FALLBACK_MODEL) {
      model = FALLBACK_MODEL;
      result = await mintClientSecret({ model, apiKey, voice, language });
    }
    if (result.kind === "issued") return Response.json({ value: result.value, model }, { headers });
    console.error("Realtime client secret request failed", result.status);
  } catch (error) {
    console.error("Realtime client secret request failed", error instanceof Error ? error.name : "UnknownError");
  }
  return Response.json({ error: "Could not start an OpenAI Realtime session" }, { status: 502, headers });
}

const forecastResponse = z.object({
  data: z.object({
    items: z.array(z.object({
      forecasts: z.array(z.object({ area: z.string(), forecast: z.string() })).nonempty(),
      valid_period: z.object({ text: z.string() }),
    })).nonempty(),
  }),
});

export async function getWeather(url: URL) {
  const requested = url.searchParams.get("area")?.trim().toLowerCase();
  try {
    const response = await fetch(FORECAST_URL, { signal: AbortSignal.timeout(3_000) });
    if (!response.ok) throw new Error(`Forecast API returned ${response.status}`);
    const { data } = forecastResponse.parse(await response.json());
    const { forecasts, valid_period } = data.items[0];
    const match = requested && (
      forecasts.find(({ area }) => area.toLowerCase() === requested) ??
      forecasts.find(({ area }) => area.toLowerCase().includes(requested))
    );
    const forecast = match || forecasts.find(({ area }) => area === "City") || forecasts[0];
    const hint = match ? undefined : `Available areas: ${forecasts.map(({ area }) => area).join(", ")}.`;
    return Response.json({ ...forecast, valid: valid_period.text, matched: Boolean(match), hint });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return Response.json(
      { error: timedOut ? "Weather request timed out" : "Weather forecast unavailable" },
      { status: timedOut ? 504 : 502 },
    );
  }
}
