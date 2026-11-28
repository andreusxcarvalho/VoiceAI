export const GENRES = {
  story: ["Bedtime", "Adventure", "Fairy tale", "Funny", "Learning", "Family memories"],
  video: ["Travel vlog", "Cinematic", "Upbeat", "Heartfelt"],
};

export const IMAGE_STYLES = {
  "Photo": "none",
  "Watercolour": "blur(0.8px) saturate(0.82) contrast(0.9)",
  "Crayon": "saturate(1.25) contrast(0.88)",
  "Comic": "contrast(1.35) saturate(1.5)",
  "Pastel": "saturate(0.75) brightness(1.13) contrast(0.85)",
  "Vintage": "sepia(0.62) saturate(0.82) contrast(0.92)",
};

export const PALETTES = {
  Sunset: ["#fff0d7", "#ffbe8b", "#7e3135", "#ed7863", "#f4a941"],
  Ocean: ["#e6f6fb", "#91dae3", "#18465c", "#3988a5", "#566fbd"],
  Forest: ["#edf3da", "#c9dfa3", "#284b33", "#5b8866", "#d1a169"],
  Candy: ["#fff0f8", "#f2acd5", "#583177", "#a3d6fb", "#f9d78d"],
  Mono: ["#f5f5f5", "#cccccc", "#292929", "#707070", "#aaaaaa"],
};

export const isHexColour = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
