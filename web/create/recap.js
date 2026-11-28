import { isVideoFile } from "./makers/collage.js";
import { paintPhoto } from "./makers/painted.js";
import { renderStorybook } from "./makers/storybook.js";
import { makeVideo } from "./makers/video.js";

const SCRAPBOOK_KEY = "sidekick.scrapbook";
const DRAFT_KEY = "sidekick.recap.draft";
const VOICE_KEYS = { narrator: "sidekick.recap.voice", story: "sidekick.recap.storyVoice" };
const MAX_MOMENTS = 15;
const NARRATION_MODEL = "eleven_v3";
const SCENE_PADDING = 0.9;
const MIN_SCENE = 3;
const TITLE_SECONDS = 3;
const OUTRO_SECONDS = 1.5;
const WORDS_PER_SECOND = 2.3;
const MUSIC_VOLUME = { vlog: 0.14, bedtime: 0.1 };
const CACHE_NAME = "sidekick-recap-v1";

const byId = (id) => document.getElementById(id);
const form = byId("recap-form");
const momentsList = byId("moments");
const params = new URLSearchParams(location.search);

/** @type {{key:string,label:string,caption:string,time:string,poster:string,kind:"photo"|"clip",file?:File,image?:string,conversation?:any[],source:string}[]} */
let moments = [];
const selected = new Set();
let voices = [];
let voicesLoaded;
let menuRole = null;
let draft = null;
let lastRender = null;
let resultUrl;

// ---------- small helpers ----------
function notice(id, message = "") {
  const element = byId(id);
  element.textContent = message;
  element.hidden = !message;
}

function show(screen) {
  for (const id of ["pick", "review", "progress", "result"]) byId(id).hidden = id !== screen;
  window.scrollTo(0, 0);
}

function stripTags(text) {
  return text.replace(/\[[^\]]{1,40}\]/g, "").replace(/\s{2,}/g, " ").replace(/\s+([,.!?…])/g, "$1").trim();
}

function countWords(text) {
  return stripTags(text).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

function today(time) {
  return new Date(time).toDateString() === new Date().toDateString();
}

function dataUrlToBlob(url) {
  const [head, body] = url.split(",");
  const bytes = Uint8Array.from(atob(body), (character) => character.charCodeAt(0));
  return new Blob([bytes], { type: head.slice(5, head.indexOf(";")) });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shrink(source, maxSide = 640, quality = 0.8) {
  const bitmap = await createImageBitmap(source instanceof Blob ? source : dataUrlToBlob(source));
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", quality);
}

// A still from the first 3 seconds of a clip: what the script writer "sees".
async function clipPoster(file) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error(`Could not read ${file.name}.`));
      video.src = url;
    });
    const at = Math.min(1.5, (Number.isFinite(video.duration) ? video.duration : 3) / 2, 3);
    await new Promise((resolve) => {
      video.onseeked = resolve;
      video.currentTime = at;
      setTimeout(resolve, 3000);
    });
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function api(endpoint, body) {
  const response = await fetch(`../api/create/${endpoint}`, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  } : undefined);
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    const error = new Error(details?.error || `Request failed (${response.status}).`);
    error.status = response.status;
    error.code = details?.code;
    throw error;
  }
  return response;
}

// Voice, music, sound and illustration results are cached by their exact request,
// so editing one line and re-rendering only pays for that line.
const memoryCache = new Map();
async function cacheKey(endpoint, body) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint + JSON.stringify(body)));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${location.origin}/__recap-cache/${endpoint}/${hex}`;
}

async function cachedBlob(endpoint, body, stats) {
  const key = await cacheKey(endpoint, body);
  let cache;
  try { cache = await caches.open(CACHE_NAME); } catch {}
  const hit = memoryCache.get(key) ?? await cache?.match(key);
  if (hit) {
    if (stats) stats.cached++;
    const response = hit.clone();
    return { blob: await response.blob(), headers: response.headers };
  }
  const response = await api(endpoint, body);
  memoryCache.set(key, response.clone());
  try { await cache?.put(key, response.clone()); } catch {}
  if (stats) stats.fresh++;
  return { blob: await response.blob(), headers: response.headers };
}

async function audioSeconds(blob) {
  const context = new OfflineAudioContext(1, 1, 44100);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  return buffer.duration;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

// ---------- 1. moments ----------
function loadScrapbook() {
  try {
    const stored = JSON.parse(localStorage.getItem(SCRAPBOOK_KEY));
    if (!Array.isArray(stored)) return [];
    return stored.filter((entry) => typeof entry?.image === "string" && entry.image.startsWith("data:image/jpeg;base64,") &&
      typeof entry.label === "string" && Number.isFinite(Date.parse(entry.time)))
      .map((entry) => ({
        key: `s:${entry.time}:${entry.label}`,
        label: entry.label,
        caption: typeof entry.caption === "string" ? entry.caption : "",
        time: entry.time,
        image: entry.image,
        poster: entry.image,
        conversation: Array.isArray(entry.conversation) ? entry.conversation : undefined,
        kind: "photo",
        source: "scrapbook",
      }));
  } catch {
    return [];
  }
}

function sortMoments() {
  moments.sort((a, b) => a.time.localeCompare(b.time));
}

function renderMoments() {
  momentsList.replaceChildren();
  byId("moments-empty").hidden = moments.length > 0;
  for (const moment of moments) {
    const item = document.createElement("li");
    const image = new Image();
    image.src = moment.poster;
    image.alt = "";
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "pick";
    const on = selected.has(moment.key);
    pick.setAttribute("aria-pressed", String(on));
    pick.setAttribute("aria-label", `${moment.label}${moment.kind === "clip" ? " (clip)" : ""}, ${new Date(moment.time).toLocaleString()}`);
    if (!on) item.dataset.off = "";
    pick.addEventListener("click", () => {
      if (selected.has(moment.key)) selected.delete(moment.key);
      else if (selected.size < MAX_MOMENTS) selected.add(moment.key);
      else notice("pick-error", `Pick up to ${MAX_MOMENTS} moments.`);
      renderMoments();
    });
    const tick = document.createElement("span");
    tick.className = "tick";
    tick.textContent = "✓";
    tick.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "moment-label";
    label.textContent = (moment.kind === "clip" ? "▶ " : "") + moment.label;
    item.append(image, pick, tick, label);
    momentsList.append(item);
  }
  byId("pick-count").textContent = `${selected.size} / ${MAX_MOMENTS}`;
}

function selectToday() {
  selected.clear();
  for (const moment of moments) if (today(moment.time) && selected.size < MAX_MOMENTS) selected.add(moment.key);
  byId("pick-hint").textContent = selected.size
    ? "Today's moments are selected. Tap to add or remove."
    : "Nothing saved today yet. Tap moments to include them.";
  renderMoments();
}

async function addUploads(files) {
  notice("pick-error");
  for (const file of files) {
    if (moments.length >= 40) break;
    const clip = isVideoFile(file);
    if (!clip && !/^image\/(jpeg|png)$/.test(file.type)) continue;
    try {
      const poster = clip ? await clipPoster(file) : await shrink(file, 1280, 0.86);
      const name = file.name.replace(/\.[^.]+$/, "");
      const moment = {
        key: `u:${file.name}:${file.size}:${file.lastModified}`,
        label: name,
        caption: "",
        time: new Date(file.lastModified || Date.now()).toISOString(),
        poster,
        file,
        kind: clip ? "clip" : "photo",
        source: "upload",
      };
      if (moments.some((existing) => existing.key === moment.key)) continue;
      moments.push(moment);
      if (selected.size < MAX_MOMENTS) selected.add(moment.key);
    } catch (error) {
      notice("pick-error", error.message);
    }
  }
  sortMoments();
  renderMoments();
}

// ---------- voices ----------
function storedVoice(role) {
  try { return JSON.parse(localStorage.getItem(VOICE_KEYS[role])); } catch { return null; }
}

function setVoice(role, voice) {
  try {
    if (voice) localStorage.setItem(VOICE_KEYS[role], JSON.stringify({ id: voice.id, name: voice.name }));
    else localStorage.removeItem(VOICE_KEYS[role]);
  } catch {}
  renderVoicePills();
}

function narratorFor(mode) {
  const narrator = storedVoice("narrator");
  if (mode !== "bedtime") return narrator;
  return storedVoice("story") ?? narrator;
}

function renderVoicePills() {
  for (const control of document.querySelectorAll(".recap-voice")) {
    const voice = storedVoice(control.dataset.role);
    control.querySelector(".voice-picked").textContent = voice?.name ??
      (control.dataset.role === "story" ? "Same as narrator" : "Choose a voice");
  }
}

async function loadVoices() {
  try {
    const { voices: list } = await (await api("voices")).json();
    voices = list;
    // ?voice=<id> lets a test force a specific (even bad) voice id.
    const forced = params.get("voice");
    if (forced) setVoice("narrator", { id: forced, name: voices.find((voice) => voice.id === forced)?.name ?? `Voice ${forced}` });
    const narrator = storedVoice("narrator");
    if (!narrator) {
      // Default to the user's own cloned voice when there is exactly one obvious choice.
      const mine = voices.filter((voice) => voice.mine);
      if (mine.length) setVoice("narrator", mine[0]);
    } else if (!forced && !voices.some((voice) => voice.id === narrator.id)) {
      notice("pick-error", `Your saved voice “${narrator.name}” isn't in your ElevenLabs account any more. Choose another voice.`);
    }
  } catch (error) {
    notice("pick-error", `Couldn't load your ElevenLabs voices. ${error.message}`);
  }
  renderVoicePills();
}

let previewAudio;
function renderVoiceMenu() {
  const container = byId("voice-options");
  const query = byId("voice-search").value.trim().toLowerCase();
  const current = storedVoice(menuRole);
  container.replaceChildren();
  const groups = [["Your voices", voices.filter((voice) => voice.mine)], ["ElevenLabs voices", voices.filter((voice) => !voice.mine)]];
  if (menuRole === "story") {
    const same = document.createElement("div");
    same.className = "voice-option";
    const choose = document.createElement("button");
    choose.type = "button";
    choose.className = "choose";
    choose.textContent = "Same as narrator";
    choose.setAttribute("aria-pressed", String(!current));
    choose.addEventListener("click", () => { setVoice("story", null); closeMenu(); });
    same.append(choose);
    container.append(same);
  }
  for (const [title, list] of groups) {
    const shown = list.filter((voice) => voice.name.toLowerCase().includes(query));
    if (!shown.length) continue;
    const heading = document.createElement("p");
    heading.className = "voice-group";
    heading.textContent = title;
    container.append(heading);
    for (const voice of shown) {
      const row = document.createElement("div");
      row.className = "voice-option";
      const choose = document.createElement("button");
      choose.type = "button";
      choose.className = "choose";
      choose.textContent = voice.name;
      choose.setAttribute("aria-pressed", String(current?.id === voice.id));
      choose.addEventListener("click", () => { setVoice(menuRole, voice); closeMenu(); });
      row.append(choose);
      if (voice.previewUrl) {
        const preview = document.createElement("button");
        preview.type = "button";
        preview.className = "preview";
        preview.textContent = "▶";
        preview.setAttribute("aria-label", `Preview ${voice.name}`);
        preview.addEventListener("click", () => {
          previewAudio?.pause();
          previewAudio = new Audio(voice.previewUrl);
          previewAudio.play().catch(() => {});
        });
        row.append(preview);
      }
      container.append(row);
    }
  }
  if (!container.children.length) {
    const empty = document.createElement("p");
    empty.className = "voice-group";
    empty.textContent = voices.length ? "No matching voices" : "No voices loaded";
    container.append(empty);
  }
}

function openMenu(role, pill) {
  menuRole = role;
  const menu = byId("voice-menu");
  menu.hidden = false;
  for (const other of document.querySelectorAll(".recap-voice .voice-pill")) other.setAttribute("aria-expanded", String(other === pill));
  byId("voice-search").value = "";
  renderVoiceMenu();
  byId("voice-search").focus();
}

function closeMenu() {
  byId("voice-menu").hidden = true;
  previewAudio?.pause();
  for (const pill of document.querySelectorAll(".recap-voice .voice-pill")) pill.setAttribute("aria-expanded", "false");
  menuRole = null;
}

// ---------- 2. script ----------
function formSettings() {
  const data = new FormData(form);
  const age = Number.parseInt(data.get("kidAge"), 10);
  return {
    prompt: String(data.get("prompt")).trim(),
    mode: data.get("mode"),
    aspect: data.get("aspect"),
    quality: data.get("quality"),
    kidName: String(data.get("kidName") || "").trim() || undefined,
    kidAge: Number.isInteger(age) && age > 0 && age < 15 ? age : undefined,
  };
}

function chosenMoments() {
  return moments.filter((moment) => selected.has(moment.key));
}

async function writeScript() {
  notice("pick-error");
  const settings = formSettings();
  const picked = chosenMoments();
  if (!picked.length) return notice("pick-error", "Pick at least one moment.");
  if (!settings.prompt) return notice("pick-error", "Tell Sidekick what the recap should be.");
  if (!narratorFor(settings.mode)) return notice("pick-error", "Choose a narration voice first.");
  if (settings.mode === "bedtime" && !settings.kidName) return notice("pick-error", "Add the child's name for the bedtime story.");

  show("progress");
  setProgress(`Writing a script for ${picked.length} moment${picked.length === 1 ? "" : "s"}…`);
  try {
    const thumbs = await Promise.all(picked.map((moment) => shrink(moment.poster, 640, 0.8)));
    const script = await (await api("recap-script", {
      prompt: settings.prompt,
      mode: settings.mode,
      quality: settings.quality,
      kidName: settings.mode === "bedtime" ? settings.kidName : undefined,
      kidAge: settings.mode === "bedtime" ? settings.kidAge : undefined,
      moments: picked.map((moment, index) => ({
        image: thumbs[index],
        kind: moment.kind,
        label: moment.label.slice(0, 400) || undefined,
        caption: moment.caption.slice(0, 400) || undefined,
        conversation: moment.conversation?.slice(-6).map((turn) => ({ role: String(turn.role ?? ""), text: String(turn.text ?? "").slice(0, 400) }))
          .filter((turn) => turn.text),
      })),
    })).json();
    draft = {
      ...settings,
      title: script.title,
      closing: script.closing_line,
      music: script.music_prompt,
      words: script.words,
      budget: script.budget,
      shortened: script.shortened,
      scenes: script.scenes.map((scene) => ({
        moment: picked[scene.media_index].key,
        narration: scene.narration,
        sfx: scene.sfx_prompt,
      })),
    };
    saveDraft();
    showReview();
  } catch (error) {
    show("pick");
    notice("pick-error", `Couldn't write the script. ${error.message}`);
  }
}

function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch {}
}

function momentByKey(key) {
  return moments.find((moment) => moment.key === key);
}

function estimateSeconds() {
  const narrated = draft.scenes.reduce((total, scene, index) => {
    const text = scene.narration + (index === draft.scenes.length - 1 ? ` ${draft.closing}` : "");
    return total + Math.max(MIN_SCENE, countWords(text) / WORDS_PER_SECOND + SCENE_PADDING);
  }, 0);
  return TITLE_SECONDS + narrated + OUTRO_SECONDS;
}

function updateLength() {
  const words = draft.scenes.reduce((total, scene) => total + countWords(scene.narration), countWords(draft.closing));
  const seconds = Math.round(estimateSeconds());
  const shortened = draft.shortened === "trimmed" ? " · trimmed to fit" : draft.shortened ? " · shortened to fit" : "";
  byId("length-line").textContent = `${words} words · about ${seconds} s${shortened}` +
    (seconds > 60 ? " — over a minute; shorten a line or two." : "");
}

function showReview() {
  const voice = narratorFor(draft.mode);
  byId("voice-line").replaceChildren("Narrated by ", Object.assign(document.createElement("strong"), { textContent: voice?.name ?? "no voice chosen" }),
    draft.mode === "bedtime" ? ` · Bedtime story for ${draft.kidName}${draft.kidAge ? `, ${draft.kidAge}` : ""}` : " · Vlog");
  byId("script-title").value = draft.title;
  byId("closing-line").value = draft.closing;
  byId("music-prompt").value = draft.music;
  const list = byId("scenes");
  list.replaceChildren();
  draft.scenes.forEach((scene, index) => {
    const moment = momentByKey(scene.moment);
    const item = document.createElement("li");
    item.className = "scene";
    const image = new Image();
    image.src = moment?.poster ?? "";
    image.alt = moment?.label ?? "";
    const body = document.createElement("div");
    const meta = document.createElement("p");
    meta.className = "scene-meta";
    meta.textContent = `${index + 1}. ${moment?.label ?? "Missing moment"}${moment?.kind === "clip" ? " · clip" : ""}`;
    const text = document.createElement("textarea");
    text.rows = 3;
    text.maxLength = 400;
    text.value = scene.narration;
    text.setAttribute("aria-label", `Narration for scene ${index + 1}`);
    text.addEventListener("input", () => {
      scene.narration = text.value;
      saveDraft();
      updateLength();
    });
    body.append(meta, text);
    const moves = document.createElement("div");
    moves.className = "moves";
    for (const [label, delta] of [["↑", -1], ["↓", 1]]) {
      const move = document.createElement("button");
      move.type = "button";
      move.textContent = label;
      move.setAttribute("aria-label", `Move scene ${index + 1} ${delta < 0 ? "up" : "down"}`);
      move.disabled = !draft.scenes[index + delta];
      move.addEventListener("click", () => {
        const [moved] = draft.scenes.splice(index, 1);
        draft.scenes.splice(index + delta, 0, moved);
        saveDraft();
        showReview();
      });
      moves.append(move);
    }
    item.append(image, body, moves);
    list.append(item);
  });
  updateLength();
  notice("review-error");
  show("review");
  byId("review-title").focus();
}

// ---------- 3. render ----------
function setProgress(message, value) {
  byId("progress-text").textContent = message;
  const bar = byId("progress-bar");
  if (value === undefined) bar.removeAttribute("value");
  else bar.value = value;
}

async function render() {
  draft.title = byId("script-title").value.trim() || draft.title;
  draft.closing = byId("closing-line").value.trim();
  draft.music = byId("music-prompt").value.trim();
  saveDraft();
  const missing = draft.scenes.find((scene) => !momentByKey(scene.moment));
  if (missing) return notice("review-error", "Some moments in this script aren't available any more (uploaded clips aren't kept after a reload). Change moments and write a new script.");
  const voice = narratorFor(draft.mode);
  if (!voice) return notice("review-error", "Choose a narration voice first.");

  const notes = [];
  const mode = draft.mode;
  show("progress");
  try {
    // Narration: one request per scene so each scene's audio sets its own length.
    const stats = { cached: 0, fresh: 0 };
    let done = 0;
    setProgress(`Recording narration in ${voice.name}'s voice…`, 0);
    const narration = await pool(draft.scenes, 4, async (scene, index) => {
      const last = index === draft.scenes.length - 1;
      const text = (scene.narration.trim() + (last && draft.closing ? ` ${draft.closing}` : "")).trim();
      const { blob, headers } = await cachedBlob("narrate", { text, voiceId: voice.id, model: NARRATION_MODEL, strictVoice: true }, stats);
      setProgress(`Recording narration in ${voice.name}'s voice… ${++done}/${draft.scenes.length}`, done / draft.scenes.length * 0.3);
      return { text, blob, model: headers.get("X-Narration-Model"), seconds: await audioSeconds(blob) };
    });
    if (narration.some((part) => part.model === "eleven_multilingual_v2")) {
      notes.push(["Eleven v3 wasn't available for some lines, so they were read with Multilingual v2.", ""]);
    }
    const durations = narration.map((part) => Math.max(MIN_SCENE, part.seconds + SCENE_PADDING));
    const total = TITLE_SECONDS + durations.reduce((sum, value) => sum + value, 0) + OUTRO_SECONDS;

    // Music and sound effects never block the video.
    setProgress("Adding music, sounds and the look…", 0.32);
    const musicJob = draft.music
      ? cachedBlob("music", { prompt: draft.music.slice(0, 400), seconds: Math.min(120, Math.max(10, Math.ceil(total))) })
        .then(({ blob }) => blob).catch((error) => { notes.push([`Music skipped: ${error.message}`, "warn"]); return null; })
      : Promise.resolve(null);
    let sfxFailed = 0;
    const sfxJob = pool(draft.scenes, 3, (scene, index) => scene.sfx?.trim()
      ? cachedBlob("sfx", { prompt: scene.sfx.trim().slice(0, 200), seconds: Math.min(22, Math.max(0.5, Math.round(durations[index]))) })
        .then(({ blob }) => blob).catch(() => { sfxFailed++; return null; })
      : null);

    // Look: real media for vlogs, picture-book pages for bedtime.
    const scenesMoments = draft.scenes.map((scene) => momentByKey(scene.moment));
    let files;
    let pages;
    if (mode === "bedtime") {
      pages = await bedtimePages(scenesMoments, notes);
      files = pages.map((url, index) => new File([dataUrlToBlob(url)], `page-${index + 1}.jpg`, { type: "image/jpeg" }));
    } else {
      files = scenesMoments.map((moment) => moment.file ?? new File([dataUrlToBlob(moment.image)], `${moment.label}.jpg`, { type: "image/jpeg" }));
    }
    const [music, sfx] = await Promise.all([musicJob, sfxJob]);
    if (sfxFailed) notes.push([`Sound effects skipped for ${sfxFailed} scene${sfxFailed === 1 ? "" : "s"}.`, "warn"]);

    setProgress("Rendering your video…", 0.4);
    const blob = await makeVideo(files, {
      aspect: draft.aspect,
      resolution: 720,
      title: draft.title,
      theme: mode,
      captions: narration.map((part) => stripTags(part.text)),
      scenes: durations.map((duration, index) => ({ duration, narration: narration[index].blob, sfx: sfx[index] })),
      music,
      musicVolume: MUSIC_VOLUME[mode],
      onProgress: (value) => setProgress(`Rendering your video… ${Math.round(value * total)} / ${Math.round(total)} s`, 0.4 + value * 0.6),
    });
    if (stats.cached) notes.unshift([`Reused ${stats.cached} cached narration${stats.cached === 1 ? "" : "s"}; recorded ${stats.fresh} new.`, ""]);
    lastRender = { blob, total, narration, pages, voice, mode };
    showResult(notes);
  } catch (error) {
    show("review");
    const message = error.code === "voice_not_found"
      ? `${error.message}`
      : `Couldn't finish the video. ${error.message} Your script and moments are kept — try Render again.`;
    notice("review-error", message);
  }
}

async function bedtimePages(scenesMoments, notes) {
  const stills = scenesMoments.map((moment) => moment.poster);
  const pages = new Array(stills.length);
  let paidPlanRequired = false;
  // Page 1 first; it becomes the style reference so characters stay consistent.
  try {
    const first = await cachedBlob("illustrate", { image: await shrink(stills[0], 1280, 0.86), text: draft.scenes[0].narration });
    pages[0] = await blobToDataUrl(first.blob);
    const styleRef = await shrink(pages[0], 1024, 0.86);
    await pool(stills.slice(1), 2, async (still, offset) => {
      const index = offset + 1;
      try {
        const page = await cachedBlob("illustrate", { image: await shrink(still, 1280, 0.86), text: draft.scenes[index].narration, styleRef });
        pages[index] = await blobToDataUrl(page.blob);
      } catch {}
    });
  } catch (error) {
    paidPlanRequired = error.status === 402 || error.code === "paid_plan_required";
    if (!paidPlanRequired) notes.push([`Illustrations unavailable (${error.message}), so the photos were painted instead.`, "warn"]);
  }
  if (paidPlanRequired) {
    notes.push(["Drawn picture-book illustrations need an ElevenLabs Pro plan, so Sidekick painted your photos instead.", "warn"]);
  }
  let painted = 0;
  for (const [index, still] of stills.entries()) {
    if (pages[index]) continue;
    setProgress(`Painting page ${index + 1} of ${stills.length}…`, 0.32 + (index / stills.length) * 0.08);
    pages[index] = await blobToDataUrl(await paintPhoto(dataUrlToBlob(still)));
    painted++;
  }
  if (painted && !paidPlanRequired && painted < stills.length) notes.push([`${painted} page${painted === 1 ? " was" : "s were"} painted because illustration failed.`, "warn"]);
  return pages;
}

// ---------- 4. result ----------
function showResult(notes) {
  const { blob, total, voice, mode, narration, pages } = lastRender;
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.controls = true;
  video.playsInline = true;
  video.src = resultUrl;
  byId("result-preview").replaceChildren(video);
  const download = byId("download");
  download.href = resultUrl;
  download.download = `sidekick-recap-${mode}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
  byId("result-title").textContent = draft.title;
  byId("result-voice").textContent = `${Math.round(total)} s · narrated by ${voice.name}`;
  const list = byId("notes");
  list.replaceChildren(...notes.map(([text, kind]) => Object.assign(document.createElement("li"), { textContent: text, className: kind })));
  notice("library-status");

  const book = byId("storybook");
  book.hidden = mode !== "bedtime";
  if (mode === "bedtime") {
    const audioByText = new Map(narration.map((part) => [stripTags(part.text), part.blob]));
    renderStorybook(book, {
      title: draft.title,
      pages: narration.map((part, index) => ({ imageIndex: index, text: stripTags(part.text) })),
    }, pages, {
      narrate: async (text) => audioByText.get(text) ??
        (await cachedBlob("narrate", { text, voiceId: voice.id, model: NARRATION_MODEL, strictVoice: true })).blob,
    });
    for (const button of book.querySelectorAll("button")) {
      if (button.textContent === "🔊 Read to me") button.textContent = "▶ Read to me";
    }
  } else {
    book.replaceChildren();
  }
  show("result");
  byId("result-title").focus();
}

async function saveToLibrary() {
  if (!lastRender) return;
  if (!confirm("The Sidekick Library is public: anyone with the link can watch this recap. Save it there?")) return;
  notice("library-status", "Saving to the Library…");
  try {
    const first = momentByKey(draft.scenes[0].moment);
    const poster = await shrink(lastRender.pages?.[0] ?? first.poster, 960, 0.82);
    const response = await fetch("/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: poster, kind: "recap", source: "phone", label: draft.title, caption: draft.scenes.map((scene) => stripTags(scene.narration)).join(" ").slice(0, 400) }),
    });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || `HTTP ${response.status}`);
    const { id } = await response.json();
    const upload = await fetch(`/library/${id}/video`, {
      method: "PUT",
      headers: { "Content-Type": lastRender.blob.type.split(";")[0] || "video/webm" },
      body: lastRender.blob,
    });
    if (!upload.ok) throw new Error((await upload.json().catch(() => null))?.error || `HTTP ${upload.status}`);
    notice("library-status", "Saved to the Library.");
  } catch (error) {
    notice("library-status", `Couldn't save to the Library. ${error.message}`);
  }
}

// ---------- wiring ----------
form.addEventListener("change", (event) => {
  if (event.target.name !== "mode") return;
  const bedtime = form.elements.mode.value === "bedtime";
  byId("kid-settings").hidden = !bedtime;
  document.querySelector('.recap-voice[data-role="story"]').hidden = !bedtime;
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  void writeScript();
});
for (const control of document.querySelectorAll(".recap-voice")) {
  const pill = control.querySelector(".voice-pill");
  pill.addEventListener("click", async () => {
    if (menuRole === control.dataset.role) return closeMenu();
    await voicesLoaded;
    openMenu(control.dataset.role, pill);
  });
}
byId("voice-search").addEventListener("input", renderVoiceMenu);
document.addEventListener("pointerdown", (event) => {
  if (menuRole && !byId("voice-menu").contains(event.target) && !event.target.closest(".recap-voice")) closeMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuRole) closeMenu();
});
byId("add-clips").addEventListener("click", () => byId("clip-input").click());
byId("clip-input").addEventListener("change", (event) => {
  void addUploads([...event.target.files]);
  event.target.value = "";
});
byId("select-today").addEventListener("click", selectToday);
byId("select-none").addEventListener("click", () => { selected.clear(); renderMoments(); });
byId("closing-line").addEventListener("input", (event) => { draft.closing = event.target.value; saveDraft(); updateLength(); });
byId("script-title").addEventListener("input", (event) => { draft.title = event.target.value; saveDraft(); });
byId("music-prompt").addEventListener("input", (event) => { draft.music = event.target.value; saveDraft(); });
byId("render").addEventListener("click", () => void render());
byId("regenerate").addEventListener("click", () => {
  selected.clear();
  for (const scene of draft.scenes) selected.add(scene.moment);
  void writeScript();
});
byId("back-to-pick").addEventListener("click", () => { renderMoments(); show("pick"); });
byId("edit-again").addEventListener("click", showReview);
byId("start-over").addEventListener("click", () => {
  draft = null;
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
  selectToday();
  show("pick");
});
byId("save-library").addEventListener("click", () => void saveToLibrary());

function restoreSettings(source) {
  if (source.prompt) form.elements.prompt.value = source.prompt;
  if (source.mode === "bedtime" || source.mode === "vlog") form.elements.mode.value = source.mode;
  if (source.aspect) form.elements.aspect.value = source.aspect;
  if (source.kidName) form.elements.kidName.value = source.kidName;
  if (source.kidAge) form.elements.kidAge.value = source.kidAge;
  form.dispatchEvent(new Event("change"));
  const bedtime = form.elements.mode.value === "bedtime";
  byId("kid-settings").hidden = !bedtime;
  document.querySelector('.recap-voice[data-role="story"]').hidden = !bedtime;
}

moments = loadScrapbook();
sortMoments();
selectToday();
voicesLoaded = loadVoices();

// Opened by the live assistant's make_recap tool: prefill, write the script, stop at review.
if (params.has("prompt")) {
  restoreSettings({
    prompt: params.get("prompt").slice(0, 500),
    mode: params.get("mode"),
    kidName: params.get("kid")?.slice(0, 40),
    kidAge: Number.parseInt(params.get("age"), 10) || undefined,
  });
  if (params.get("auto") === "1") voicesLoaded.then(() => writeScript());
} else {
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch {}
  if (draft?.scenes?.length && draft.scenes.every((scene) => momentByKey(scene.moment))) {
    restoreSettings(draft);
    selected.clear();
    for (const scene of draft.scenes) selected.add(scene.moment);
    renderMoments();
    voicesLoaded.then(showReview);
  } else {
    draft = null;
  }
}
