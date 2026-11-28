import { makeCollage } from "./makers/collage.js";
import { renderStorybook } from "./makers/storybook.js";
import { makeVideo } from "./makers/video.js";

const MAX_FILES = 20;
const byId = (id) => document.getElementById(id);
const options = [...document.querySelectorAll("[data-kind]")];
const dropZone = byId("drop-zone");
const fileInput = byId("files");
const followUp = byId("follow-up");
const preview = byId("result-preview");
const download = byId("download");
const uploads = [];
let kind;
let screen = "edit";
let resultUrl;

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

function selectKind(value) {
  kind = value;
  options.forEach((button) => {
    const selected = button.dataset.kind === kind;
    button.setAttribute("aria-pressed", selected);
    byId(`${button.dataset.kind}-settings`).hidden = !selected;
  });
  followUp.hidden = !kind;
  notice("intent-error");
  notice("build-error");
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
    return canvas.toDataURL("image/jpeg", 0.78);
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
    const item = { file, poster: makePreview(file).then((src) => {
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
}

async function request(endpoint, body, blob = false) {
  const response = await fetch(`../api/create/${endpoint}`, body && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    throw new Error(details?.error || `Request failed (${response.status}).`);
  }
  return blob ? response.blob() : response.json();
}

function setProgress(message) {
  byId("progress-text").textContent = message;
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

function storyDownload(story, images) {
  const doc = document.implementation.createHTMLDocument(story.title);
  doc.documentElement.lang = "en";
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  const style = doc.createElement("style");
  style.textContent = "body{max-width:38rem;margin:auto;padding:1rem;font:1.125rem/1.6 system-ui}img{display:block;max-width:100%;max-height:65vh;border-radius:.6rem} section{margin:2rem 0}";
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
  screen = "build";
  setProgress("Preparing your photos and videos…");
  updateScreen();
  window.scrollTo(0, 0);

  try {
    let blob, filename, title, media;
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
      blob = await makeCollage(collageFiles, { layout: settings.get("layout") });
      filename = "sidekick-collage.png";
      title = "Your collage";
      media = new Image();
      media.alt = "Your photos arranged as a collage";
    } else if (kind === "story") {
      setProgress("Writing the story…");
      const childName = settings.get("childName").trim();
      const story = await request("story", {
        images,
        audience: "kids",
        childName: childName || undefined,
        language: settings.get("language"),
      });
      const storyContainer = document.createElement("div");
      preview.append(storyContainer);
      renderStorybook(storyContainer, story, images, {
        narrate: async (text) => await narrate(text, storyContainer) || silentAudio(),
      });
      blob = storyDownload(story, images);
      filename = "sidekick-storybook.html";
      title = "Your storybook";
    } else {
      setProgress("Writing your video script…");
      const { script, captions } = await request("script", { images, style: "social" });
      setProgress("Recording narration with ElevenLabs…");
      const narrationAudio = await narrate(script);
      setProgress("Rendering video…");
      blob = await makeVideo(files, { narrationAudio, captions, aspect: settings.get("aspect") });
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
  } catch (error) {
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
  followUp.reset();
  byId("intent").reset();
  if (reset) {
    uploads.length = 0;
    byId("media-list").replaceChildren();
    notice("upload-error");
  }
  screen = "edit";
  updateScreen();
  byId(reset ? "choose" : "question-title").focus();
}

byId("choose").addEventListener("click", () => fileInput.click());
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

options.forEach((button) => button.addEventListener("click", () => selectKind(button.dataset.kind)));
byId("intent").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = byId("intent-text").value;
  const match = text.match(/\b(collage|(?:story\s*)?books?|stor(?:y|ies)|videos?|reels?)\b/i)?.[0].toLowerCase();
  if (!match) {
    notice("intent-error", "Tell Sidekick if you want a collage, storybook, or video.");
    return;
  }
  selectKind(match === "collage" ? "collage" : /^(video|reel)/.test(match) ? "video" : "story");
  followUp.scrollIntoView({ block: "nearest" });
});
followUp.addEventListener("submit", (event) => {
  event.preventDefault();
  build(new FormData(followUp));
});
byId("another").addEventListener("click", () => startEditing(false));
byId("reset").addEventListener("click", () => startEditing(true));

request("status").then(({ elevenlabs }) => {
  if (!elevenlabs) notice("service-notice", "Add ELEVENLABS_API_KEY on the server to enable narration");
}).catch(() => {});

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
