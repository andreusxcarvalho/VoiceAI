const DEFAULT_MODEL = "gpt-realtime-2.1-mini";
export const FALLBACK_MODEL = "gpt-realtime-2.1";
const models = new Set([DEFAULT_MODEL, FALLBACK_MODEL]);
const voices = new Set(["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"]);
const languages = new Map([
  ["English", "English"],
  ["中文", "Mandarin Chinese"],
  ["Bahasa Melayu", "Bahasa Melayu"],
  ["தமிழ்", "Tamil"],
]);

export function realtimeOptions(input, configuredModel) {
  const { voice, model, language } = input ?? {};
  const requestedModel = model === undefined ? configuredModel?.trim() : model;
  const replyLanguage = languages.get(language);
  return {
    voice: voices.has(voice) ? voice : "marin",
    model: models.has(requestedModel) ? requestedModel : DEFAULT_MODEL,
    languageInstruction: replyLanguage ? " Always reply in " + replyLanguage + "." : "",
  };
}
