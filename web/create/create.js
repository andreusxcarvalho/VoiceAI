import { GENRES, IMAGE_STYLES, PALETTES, isHexColour } from "./style-options.js";
import { dominantColours, sampleColours } from "./palette.js";
import { makeCollage } from "./makers/collage.js";
import { applyBookStyle, renderStorybook } from "./makers/storybook.js";
import { makeVideo } from "./makers/video.js";

const MAX_FILES = 20;
const STYLE_KEY = "sidekick.create.style";
const STYLE_QUESTION = "Any special style or instructions?";
const VOICE_KEY = "sidekick.create.voice";
const FIRST_QUESTION = "Lovely! What would you like to make? A collage, a storybook for kids, or a video for socials?";
const FOLLOW_UP_QUESTIONS = {
  collage: "Which layout would you like? Grid, polaroid, or mosaic?",
  story: "What's your child's name, and what language should I use for the story?",
  video: "What format would you like? A reel, square, or wide video?",
};
const SPEECH_LANGUAGES = { English: "en-SG", 中文: "zh-SG", Melayu: "ms-SG", தமிழ்: "ta-SG" };
const byId = (id) => document.getElementById(id);
const options = [...document.querySelectorAll("[data-kind]")];
const dropZone = byId("drop-zone");
const fileInput = byId("files");
const followUp = byId("follow-up");
const intent = byId("intent");
const intentText = byId("intent-text");
const voiceToggle = byId("voice-toggle");
const mic = byId("mic");
const preview = byId("result-preview");
const download = byId("download");
const uploads = [];
const instructions = byId("style-instructions");
const palettePreset = byId("palette-preset");
const swatches = byId("palette-swatches");

let savedStyle = {};
try { savedStyle = JSON.parse(localStorage.getItem(STYLE_KEY)) || {}; } catch {}
let imageStyle = Object.hasOwn(IMAGE_STYLES, savedStyle.imageStyle) ? savedStyle.imageStyle : "Photo";
const genres = { story: "", video: "" };
for (const [type, choices] of Object.entries(GENRES)) {
  if (choices.includes(savedStyle.genres?.[type])) genres[type] = savedStyle.genres[type];
}
instructions.value = typeof savedStyle.instructions === "string" ? savedStyle.instructions.slice(0, 500) : "";
let palette = Array.isArray(savedStyle.palette) && savedStyle.palette.length === 5 && savedStyle.palette.every(isHexColour)
  ? savedStyle.palette : [...PALETTES.Mono];
let paletteMode = Object.hasOwn(PALETTES, savedStyle.paletteMode) || savedStyle.paletteMode === "custom"
  ? savedStyle.paletteMode : "auto";
let paletteRun = 0;
let kind;
let screen = "edit";
let resultUrl;
let voiceEnabled = true;
let voiceQueue = Promise.resolve();
let voiceSession = new AbortController();
let audioContext;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognition = Recognition ? new Recognition() : null;
let listening = false;
const narrationAvailable = request("status").then(({ elevenlabs }) => elevenlabs).catch(() => false);

try { voiceEnabled = localStorage.getItem(VOICE_KEY) !== "off"; } catch {}

function updateVoiceToggle() {
  voiceToggle.setAttribute("aria-pressed", voiceEnabled);
  voiceToggle.textContent = voiceEnabled ? "🔊" : "🔇";
}

function unlockVoice() {
  if (!voiceEnabled || !window.AudioContext) return;
  audioContext ??= new AudioContext();
  if (audioContext.state !== "running") audioContext.resume().catch(() => {});
}

function stopVoice() {
  voiceSession.abort();
  voiceSession = new AbortController();
  voiceQueue = Promise.resolve();
}

function speak(text) {
  if (!voiceEnabled || listening) return;
  const { signal } = voiceSession;
  voiceQueue = voiceQueue.then(async () => {
    if (signal.aborted) return;
    if (await narrationAvailable && audioContext?.state === "running" && !signal.aborted) {
      try {
        const blob = await request("narrate", { text }, true, signal);
        const buffer = await audioContext.decodeAudioData(await blob.arrayBuffer());
        if (signal.aborted) return;
        if (audioContext.state !== "running") throw new Error("Audio is suspended");
        await new Promise((resolve) => {
          const source = audioContext.createBufferSource();
          source.buffer = buffer;
          source.connect(audioContext.destination);
          const stop = () => source.stop();
          source.onended = () => {
            signal.removeEventListener("abort", stop);
            source.disconnect();
            resolve();
          };
          source.start();
          signal.addEventListener("abort", stop, { once: true });
        });
        return;
      } catch {
        // Browser speech is also available when the MP3 cannot play.
      }
    }
    if (signal.aborted || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    await new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-SG";
      const finish = () => {
        signal.removeEventListener("abort", stop);
        resolve();
      };
      const stop = () => {
        window.speechSynthesis.cancel();
        finish();
      };
      utterance.onend = utterance.onerror = finish;
      signal.addEventListener("abort", stop, { once: true });
      window.speechSynthesis.speak(utterance);
    });
  }).catch(() => {});
}

function notice(id, message = "") {
  const element = byId(id);
  element.textContent = message;
  element.hidden = !message;
}

function updateScreen() {
  const editing = screen === "edit";
  byId("uploads").hidden = !editing;
  byId("question").hidden = !editing || !uploads.length;
  byId("progress").hidden = screen !== "build";
  byId("result").hidden = screen !== "result";
  byId("media-list").hidden = !uploads.length;
  byId("upload-count").textContent = `${uploads.length} / ${MAX_FILES}`;
  dropZone.classList.toggle("has-media", !!uploads.length);
  byId("choose").disabled = uploads.length >= MAX_FILES;
}

function saveStyle() {
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify({
      instructions: instructions.value, imageStyle, genres, palette, paletteMode,
    }));
  } catch {}
}

function renderChips(id, name, values, selected, change) {
  const container = byId(id);
  container.replaceChildren(...values.map(value => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    const caption = document.createElement("span");
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.checked = value === selected;
    caption.textContent = value === "Photo" ? "Photo (as is)" : value || "Any";
    input.addEventListener("change", () => {
      change(value);
      saveStyle();
    });
    label.append(input, caption);
    return label;
  }));
}

function renderPalette() {
  palettePreset.value = paletteMode;
  swatches.replaceChildren(...palette.map((colour, index) => {
    const input = document.createElement("input");
    input.type = "color";
    input.value = colour;
    input.setAttribute("aria-label", `Palette colour ${index + 1}`);
    input.addEventListener("input", () => {
      palette[index] = input.value;
      paletteMode = palettePreset.value = "custom";
      saveStyle();
    });
    return input;
  }));
}

async function refreshPalette() {
  const run = ++paletteRun;
  if (paletteMode !== "auto") return;
  await Promise.all(uploads.map(({ poster }) => poster));
  if (run !== paletteRun || paletteMode !== "auto") return;
  const colours = dominantColours(uploads.flatMap(({ colours }) => colours || []));
  palette = colours.length ? colours : [...PALETTES.Mono];
  renderPalette();
  saveStyle();
}

for (const name of Object.keys(PALETTES)) palettePreset.add(new Option(name, name));
palettePreset.addEventListener("change", () => {
  paletteMode = palettePreset.value;
  if (paletteMode === "auto") {
    void refreshPalette();
    return;
  }
  palette = [...PALETTES[paletteMode]];
  renderPalette();
  saveStyle();
});
instructions.addEventListener("input", saveStyle);
renderPalette();
renderChips("image-style-chips", "imageStyle", Object.keys(IMAGE_STYLES), imageStyle, value => {
  imageStyle = value;
});

function selectKind(value) {
  kind = value;
  options.forEach((button) => {
    const selected = button.dataset.kind === kind;
    button.setAttribute("aria-pressed", selected);
    byId(`${button.dataset.kind}-settings`).hidden = !selected;
  });
  followUp.hidden = !kind;
  instructions.placeholder = {
    story: "Make it a bedtime story about our trip to Sentosa",
    video: "Focus on our day at the beach",
    collage: "Any special style or instructions?",
  }[kind] || "";
  const choices = GENRES[kind];
  byId("genre-settings").hidden = !choices;
  if (choices) renderChips("genre-chips", "genre", ["", ...choices], genres[kind], value => {
    genres[kind] = value;
  });
  mic.setAttribute("aria-label", kind ? "Speak custom instructions" : "Speak your answer");
  byId("quality-settings").hidden = kind !== "story" && kind !== "video";
  intentText.placeholder = kind === "story" ? "Or tell Sidekick your child’s name…" :
    kind ? "Or tell Sidekick your choice…" : "Or tell Sidekick what you want…";
  notice("intent-error");
  notice("build-error");
  stopVoice();
  if (kind) {
    unlockVoice();
    speak(`${FOLLOW_UP_QUESTIONS[kind]} ${STYLE_QUESTION}`);
  }
}

function mediaReady(media, event, start) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 10000);
    function cleanup() {
      clearTimeout(timer);
      media.removeEventListener(event, ready);
      media.removeEventListener("error", fail);
    }
    function ready() { cleanup(); resolve(); }
    function fail() { cleanup(); reject(new Error("Could not read this file.")); }
    media.addEventListener(event, ready);
    media.addEventListener("error", fail);
    start();
  });
}

async function makePreview(file) {
  const url = URL.createObjectURL(file);
  const video = file.type.startsWith("video/");
  const media = video ? document.createElement("video") : new Image();
  try {
    if (video) {
      media.muted = true;
      media.playsInline = true;
      media.preload = "auto";
      await mediaReady(media, "loadeddata", () => { media.src = url; });
      if (media.duration > 0.15 && Number.isFinite(media.duration)) {
        await mediaReady(media, "seeked", () => { media.currentTime = Math.min(0.25, media.duration / 2); });
      }
    } else {
      await mediaReady(media, "load", () => { media.src = url; });
    }

    const width = video ? media.videoWidth : media.naturalWidth;
    const height = video ? media.videoHeight : media.naturalHeight;
    const scale = Math.min(1, 768 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(media, 0, 0, canvas.width, canvas.height);
    return { src: canvas.toDataURL("image/jpeg", 0.78), colours: sampleColours(canvas) };
  } finally {
    if (video) {
      media.removeAttribute("src");
      media.load();
    }
    URL.revokeObjectURL(url);
  }
}

function addFiles(files) {
  if (screen !== "edit") return;
  const firstUpload = !uploads.length;
  unlockVoice();
  const media = [...files].filter(({ type }) => /^(image|video)\//.test(type));
  const available = MAX_FILES - uploads.length;
  const messages = [];
  if (media.length > available) messages.push("You can add up to 20 photos and videos.");
  if (media.length < files.length) messages.push("Choose photo or video files.");
  notice("upload-error", messages.join(" "));
  notice("build-error");

  for (const file of media.slice(0, available)) {
    const tile = document.createElement("li");
    tile.title = file.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${file.name}`);
    if (file.type.startsWith("video/")) {
      const marker = document.createElement("span");
      marker.className = "media-type";
      marker.textContent = "▶";
      marker.setAttribute("aria-label", "Video");
      tile.append(marker);
    }
    tile.append(remove);
    byId("media-list").append(tile);
    const item = { file, poster: makePreview(file).then(({ src, colours }) => {
      item.colours = colours;
      const image = new Image();
      image.src = src;
      image.alt = file.name;
      tile.prepend(image);
      return src;
    }).catch(() => {
      tile.title = `${file.name} (preview unavailable)`;
      const label = document.createElement("span");
      label.className = "media-type";
      label.textContent = "!";
      label.setAttribute("aria-label", "Preview unavailable");
      tile.querySelector(".media-type")?.remove();
      tile.prepend(label);
      return null;
    }) };
    uploads.push(item);
    remove.addEventListener("click", () => {
      uploads.splice(uploads.indexOf(item), 1);
      void refreshPalette();
      const next = tile.nextElementSibling || tile.previousElementSibling;
      tile.remove();
      if (!uploads.length) selectKind();
      notice("upload-error");
      notice("build-error");
      updateScreen();
      (next?.querySelector("button") || byId("choose")).focus();
    });
  }
  updateScreen();
  if (firstUpload && uploads.length) speak(FIRST_QUESTION);
  void refreshPalette();
}

async function request(endpoint, body, blob = false, signal) {
  const response = await fetch(`../api/create/${endpoint}`, body && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    throw new Error(details?.error || `Request failed (${response.status}).`);
  }
  return blob ? response.blob() : response.json();
}

function setProgress(message) {
  byId("progress-text").textContent = message;
  speak(message);
}

async function narrate(text, container = preview) {
  try {
    return await request("narrate", { text }, true);
  } catch (error) {
    if (container.isConnected) {
      notice("narration-error", `Narration unavailable. ${error.message}`);
    }
    return undefined;
  }
}

function silentAudio() {
  const bytes = new Uint8Array(46);
  const header = new DataView(bytes.buffer);
  for (const [offset, text] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]]) {
    bytes.set(new TextEncoder().encode(text), offset);
  }
  header.setUint32(4, 38, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 8000, true);
  header.setUint32(28, 16000, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(40, 2, true);
  return new Blob([bytes], { type: "audio/wav" });
}

function storyDownload(story, images, treatment) {
  const doc = document.implementation.createHTMLDocument(story.title);
  doc.documentElement.lang = "en";
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  const style = doc.createElement("style");
  style.textContent = `
    body { max-width: 38rem; margin: auto; padding: 1rem; font: 1.125rem/1.6 var(--book-font, system-ui); color: var(--book-ink, #392e49); background: var(--book-paper, #fff8ed); }
    img { display: block; max-width: 100%; max-height: 65vh; border-radius: .6rem; filter: var(--book-filter, none); }
    section { margin: 2rem 0; padding: 1rem; border: 2px solid var(--book-accent, #eee5f8); border-radius: 1rem; }
    [data-image-style="Crayon"] section { background-image: repeating-linear-gradient(115deg, #66452412 0 1px, transparent 1px 5px); }
    [data-image-style="Comic"] section p { border: 3px solid currentColor; border-radius: 1.25rem; padding: .6rem; }
  `;
  applyBookStyle(doc.body, treatment);
  doc.head.append(viewport, style);
  const title = doc.createElement("h1");
  title.textContent = story.title;
  doc.body.append(title);

  for (const page of story.pages) {
    const section = doc.createElement("section");
    if (images[page.imageIndex]) {
      const image = doc.createElement("img");
      image.src = images[page.imageIndex];
      image.alt = "";
      section.append(image);
    }
    const text = doc.createElement("p");
    text.textContent = page.text;
    section.append(text);
    doc.body.append(section);
  }
  return new Blob(["<!doctype html>", doc.documentElement.outerHTML], { type: "text/html;charset=utf-8" });
}

async function build(settings) {
  if (screen !== "edit" || !kind || !uploads.length) return;
  notice("build-error");
  notice("narration-error");
  if (listening) recognition.abort();
  unlockVoice();
  stopVoice();
  screen = "build";
  setProgress("Preparing your photos and videos…");
  updateScreen();
  window.scrollTo(0, 0);

  try {
    let blob, filename, title, media;
    await refreshPalette();
    const style = {
      instructions: instructions.value.trim() || undefined,
      genre: genres[kind] || undefined,
      imageStyle,
      palette: [...palette],
    };
    const quality = settings.get("quality");
    const files = uploads.map(({ file }) => file);
    const images = await Promise.all(uploads.map(({ poster }) => poster));
    const unreadable = images.indexOf(null);
    if (unreadable !== -1) throw new Error(`Could not read ${files[unreadable].name}. Remove it and try again.`);

    if (kind === "collage") {
      setProgress("Putting your collage together…");
      const collageFiles = await Promise.all(files.map(async (file, index) => {
        if (!file.type.startsWith("video/")) return file;
        const poster = await fetch(images[index]).then((response) => response.blob());
        return new File([poster], `${file.name}.jpg`, { type: poster.type });
      }));
      blob = await makeCollage(collageFiles, { layout: settings.get("layout"), style });
      filename = "sidekick-collage.png";
      title = "Your collage";
      media = new Image();
      media.alt = "Your photos arranged as a collage";
    } else if (kind === "story") {
      setProgress("Thinking up your story…");
      const childName = settings.get("childName").trim();
      const story = await request("story", {
        images,
        audience: "kids",
        childName: childName || undefined,
        language: settings.get("language"),
        quality,
        style,
      });
      const storyContainer = document.createElement("div");
      preview.append(storyContainer);
      renderStorybook(storyContainer, story, images, {
        style,
        narrate: async (text) => {
          stopVoice();
          return await narrate(text, storyContainer) || silentAudio();
        },
      });
      blob = storyDownload(story, images, style);
      filename = "sidekick-storybook.html";
      title = "Your storybook";
    } else {
      setProgress("Writing your video script…");
      const { script, captions } = await request("script", { images, style, quality });
      setProgress("Recording your voiceover…");
      const narrationAudio = await narrate(script);
      setProgress("Rendering video…");
      blob = await makeVideo(files, { narrationAudio, captions, aspect: settings.get("aspect"), style });
      filename = "sidekick-video.webm";
      title = "Your video";
      media = document.createElement("video");
      media.controls = true;
      media.playsInline = true;
    }

    resultUrl = URL.createObjectURL(blob);
    download.href = resultUrl;
    download.download = filename;
    if (media) {
      media.src = resultUrl;
      preview.append(media);
    }
    byId("result-title").textContent = title;
    screen = "result";
    updateScreen();
    byId("result-title").focus();
    speak(kind === "story" ? "Your storybook is ready. Use the read-aloud button to hear it." : `${title} is ready.`);
  } catch (error) {
    stopVoice();
    clearResult();
    screen = "edit";
    notice("build-error", error.message || "Could not make your project. Try again.");
    updateScreen();
    byId("build-error").scrollIntoView({ block: "nearest" });
  }
}

function clearResult() {
  preview.querySelectorAll("audio, video").forEach((media) => media.pause());
  preview.replaceChildren();
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = undefined;
  download.removeAttribute("href");
  notice("narration-error");
}

function startEditing(reset) {
  clearResult();
  selectKind();
  const customInstructions = instructions.value;
  followUp.reset();
  instructions.value = customInstructions;
  renderPalette();
  for (const input of byId("image-style-chips").querySelectorAll("input")) input.checked = input.value === imageStyle;
  updateQualityHint();
  intent.reset();
  if (reset) {
    uploads.length = 0;
    void refreshPalette();
    byId("media-list").replaceChildren();
    notice("upload-error");
  }
  screen = "edit";
  updateScreen();
  byId(reset ? "choose" : "question-title").focus();
  if (!reset && uploads.length) speak(FIRST_QUESTION);
}

byId("choose").addEventListener("click", () => {
  unlockVoice();
  fileInput.click();
});
fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
});
dropZone.addEventListener("dragleave", (event) => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("dragging");
});
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  addFiles(event.dataTransfer.files);
});

function updateQualityHint() {
  const quality = followUp.elements.quality.value;
  notice("quality-hint", {
    detailed: "This can take up to a minute.",
    max: "This can take a couple of minutes.",
  }[quality]);
}

function applyFollowUpAnswer(text) {
  if (kind === "collage") {
    const layout = text.match(/\b(grid|polaroid|mosaic)\b/i)?.[0].toLowerCase();
    if (layout) {
      followUp.elements.layout.value = layout;
      return true;
    }
  }
  if (kind === "video") {
    const format = text.match(/\b(square|wide|reels?)\b/i)?.[0].toLowerCase();
    if (format) {
      followUp.elements.aspect.value = { square: "1:1", wide: "16:9" }[format] || "9:16";
      return true;
    }
  }
  if (kind === "story") {
    const language = {
      english: "English",
      chinese: "中文",
      mandarin: "中文",
      malay: "Melayu",
      melayu: "Melayu",
      tamil: "தமிழ்",
    }[text.toLowerCase()] || text;
    if (Object.hasOwn(SPEECH_LANGUAGES, language)) {
      followUp.elements.language.value = language;
      return true;
    }
  }
  return false;
}

options.forEach((button) => button.addEventListener("click", () => selectKind(button.dataset.kind)));
intent.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = intentText.value.trim();
  if (applyFollowUpAnswer(text)) {
    notice("intent-error");
    followUp.scrollIntoView({ block: "nearest" });
    return;
  }
  const match = text.match(/\b(collage|(?:story\s*)?books?|stor(?:y|ies)|videos?|reels?)\b/i)?.[0].toLowerCase();
  if (!match && kind === "story" && text) {
    followUp.elements.childName.value = text.replace(/^(?:(?:my child[’']s |the )?name is\s+|(?:her|his|their) name is\s+|(?:call (?:her|him|them))\s+)/i, "")
      .replace(/[.!?]$/, "").slice(0, 80);
    notice("intent-error");
    followUp.scrollIntoView({ block: "nearest" });
    return;
  }
  if (!match) {
    notice("intent-error", {
      collage: "Try saying grid, polaroid, or mosaic.",
      video: "Try saying reel, square, or wide.",
      story: "Enter a name or choose a language below.",
    }[kind] || "Tell Sidekick if you want a collage, storybook, or video.");
    return;
  }
  selectKind(match === "collage" ? "collage" : /^(video|reel)/.test(match) ? "video" : "story");
  followUp.scrollIntoView({ block: "nearest" });
});
followUp.addEventListener("change", (event) => {
  if (event.target.name === "quality") updateQualityHint();
});
followUp.addEventListener("submit", (event) => {
  event.preventDefault();
  build(new FormData(followUp));
});
byId("another").addEventListener("click", () => startEditing(false));
byId("reset").addEventListener("click", () => startEditing(true));
preview.addEventListener("play", () => stopVoice(), true);

updateVoiceToggle();
voiceToggle.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  try { localStorage.setItem(VOICE_KEY, voiceEnabled ? "on" : "off"); } catch {}
  updateVoiceToggle();
  if (voiceEnabled) {
    unlockVoice();
    if (screen === "edit" && uploads.length) speak(kind ? `${FOLLOW_UP_QUESTIONS[kind]} ${STYLE_QUESTION}` : FIRST_QUESTION);
  } else {
    stopVoice();
  }
});

if (recognition) {
  mic.hidden = false;
  mic.addEventListener("click", () => {
    if (listening) {
      recognition.stop();
      return;
    }
    stopVoice();
    unlockVoice();
    notice("intent-error");
    recognition.lang = SPEECH_LANGUAGES[followUp.elements.language.value] || "en-SG";
    try {
      recognition.start();
      listening = true;
      mic.setAttribute("aria-pressed", "true");
    } catch {
      notice("intent-error", "The microphone couldn’t start. You can type your answer.");
    }
  });
  recognition.onresult = (event) => {
    listening = false;
    if (screen !== "edit" || !uploads.length) return;
    const answer = event.results[0][0].transcript;
    if (kind) {
      instructions.value = answer.trim().slice(0, 500);
      saveStyle();
      instructions.focus();
      return;
    }
    intentText.value = answer;
    intent.requestSubmit();
  };
  recognition.onerror = ({ error }) => {
    if (error !== "aborted") notice("intent-error", "Sidekick couldn’t hear an answer. Try again or type it.");
  };
  recognition.onend = () => {
    listening = false;
    mic.setAttribute("aria-pressed", "false");
  };
}

function demoFiles() {
  const colors = [["#bbb7db", "#51477d"], ["#e8ad8c", "#9b5654"], ["#9ac9b5", "#355f56"]];
  return Promise.all(colors.map(([sky, hill], index) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d");
    context.fillStyle = sky;
    context.fillRect(0, 0, 640, 480);
    context.fillStyle = "#fff4cc";
    context.beginPath();
    context.arc(135 + index * 155, 150, 52, 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = hill;
    context.beginPath();
    context.moveTo(0, 410);
    context.bezierCurveTo(165, 140 + index * 35, 310, 420, 640, 230);
    context.lineTo(640, 480);
    context.lineTo(0, 480);
    context.fill();
    return new Promise((resolve) => canvas.toBlob((blob) => {
      resolve(new File([blob], `Demo photo ${index + 1}.jpg`, { type: blob.type }));
    }, "image/jpeg", 0.88));
  }));
}

if (new URLSearchParams(location.search).get("demo") === "question") demoFiles().then(addFiles);
