import { setupLibrary, uploadLibraryImage } from "./library.js";

const API = {
  session: "session",
  weather: "weather",
  frame: "frame.jpg",
  calls: "https://api.openai.com/v1/realtime/calls",
  channel: "oai-events",
};
const EVENT = {
  error: "error",
  sessionCreated: "session.created",
  speechStarted: "input_audio_buffer.speech_started",
  speechStopped: "input_audio_buffer.speech_stopped",
  userDelta: "conversation.item.input_audio_transcription.delta",
  userDone: "conversation.item.input_audio_transcription.completed",
  userFailed: "conversation.item.input_audio_transcription.failed",
  assistantDelta: "response.output_audio_transcript.delta",
  assistantDone: "response.output_audio_transcript.done",
  playbackStarted: "output_audio_buffer.started",
  playbackStopped: "output_audio_buffer.stopped",
  playbackCleared: "output_audio_buffer.cleared",
  responseCreated: "response.created",
  responseDone: "response.done",
  createItem: "conversation.item.create",
  createResponse: "response.create",
};
const ITEM = {
  message: "message",
  image: "input_image",
  text: "input_text",
  toolCall: "function_call",
  toolOutput: "function_call_output",
};
const FRAME_INTERVAL_MS = 1_500;
const POLL_INTERVAL_MS = 1_000;
const FRAME_WIDTH = 640;
const BRAND = document.title.split(" · ")[0];
const SCRAPBOOK_KEY = "sidekick.scrapbook";
const HISTORY_KEY = "sidekick.history";
const CAMERA_ID_KEY = "sidekick.cameraId";
const FACING_KEY = "sidekick.facing";
const SINK_KEY = "sidekick.sinkId";
const VOICES = {
  marin: "Marin (warm)", cedar: "Cedar (deep)", alloy: "Alloy", ash: "Ash", ballad: "Ballad",
  coral: "Coral", echo: "Echo", sage: "Sage", shimmer: "Shimmer", verse: "Verse",
};
const LANGUAGES = { auto: "Auto", English: "English", "中文": "中文", "Bahasa Melayu": "Bahasa Melayu", "தமிழ்": "தமிழ்" };
const TIERS = { Fast: "gpt-realtime-2.1-mini", Best: "gpt-realtime-2.1" };
const MAX_MEMORIES = 20;
const MAX_SESSIONS = 30;
const JPEG_PREFIX = "data:image/jpeg;base64,";
const LIBRARY_JPEG_LENGTH = JPEG_PREFIX.length + Math.floor(1_000_000 / 3) * 4;
const GREETING = 'Say only one short greeting asking what the user would like to show you. In English, say "What would you like to show me?"';

const callButton = document.querySelector("#call");
const lookButton = document.querySelector("#look");
const composer = document.querySelector("#composer");
const message = document.querySelector("#message");
const chat = document.querySelector("#chat");
const library = document.querySelector("#library");
const suggestions = document.querySelector("#suggestions");
const status = document.querySelector("#status");
const video = document.querySelector("#phone-camera");
const image = document.querySelector("#xiao-camera");
const demoCamera = document.querySelector("#demo-camera");
const demo = new URLSearchParams(location.search).get("demo") === "1";
const cameraStart = document.querySelector("#camera-start");
const cameraMessage = document.querySelector("#camera-message");
const cameraInputs = document.querySelectorAll('input[name="camera"]');
const cameraDevice = document.querySelector("#camera-device");
const viewfinder = document.querySelector("#viewfinder");
const flipCamera = document.querySelector("#flip-camera");
const shutterFlash = document.querySelector("#shutter-flash");
const sentFrame = document.querySelector("#sent-frame");
const sentFrameImage = document.querySelector("#sent-frame-image");
const speaker = document.querySelector("#speaker");
const audioUnlock = document.querySelector("#audio-unlock");
const soundOutput = document.querySelector("#sound-output");
const soundPicker = document.querySelector("#sound-picker");
const transcript = document.querySelector("#transcript");
const transcriptPanel = document.querySelector("#transcript-panel");
const fullChat = document.querySelector("#full-chat");
const chatSheet = document.querySelector("#chat-sheet");
const chatSheetScroll = document.querySelector("#chat-sheet-scroll");
const sidebar = document.querySelector("#sidebar");
const openSidebar = document.querySelector("#open-sidebar");
const closeSidebar = document.querySelector("#close-sidebar");
const libraryMenu = document.querySelector("#library-menu");
const voiceControl = document.querySelector("#voice-control");
const voicePill = document.querySelector("#voice-pill");
const voiceMenu = document.querySelector("#voice-menu");
const voiceSearch = document.querySelector("#voice-search");
const voiceName = document.querySelector("#voice-name");
const voiceTier = document.querySelector("#voice-tier");
const voiceBackdrop = voiceControl.querySelector(".voice-backdrop");
const voiceOptions = document.querySelector("#voice-options");
const voiceHint = document.querySelector("#voice-hint");
const backdrop = document.querySelector("#backdrop");
const newChat = document.querySelector("#new-chat");
const historyList = document.querySelector("#history");
const historyEmpty = document.querySelector("#history-empty");
const scrapbook = document.querySelector("#memories");
const scrapbookEmpty = document.querySelector("#scrapbook-empty");
const canvas = document.createElement("canvas");
const context = canvas.getContext("2d");
const mobileCamera = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent));
const desktop = matchMedia("(min-width: 960px)");
const voiceSheet = matchMedia("(max-width: 699px)");
const hasSoundPicker = typeof speaker.setSinkId === "function" && Boolean(navigator.mediaDevices);

let currentCall = null;
let camera = null;
let phonePreviewRequested = false;
let cameraAccessGranted = false;
let cameraDeviceId = "";
let preferredFacing = "";
let preferredSink = "";
let sentFrameTimer;
try {
  cameraDeviceId = localStorage.getItem(CAMERA_ID_KEY) || "";
  const facing = localStorage.getItem(FACING_KEY);
  if (facing === "user" || facing === "environment") preferredFacing = facing;
  preferredSink = localStorage.getItem(SINK_KEY) || "";
} catch {}
let memories = loadMemories();
let sessions = loadHistory();
// Backfill memories saved before sync existed (the server ignores duplicates).
for (const memory of [...memories].reverse()) void syncMemory(memory);

document.querySelector("#wordmark").textContent = BRAND;
document.querySelector("#chat-wordmark").textContent = BRAND;
message.placeholder = "Ask " + BRAND;

function setupVoiceOptions(container, preference, options, fallback, display = (value) => options[value]) {
  const key = "sidekick." + preference;
  let selected = fallback;
  try {
    const saved = localStorage.getItem(key);
    if (Object.hasOwn(options, saved)) selected = saved;
  } catch {}
  for (const value of Object.keys(options)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = display(value);
    button.setAttribute("aria-pressed", String(value === selected));
    button.addEventListener("click", () => {
      container.querySelector("[aria-pressed=true]").setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      selected = value;
      try { localStorage.setItem(key, value); } catch {}
      renderVoicePill();
    });
    container.append(button);
  }
  return () => selected;
}

const selectedVoice = setupVoiceOptions(voiceOptions, "voice", VOICES, "marin");
const selectedLanguage = setupVoiceOptions(document.querySelector("#language-options"), "language", LANGUAGES, "auto");
const selectedTier = setupVoiceOptions(document.querySelector("#tier-options"), "tier", TIERS, "Fast", (tier) => tier);
renderVoicePill();

function renderVoicePill() {
  voiceName.textContent = VOICES[selectedVoice()].split(" ")[0];
  voiceTier.textContent = "· " + selectedTier();
}

function toggleVoiceMenu(open, restoreFocus = true) {
  if (open === !voiceMenu.hidden) return;
  voiceMenu.hidden = voiceBackdrop.hidden = !open;
  voicePill.setAttribute("aria-expanded", String(open));
  if (open) (voiceSheet.matches ? voiceMenu : voiceSearch).focus();
  else if (restoreFocus) voicePill.focus();
}

voicePill.addEventListener("click", () => toggleVoiceMenu(voiceMenu.hidden));
voiceSearch.addEventListener("input", () => {
  const query = voiceSearch.value.trim().toLowerCase();
  for (const button of voiceOptions.children) button.hidden = !button.textContent.toLowerCase().includes(query);
});
voiceSearch.addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.preventDefault();
});
document.addEventListener("pointerdown", (event) => {
  if (event.target === voiceBackdrop || !voiceControl.contains(event.target)) toggleVoiceMenu(false, false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !voiceMenu.hidden) toggleVoiceMenu(false);
});

function setStatus(message, state = "live") {
  status.textContent = message;
  status.dataset.state = state;
}

function playSpeaker(call) {
  speaker.play().then(() => {
    if (currentCall === call) audioUnlock.hidden = true;
  }, (error) => {
    if (currentCall === call && error.name !== "AbortError") audioUnlock.hidden = false;
  });
}

async function refreshSoundOutputs() {
  if (!hasSoundPicker || soundPicker.disabled) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (soundPicker.disabled) return;
    const outputs = devices.filter(({ kind, deviceId }) => kind === "audiooutput" && deviceId && deviceId !== "default");
    soundPicker.replaceChildren(new Option("System default", ""), ...outputs.map(
      ({ deviceId, label }, index) => new Option(label || "Output " + (index + 1), deviceId)
    ));
    soundOutput.hidden = false;
    soundPicker.value = outputs.some(({ deviceId }) => deviceId === speaker.sinkId) ? speaker.sinkId : "";
    if (preferredSink !== speaker.sinkId && outputs.some(({ deviceId }) => deviceId === preferredSink)) {
      await selectSoundOutput(preferredSink);
    }
  } catch (error) {
    console.warn("Could not list sound outputs.", error);
  }
}

async function selectSoundOutput(deviceId) {
  soundPicker.disabled = true;
  try {
    await speaker.setSinkId(deviceId);
    preferredSink = deviceId;
    try { localStorage.setItem(SINK_KEY, deviceId); } catch {}
  } catch (error) {
    console.warn("Could not change sound output.", error);
  } finally {
    soundPicker.value = Array.from(soundPicker.options).some(({ value }) => value === speaker.sinkId) ? speaker.sinkId : "";
    soundPicker.disabled = false;
  }
}

function showCameraMessage(message, canStart = false) {
  cameraMessage.textContent = message;
  cameraStart.hidden = !message;
  cameraStart.disabled = !canStart;
  viewfinder.classList.toggle("has-preview", !message);
  flipCamera.hidden = !demo && camera?.source !== "phone";
  flipCamera.disabled = demo || Boolean(message) || (!mobileCamera && cameraDevice.options.length < 3);
}

function showSentFrame(url, { flash = true, duration = 4_500 } = {}) {
  clearTimeout(sentFrameTimer);
  sentFrameImage.src = url;
  sentFrame.hidden = false;
  if (duration) sentFrameTimer = setTimeout(() => { sentFrame.hidden = true; }, duration);
  if (flash && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    shutterFlash.getAnimations().forEach((animation) => animation.cancel());
    shutterFlash.animate([{ opacity: .58 }, { opacity: 0 }], { duration: 180, easing: "ease-out" });
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function rememberCamera(deviceId) {
  cameraDeviceId = deviceId;
  try {
    if (deviceId) localStorage.setItem(CAMERA_ID_KEY, deviceId);
    else localStorage.removeItem(CAMERA_ID_KEY);
  } catch {}
}

async function refreshCameraDevices() {
  if (!cameraAccessGranted) return;
  const preview = camera;
  let devices;
  try {
    devices = await navigator.mediaDevices.enumerateDevices();
  } catch {
    return;
  }
  if (camera !== preview) return;

  const cameras = devices.filter(({ kind, deviceId }) => kind === "videoinput" && deviceId);
  cameraDevice.replaceChildren(new Option("Default camera", ""), ...cameras.map(
    ({ deviceId, label }, index) => new Option(label || "Camera " + (index + 1), deviceId)
  ));
  cameraDevice.hidden = preview?.source !== "phone" || cameras.length < 2;
  flipCamera.disabled = video.hidden || (!mobileCamera && cameras.length < 2);
  if (cameraDeviceId && !cameras.some(({ deviceId }) => deviceId === cameraDeviceId)) {
    rememberCamera("");
    void updateCamera();
  }
  cameraDevice.value = cameraDeviceId;
}

async function updateCamera(retry = false) {
  if (demo) return;
  const source = document.querySelector('input[name="camera"]:checked').value;
  const usePhone = source === "phone" && phonePreviewRequested;
  const deviceId = usePhone ? cameraDeviceId : "";
  const facing = mobileCamera && !deviceId ? preferredFacing : "";
  if (camera?.source === source && camera.usePhone === usePhone && camera.deviceId === deviceId &&
      camera.facing === facing && !(retry && camera.failed)) return;

  clearTimeout(camera?.timer);
  stopTracks(camera?.stream);
  video.srcObject = null;
  video.hidden = true;
  image.hidden = true;
  image.removeAttribute("src");
  cameraDevice.hidden = source !== "phone" || cameraDevice.options.length < 3;

  const preview = { source, usePhone, deviceId, facing };
  camera = preview;
  if (source === "xiao") {
    showCameraMessage("Waiting for the XIAO camera…");
    pollImage(preview);
    return;
  }
  if (!usePhone) {
    showCameraMessage("Tap to turn on camera", true);
    return;
  }

  showCameraMessage("Opening your camera…");
  preview.pending = true;
  try {
    const stream = await openDeviceCamera(preview);
    if (!stream) return;
    if (camera !== preview) {
      stopTracks(stream);
      return;
    }
    preview.stream = stream;
    cameraAccessGranted = true;
    const track = stream.getVideoTracks()[0];
    const facing = track.getSettings().facingMode;
    const frontCamera = facing === "user" || (!facing && /FaceTime HD Camera|\bfront camera\b/i.test(track.label));
    video.classList.toggle("is-mirrored", frontCamera);
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (camera === preview) {
      showCameraMessage("");
      void refreshCameraDevices();
    }
  } catch (error) {
    if (camera !== preview) return;
    stopTracks(preview.stream);
    video.srcObject = null;
    video.hidden = true;
    if (deviceId && (error.name === "OverconstrainedError" || error.name === "NotFoundError")) {
      rememberCamera("");
      cameraDevice.value = "";
      void updateCamera();
      return;
    }
    preview.failed = true;
    const blocked = error.name === "NotAllowedError" || error.name === "SecurityError";
    showCameraMessage(blocked ? "Camera blocked. Allow it in your browser settings." : "Camera unavailable. Tap to retry.", true);
  } finally {
    preview.pending = false;
  }
}

async function openDeviceCamera(preview) {
  const { deviceId, facing } = preview;
  const media = navigator.mediaDevices;
  if (deviceId) return media.getUserMedia({ video: { deviceId: { exact: deviceId } } });
  if (facing) {
    try {
      return await media.getUserMedia({ video: { facingMode: { exact: facing } } });
    } catch (error) {
      if (camera !== preview) return null;
      if (error.name !== "OverconstrainedError" && error.name !== "NotFoundError") throw error;
    }
  }
  return media.getUserMedia({ video: { facingMode: { ideal: facing || "environment" } } });
}

function pollImage(preview) {
  const poll = () => {
    if (camera === preview) image.src = API.frame + "?t=" + Date.now();
  };
  image.onload = () => {
    if (camera !== preview) return;
    image.hidden = false;
    showCameraMessage("");
    preview.timer = setTimeout(poll, POLL_INTERVAL_MS);
  };
  image.onerror = () => {
    if (camera !== preview) return;
    image.hidden = true;
    showCameraMessage("Waiting for the XIAO camera…");
    preview.timer = setTimeout(poll, POLL_INTERVAL_MS);
  };
  poll();
}

function captureFrame(maxImageLength = Infinity) {
  if (!camera) return null;
  const isPhone = camera.source === "phone";
  const source = isPhone ? video : image;
  const width = isPhone ? video.videoWidth : image.naturalWidth;
  const height = isPhone ? video.videoHeight : image.naturalHeight;
  if (!width || !height || source.hidden || (isPhone && video.readyState < 2)) return null;
  canvas.width = FRAME_WIDTH;
  canvas.height = Math.max(1, Math.round(height * FRAME_WIDTH / width));
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.74, 0.60, 0.44, 0.30, 0.16]) {
    const jpeg = canvas.toDataURL("image/jpeg", quality);
    if (jpeg.startsWith(JPEG_PREFIX) && jpeg.length <= maxImageLength) return jpeg;
  }
  throw new Error("The camera image is too large to send.");
}

function send(call, event) {
  if (currentCall !== call || call.channel?.readyState !== "open") return false;
  call.channel.send(JSON.stringify(event));
  return true;
}

function captureForChannel(call) {
  const dataChannelLimit = call.peer.sctp?.maxMessageSize || 65_536;
  return captureFrame(Math.min(dataChannelLimit, 131_072) - 512);
}

function sendUserMessage(call, content, prompt) {
  const sent = send(call, {
    type: EVENT.createItem,
    item: { type: ITEM.message, role: "user", content },
  });
  const photo = content.find(({ type }) => type === ITEM.image);
  if (sent && photo) {
    call.frameTime = performance.now();
    showSentFrame(photo.image_url);
    void uploadLibraryImage({ image: photo.image_url, source: camera.source, kind: "look", prompt });
  }
  return sent;
}

function attachFrame(call, speechId) {
  if (call.speechFrames.has(speechId)) return;
  if (performance.now() - call.frameTime < FRAME_INTERVAL_MS) return;
  const imageUrl = captureForChannel(call);
  if (imageUrl && sendUserMessage(call, [{ type: ITEM.image, image_url: imageUrl }])) {
    if (speechId) call.speechFrames.add(speechId);
  }
}

function clearTranscript() {
  transcript.replaceChildren();
  chatSheet.close();
  transcriptPanel.hidden = true;
  suggestions.hidden = false;
}

function addTranscript(call, role, id, text, append = false) {
  const followTranscript = chatSheet.open &&
    chatSheetScroll.scrollHeight - chatSheetScroll.scrollTop - chatSheetScroll.clientHeight < 24;
  let line = call.lines.get(id);
  if (!line) {
    const row = document.createElement("li");
    row.dataset.role = role;
    const name = document.createElement("strong");
    name.className = "speaker-label";
    name.textContent = role === "user" ? "You" : BRAND;
    line = document.createElement("p");
    row.append(name, line);
    transcript.append(row);
    call.lines.set(id, line);
  }
  line.textContent = append ? line.textContent + text : text;
  suggestions.hidden = true;
  transcriptPanel.hidden = false;
  if (followTranscript) chatSheetScroll.scrollTop = chatSheetScroll.scrollHeight;
}

function retryPrompt(call, delay) {
  clearTimeout(call.promptTimer);
  call.promptTimer = setTimeout(() => dispatchPrompts(call), delay);
}

function dispatchPrompts(call) {
  if (currentCall !== call || !call.ready || call.responseId || call.waitingForResponse || call.runningTools || call.hearingSpeech) return;
  if (call.toolFollowUp) {
    call.toolFollowUp = false;
    requestResponse(call);
    return;
  }
  const prompt = call.prompts[0];
  if (!prompt) return;
  const now = performance.now();
  const throttleDelay = call.frameTime + FRAME_INTERVAL_MS - now;
  if (throttleDelay > 0) {
    retryPrompt(call, throttleDelay);
    return;
  }
  prompt.expiresAt ??= now + 8_000;
  let imageUrl;
  try {
    imageUrl = captureForChannel(call);
  } catch (error) {
    call.prompts.shift();
    setStatus("Could not capture an image. " + error.message, "error");
    if (call.prompts.length) retryPrompt(call, 0);
    return;
  }
  if (!imageUrl && !camera?.failed && (camera?.pending || now < prompt.expiresAt)) {
    setStatus("Waiting for the camera…");
    retryPrompt(call, 120);
    return;
  }
  call.prompts.shift();
  if (!imageUrl && prompt.requireFrame) {
    setStatus("Camera view unavailable. Check the selected camera and try again.", "error");
    if (call.prompts.length) retryPrompt(call, 0);
    return;
  }

  const content = [];
  if (prompt.text) content.push({ type: ITEM.text, text: prompt.text });
  if (imageUrl) content.push({ type: ITEM.image, image_url: imageUrl });
  if (content.length && !sendUserMessage(call, content, prompt.text || (prompt.requireFrame ? "Look" : undefined))) return;
  if (prompt.text) {
    addTranscript(call, "user", Symbol("prompt"), prompt.text);
    recordTurn(call.history, "user", prompt.text);
  }
  requestResponse(call, prompt.greeting ? { instructions: GREETING } : undefined);
}

function requestResponse(call, response) {
  call.waitingForResponse = send(call, { type: EVENT.createResponse, response });
  if (call.waitingForResponse) setStatus("Thinking…");
}

function queuePrompt(prompt) {
  if (demo) return;
  if (!currentCall) {
    void startCall(prompt);
    return;
  }
  if (!audioUnlock.hidden || (speaker.srcObject && speaker.paused)) playSpeaker(currentCall);
  currentCall.prompts.push(prompt);
  dispatchPrompts(currentCall);
}

function loadMemories() {
  try {
    const stored = JSON.parse(localStorage.getItem(SCRAPBOOK_KEY));
    if (Array.isArray(stored)) {
      return stored.filter((entry) =>
        typeof entry?.image === "string" && entry.image.startsWith(JPEG_PREFIX) &&
        typeof entry.label === "string" &&
        typeof entry.caption === "string" &&
        Number.isFinite(Date.parse(entry.time))
      ).slice(0, MAX_MEMORIES);
    }
  } catch (error) {
    console.warn("Could not load scrapbook.", error);
  }
  return [];
}

function renderMemories() {
  scrapbook.replaceChildren();
  scrapbookEmpty.hidden = memories.length > 0;
  for (const entry of memories) {
    const item = document.createElement("li");
    const card = document.createElement("figure");
    card.className = "memory-card";
    const photo = document.createElement("img");
    photo.src = entry.image;
    photo.alt = entry.caption;
    photo.loading = "lazy";
    const label = document.createElement("h3");
    label.textContent = entry.label;
    const caption = document.createElement("p");
    caption.textContent = entry.caption;
    const time = document.createElement("time");
    time.dateTime = entry.time;
    time.textContent = new Date(entry.time).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const details = document.createElement("figcaption");
    details.append(label, caption, time);
    card.append(photo, details);
    item.append(card);
    scrapbook.append(item);
  }
}

// Send saved memories to the laptop server so the post-trip recap can use them.
function recentConversation() {
  return [...transcript.querySelectorAll("li")].slice(-6).map((row) => ({
    role: row.dataset.role,
    text: row.querySelector("p")?.textContent ?? "",
  }));
}

async function syncMemory(memory) {
  try {
    const response = await fetch("/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(memory),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    console.warn("Could not sync memory to the trip folder.", error);
  }
}

function saveMemory({ label, caption }) {
  if (typeof label !== "string" || typeof caption !== "string" || !label.trim() || !caption.trim()) {
    return { error: "A label and caption are required" };
  }
  const photo = captureFrame(LIBRARY_JPEG_LENGTH);
  if (!photo) return { error: "Camera view unavailable" };
  const memory = {
    label: label.trim(),
    caption: caption.trim(),
    image: photo,
    time: new Date().toISOString(),
  };
  void uploadLibraryImage({
    image: photo, source: camera.source, kind: "memory", label: memory.label, caption: memory.caption,
  });
  memories = [memory, ...memories].slice(0, MAX_MEMORIES);
  renderMemories();
  void syncMemory({ ...memory, conversation: recentConversation() });
  try {
    localStorage.setItem(SCRAPBOOK_KEY, JSON.stringify(memories));
    return { saved: true, label: memory.label, time: memory.time };
  } catch (error) {
    console.warn("Could not store scrapbook.", error);
    setStatus("Memory added. This browser could not store it.", "error");
    return { saved: true, persisted: false, label: memory.label, time: memory.time };
  }
}

// Live-assistant hook: open Recap prefilled. It writes the script and stops at review;
// no voice credits are spent until the user taps Render.
function openRecap({ prompt, mode, kid_name: kidName, kid_age: kidAge }) {
  if (typeof prompt !== "string" || !prompt.trim()) return { error: "A prompt is required" };
  const query = new URLSearchParams({ prompt: prompt.trim().slice(0, 500), mode: mode === "bedtime" ? "bedtime" : "vlog", auto: "1" });
  if (typeof kidName === "string" && kidName.trim()) query.set("kid", kidName.trim().slice(0, 40));
  if (Number.isInteger(kidAge) && kidAge > 0) query.set("age", String(kidAge));
  const url = "create/recap.html?" + query;
  const opened = window.open(url, "sidekick-recap");
  if (!opened) setTimeout(() => location.assign(url), 2_500);
  const todays = memories.filter((memory) => new Date(memory.time).toDateString() === new Date().toDateString()).length;
  return { opened: true, moments_today: todays, note: "The script will be ready to review; nothing is narrated until the user taps Render." };
}

async function fetchWeather(area, signal) {
  if (typeof area !== "string" || !area.trim()) return { error: "An area is required" };
  const response = await fetch(API.weather + "?" + new URLSearchParams({ area }), { signal });
  return response.json();
}

async function runTool(call, item) {
  try {
    const args = JSON.parse(item.arguments);
    switch (item.name) {
      case "get_weather":
        return await fetchWeather(args.area, call.abort.signal);
      case "save_memory":
        return saveMemory(args);
      case "make_recap":
        return openRecap(args);
      default:
        return { error: "Unknown tool" };
    }
  } catch (error) {
    if (!call.abort.signal.aborted) {
      console.error("Tool failed:", item.name, error);
      setStatus("Could not run " + item.name + ".", "error");
    }
    return { error: "Tool failed" };
  }
}

async function finishResponse(call, response) {
  if (call.responseId === response.id) call.responseId = null;
  if (response.status === "failed" || response.status === "incomplete") {
    setStatus(response.status_details?.error?.message || "Sidekick's response was interrupted.", "error");
  }

  const tools = response.status === "completed"
    ? (response.output ?? []).filter((item) => item.type === ITEM.toolCall && item.status !== "incomplete")
    : [];
  if (tools.length) {
    call.runningTools = true;
    const outputs = await Promise.all(tools.map((item) => runTool(call, item)));
    if (currentCall !== call) return;
    call.runningTools = false;
    tools.forEach((item, index) => send(call, {
      type: EVENT.createItem,
      item: {
        type: ITEM.toolOutput,
        call_id: item.call_id,
        output: JSON.stringify(outputs[index]),
      },
    }));
    if (!call.responseId && !call.waitingForResponse) requestResponse(call);
    return;
  }
}

async function handleEvent(call, event) {
  switch (event.type) {
    case EVENT.sessionCreated:
      break;
    case EVENT.speechStarted:
      call.hearingSpeech = true;
      setStatus("Listening…");
      try {
        attachFrame(call, event.item_id);
      } catch (error) {
        setStatus("Could not capture an image. " + error.message, "error");
      }
      break;
    case EVENT.speechStopped:
      call.hearingSpeech = false;
      setStatus("Thinking…");
      break;
    case EVENT.userDelta:
      addTranscript(call, "user", event.item_id, event.delta, true);
      break;
    case EVENT.userDone:
      addTranscript(call, "user", event.item_id, event.transcript);
      recordTurn(call.history, "user", event.transcript);
      break;
    case EVENT.userFailed:
      setStatus(event.error?.message || "Could not transcribe your speech.", "error");
      break;
    case EVENT.assistantDelta:
      addTranscript(call, "assistant", event.item_id, event.delta, true);
      break;
    case EVENT.assistantDone:
      addTranscript(call, "assistant", event.item_id, event.transcript);
      recordTurn(call.history, "assistant", event.transcript);
      break;
    case EVENT.playbackStarted:
      status.dataset.speaking = "true";
      setStatus("Sidekick is speaking…");
      break;
    case EVENT.playbackStopped:
    case EVENT.playbackCleared:
      status.dataset.speaking = "false";
      if (status.dataset.state === "live") setStatus("Listening");
      break;
    case EVENT.responseCreated:
      call.waitingForResponse = false;
      call.responseId = event.response.id;
      break;
    case EVENT.responseDone:
      await finishResponse(call, event.response);
      dispatchPrompts(call);
      break;
    case EVENT.error:
      call.waitingForResponse = false;
      setStatus(event.error?.message || "OpenAI Realtime error", "error");
      console.error("Realtime error:", event.error);
      break;
    default:
      console.log("Realtime event:", event.type);
  }
}

function stopCall(message = "Stopped", state = "idle") {
  const call = currentCall;
  if (!call) return;
  currentCall = null;
  call.abort.abort();
  clearTimeout(call.connectionTimer);
  clearTimeout(call.promptTimer);
  call.channel?.close();
  call.peer?.close();
  stopTracks(call.mic);
  speaker.pause();
  speaker.srcObject = null;
  audioUnlock.hidden = true;
  status.dataset.speaking = "false";
  setCallActive(false);
  renderHistory();
  setStatus(message, state);
}

function setCallActive(active) {
  const label = active ? "Stop voice" : "Start voice";
  callButton.classList.toggle("live", active);
  callButton.setAttribute("aria-pressed", String(active));
  callButton.setAttribute("aria-label", label);
  callButton.title = label;
  voiceHint.hidden = !active;
}

async function startCall(initialPrompt) {
  phonePreviewRequested = true;
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    void updateCamera(true);
    setStatus("Open Sidekick over HTTPS in a browser with microphone access.", "error");
    return;
  }

  const sessionOptions = { voice: selectedVoice(), model: TIERS[selectedTier()], language: selectedLanguage() };
  const call = {
    abort: new AbortController(),
    frameTime: -Infinity,
    speechFrames: new Set(),
    lines: new Map(),
    prompts: [initialPrompt || { greeting: true }],
    history: newSession(),
  };
  currentCall = call;
  setCallActive(true);
  setStatus("Connecting…", "connecting");
  playSpeaker(call);

  try {
    const micRequest = navigator.mediaDevices.getUserMedia({ audio: true });
    void updateCamera(true);
    const mic = await micRequest;
    if (currentCall !== call) {
      stopTracks(mic);
      return;
    }
    call.mic = mic;
    void refreshSoundOutputs();
    call.connectionTimer = setTimeout(() => {
      if (currentCall === call) stopCall("Connection timed out. Tap Start to retry.", "error");
    }, 25_000);

    const { signal } = call.abort;
    const session = await fetch(API.session, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sessionOptions),
      signal,
    });
    const { value, error } = await session.json();
    if (!session.ok || !value) throw new Error(error || "Could not start the voice session.");
    if (currentCall !== call) return;

    const peer = new RTCPeerConnection();
    call.peer = peer;
    peer.ontrack = ({ streams, track }) => {
      if (currentCall !== call) return;
      speaker.srcObject = streams[0] || new MediaStream([track]);
      playSpeaker(call);
    };
    peer.onconnectionstatechange = () => {
      if (currentCall !== call) return;
      if (peer.connectionState === "failed" || peer.connectionState === "closed") {
        stopCall("Voice connection lost. Tap Start to reconnect.", "error");
      }
    };
    for (const track of mic.getAudioTracks()) peer.addTrack(track, mic);

    const channel = peer.createDataChannel(API.channel);
    call.channel = channel;
    channel.onopen = () => {
      if (currentCall !== call) return;
      clearTimeout(call.connectionTimer);
      setStatus("Listening");
      call.ready = true;
      dispatchPrompts(call);
    };
    channel.onclose = () => {
      if (currentCall === call) stopCall("Voice connection closed. Tap Start to reconnect.", "error");
    };
    channel.onerror = () => {
      if (currentCall === call) stopCall("Voice connection failed. Tap Start to reconnect.", "error");
    };
    channel.onmessage = async ({ data }) => {
      if (currentCall !== call) return;
      try {
        await handleEvent(call, JSON.parse(data));
      } catch (error) {
        if (currentCall === call) setStatus("Could not handle a voice event. " + error.message, "error");
        console.error("Could not handle a Realtime event.", error);
      }
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const answer = await fetch(API.calls, {
      method: "POST",
      body: offer.sdp,
      headers: {
        Authorization: "Bearer " + value,
        "Content-Type": "application/sdp",
      },
      signal,
    });
    const sdp = await answer.text();
    if (!answer.ok) throw new Error("OpenAI rejected the voice connection (" + answer.status + ").");
    if (currentCall === call) await peer.setRemoteDescription({ type: "answer", sdp });
  } catch (error) {
    if (currentCall === call) stopCall(error.message, "error");
  }
}

callButton.addEventListener("click", () => {
  if (currentCall) stopCall();
  else void startCall();
});
lookButton.addEventListener("click", () => {
  if (demo) {
    showSentFrame(demoCamera.src, { duration: 0 });
    return;
  }
  queuePrompt({ requireFrame: true });
});
audioUnlock.addEventListener("click", () => {
  if (currentCall) playSpeaker(currentCall);
});
soundPicker.addEventListener("change", () => void selectSoundOutput(soundPicker.value));
cameraStart.addEventListener("click", () => {
  phonePreviewRequested = true;
  void updateCamera(true);
});
cameraInputs.forEach((input) => input.addEventListener("change", () => updateCamera()));
cameraDevice.addEventListener("change", () => {
  rememberCamera(cameraDevice.value);
  void updateCamera();
});
flipCamera.addEventListener("click", () => {
  const settings = camera?.stream?.getVideoTracks()[0]?.getSettings();
  if (mobileCamera) {
    const facing = settings?.facingMode || preferredFacing || "environment";
    preferredFacing = facing === "user" ? "environment" : "user";
    try { localStorage.setItem(FACING_KEY, preferredFacing); } catch {}
    rememberCamera("");
    cameraDevice.value = "";
  } else {
    const devices = Array.from(cameraDevice.options).slice(1);
    const index = devices.findIndex(({ value }) => value === (cameraDeviceId || settings?.deviceId));
    if (devices.length < 2) return;
    const next = devices[(index + 1) % devices.length];
    rememberCamera(next.value);
    cameraDevice.value = next.value;
  }
  void updateCamera();
});
navigator.mediaDevices?.addEventListener("devicechange", refreshCameraDevices);
navigator.mediaDevices?.addEventListener("devicechange", refreshSoundOutputs);
window.addEventListener("pagehide", () => {
  stopCall();
  clearTimeout(camera?.timer);
  stopTracks(camera?.stream);
  camera = null;
});
window.addEventListener("pageshow", () => updateCamera());

function loadHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  sessions = sessions.filter((session) => session.turns.length).slice(0, MAX_SESSIONS);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(sessions));
  } catch (error) {
    console.warn("Could not save history.", error);
  }
  renderHistory();
}

function newSession() {
  const session = { id: String(Date.now()), startedAt: Date.now(), title: "", turns: [] };
  sessions.unshift(session);
  return session;
}

function recordTurn(session, role, text) {
  if (!session || !text?.trim()) return;
  session.turns.push({ role, text: text.trim(), at: Date.now() });
  if (!session.title && role === "user") session.title = text.trim().slice(0, 40);
  saveHistory();
}

function renderHistory() {
  const items = sessions.filter((session) => session.turns.length);
  const expanded = new Set(Array.from(historyList.querySelectorAll("details[open]"), (entry) => entry.dataset.session));
  historyEmpty.hidden = items.length > 0;
  historyList.replaceChildren(...items.map((session) => {
    const row = document.createElement("li");
    row.className = "history-entry";
    const entry = document.createElement("details");
    entry.dataset.session = session.id;
    entry.open = expanded.has(session.id);
    const summary = document.createElement("summary");
    const title = document.createElement("strong");
    title.textContent = session.title || "Conversation";
    summary.append(title);
    if (currentCall?.history === session) {
      const live = document.createElement("span");
      live.className = "history-live";
      live.textContent = "Live";
      summary.append(live);
    }
    const meta = document.createElement("small");
    meta.className = "history-meta";
    meta.textContent = new Date(session.startedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" }) + " · " + session.turns.length + " turns";
    summary.append(meta);
    const turns = document.createElement("ol");
    turns.className = "history-turns";
    turns.append(...session.turns.map((turn) => {
      const line = document.createElement("li");
      line.textContent = (turn.role === "user" ? "You: " : BRAND + ": ") + turn.text;
      return line;
    }));
    entry.append(summary, turns);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon history-delete";
    remove.setAttribute("aria-label", "Delete conversation");
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      sessions = sessions.filter((item) => item !== session);
      saveHistory();
    });
    row.append(entry, remove);
    return row;
  }));
}

function setSidebar(open) {
  const wasOpen = sidebar.classList.contains("is-open");
  open = open && !desktop.matches;
  sidebar.classList.toggle("is-open", open);
  backdrop.hidden = !open;
  chat.inert = library.inert = open;
  openSidebar.setAttribute("aria-expanded", String(open));
  libraryMenu.setAttribute("aria-expanded", String(open));
  if (open) requestAnimationFrame(() => {
    if (sidebar.classList.contains("is-open")) closeSidebar.focus();
  });
  else if (wasOpen && !desktop.matches) (chat.hidden ? libraryMenu : openSidebar).focus();
}

openSidebar.addEventListener("click", () => setSidebar(true));
closeSidebar.addEventListener("click", () => setSidebar(false));
backdrop.addEventListener("click", () => setSidebar(false));
desktop.addEventListener("change", ({ matches }) => {
  if (matches) setSidebar(false);
});
sidebar.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setSidebar(false);
});
newChat.addEventListener("click", () => {
  if (location.hash === "#library") location.hash = "chat";
  stopCall();
  clearTranscript();
  setStatus(demo ? "Demo preview" : "Ready", demo ? "live" : "idle");
  setSidebar(false);
});
fullChat.addEventListener("click", () => {
  chatSheetScroll.append(transcript);
  chatSheet.showModal();
  chatSheetScroll.scrollTop = chatSheetScroll.scrollHeight;
});
chatSheet.addEventListener("close", () => {
  transcriptPanel.append(transcript);
});
suggestions.querySelectorAll("button[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => queuePrompt({ text: button.dataset.prompt }));
});
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = message.value.trim();
  if (!text || demo) return;
  message.value = "";
  queuePrompt({ text });
});

setupLibrary({ chat, setSidebar });

void updateCamera();
void refreshSoundOutputs();
renderMemories();
renderHistory();

if (demo) {
  demoCamera.src = "demo-viewfinder.jpg";
  demoCamera.hidden = false;
  showCameraMessage("");
  setStatus("Demo preview");
  document.querySelector("#sent-frame-label").textContent = "Sample frame";
  showSentFrame(demoCamera.src, { flash: false, duration: 0 });
  cameraInputs.forEach((input) => { input.disabled = true; });
  callButton.disabled = true;

  const sample = { lines: new Map() };
  addTranscript(sample, "assistant", "greeting", "What would you like to show me?");
  addTranscript(sample, "user", "question", "How much is the chicken rice?");
  addTranscript(sample, "assistant", "answer", "It’s $4.50. Want me to read the rest of the menu?");
}
