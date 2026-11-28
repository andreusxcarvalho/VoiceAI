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
  cancelResponse: "response.cancel",
  clearPlayback: "output_audio_buffer.clear",
  clearInput: "input_audio_buffer.clear",
  commitInput: "input_audio_buffer.commit",
};
const ITEM = {
  message: "message",
  image: "input_image",
  text: "input_text",
  toolCall: "function_call",
  toolOutput: "function_call_output",
};
const MIC_RESUME_DELAY_MS = 400;
const FILLER_TRANSCRIPTS = new Set(["uh", "um", "hmm", "hm", "you", "thank you", "thanks"]);
const CAPTION_DURATION_MS = 6_000;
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
const VOICE_GREETING = 'Say one short greeting. In English, say "Hi! What would you like to talk about?"';
const CAMERA_GREETING = 'Say only one short greeting asking what the user would like to show you. In English, say "What would you like to show me?"';

const callButton = document.querySelector("#call");
const stopVoiceButton = document.querySelector("#stop-voice");
const lookButton = document.querySelector("#look");
const composer = document.querySelector("#composer");
const message = document.querySelector("#message");
const chat = document.querySelector("#chat");
const library = document.querySelector("#library");
const suggestions = document.querySelector("#suggestions");
const status = document.querySelector("#status");
const voiceStatus = document.querySelector("#voice-status");
const video = document.querySelector("#phone-camera");
const image = document.querySelector("#xiao-camera");
const demoCamera = document.querySelector("#demo-camera");
const demo = new URLSearchParams(location.search).get("demo") === "1";
const cameraScreen = document.querySelector("#camera-screen");
const cameraToggle = document.querySelector("#camera-toggle");
const voiceCamera = document.querySelector("#voice-camera");
const pastChat = document.querySelector("#past-chat");
const pastChatMenu = document.querySelector("#past-chat-menu");
const pastChatTitle = document.querySelector("#past-chat-title");
const pastChatDate = document.querySelector("#past-chat-date");
const pastChatTurns = document.querySelector("#past-chat-turns");
const pastChatEmpty = document.querySelector("#past-chat-empty");
const backToCamera = document.querySelector("#back-to-camera");
const pastChatDelete = document.querySelector("#past-chat-delete");
const cameraStart = document.querySelector("#camera-start");
const cameraMessage = document.querySelector("#camera-message");
const cameraInputs = document.querySelectorAll('input[name="camera"]');
const cameraDevice = document.querySelector("#camera-device");
const viewfinder = document.querySelector("#viewfinder");
const flipCamera = document.querySelector("#flip-camera");
const shutterFlash = document.querySelector("#shutter-flash");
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
const allowInterrupt = document.querySelector("#allow-interrupt");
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
let cameraRequested = false;
let cameraAccessGranted = false;
let cameraDeviceId = "";
let preferredFacing = "";
let preferredSink = "";
let captionTimer;
const visibleCaptions = new Map();
const pendingCaptions = [];
try {
  cameraDeviceId = localStorage.getItem(CAMERA_ID_KEY) || "";
  const facing = localStorage.getItem(FACING_KEY);
  if (facing === "user" || facing === "environment") preferredFacing = facing;
  preferredSink = localStorage.getItem(SINK_KEY) || "";
  allowInterrupt.checked = localStorage.getItem("sidekick.allowInterrupt") === "true";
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
const selectedTier = setupVoiceOptions(document.querySelector("#tier-options"), "tier2", TIERS, "Best", (tier) => tier);
const selectedPace = setupVoiceOptions(document.querySelector("#pace-options"), "pace", {
  "0.85": "Relaxed (0.85)", "1": "Normal (1.0)",
}, "0.85");
const selectedTalkMode = setupVoiceOptions(document.querySelector("#talk-options"), "talkMode", {
  handsFree: "Hands-free", pushToTalk: "Push to talk",
}, "handsFree");
allowInterrupt.addEventListener("change", () => {
  try { localStorage.setItem("sidekick.allowInterrupt", String(allowInterrupt.checked)); } catch {}
});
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
  voiceStatus.textContent = state === "idle" ? "Tap the orb to talk" : message === "Listening" ? "Listening…" : message;
  cameraScreen.dataset.voiceState = currentCall?.playing ? "speaking" : currentCall?.hearingSpeech ? "listening" : "idle";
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
  const enabled = demo || cameraRequested;
  cameraScreen.classList.toggle("voice-mode", !enabled);
  cameraToggle.setAttribute("aria-pressed", String(enabled));
  cameraToggle.setAttribute("aria-label", enabled ? "Turn off camera" : "Turn on camera");
  cameraToggle.title = cameraToggle.getAttribute("aria-label");
  cameraToggle.disabled = demo;
  cameraStart.hidden = !enabled || !message;
  cameraStart.disabled = !canStart;
  viewfinder.classList.toggle("has-preview", enabled && !message);
  flipCamera.hidden = !demo && camera?.source !== "phone";
  flipCamera.disabled = demo || Boolean(message) || (!mobileCamera && cameraDevice.options.length < 3);
}

function flashShutter() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  shutterFlash.getAnimations().forEach((animation) => animation.cancel());
  shutterFlash.animate([{ opacity: .26 }, { opacity: 0 }], { duration: 140, easing: "ease-out" });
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
  const source = cameraRequested ? document.querySelector('input[name="camera"]:checked').value : null;
  const usePhone = source === "phone";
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
    showCameraMessage("");
    return;
  }

  showCameraMessage("Opening your camera…");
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
    flashShutter();
    void uploadLibraryImage({ image: photo.image_url, source: camera.source, kind: "look", prompt });
  }
  return sent;
}

function sendCurrentFrame(call) {
  try {
    const imageUrl = captureForChannel(call);
    if (imageUrl) sendUserMessage(call, [{ type: ITEM.image, image_url: imageUrl }]);
  } catch (error) {
    console.warn("Could not capture a frame for this voice turn.", error);
  }
}

function isSpeechRequest(text) {
  const words = text?.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return !FILLER_TRANSCRIPTS.has(words.join(" ")) && (words.length >= 2 || (words[0]?.length ?? 0) >= 4);
}

function setMicEnabled(call, enabled) {
  for (const track of call.mic.getAudioTracks()) track.enabled = enabled;
}

function clearTranscript() {
  clearTimeout(captionTimer);
  visibleCaptions.clear();
  pendingCaptions.length = 0;
  transcript.replaceChildren();
  chatSheet.close();
  transcriptPanel.hidden = true;
  suggestions.hidden = false;
}

function showPendingCaptions() {
  clearTimeout(captionTimer);
  while (pendingCaptions.length) {
    const now = performance.now();
    if (visibleCaptions.size === 2) {
      const [oldest, visibleUntil] = visibleCaptions.entries().next().value;
      if (visibleUntil > now) {
        captionTimer = setTimeout(showPendingCaptions, visibleUntil - now);
        return;
      }
      oldest.classList.remove("caption-visible");
      visibleCaptions.delete(oldest);
    }
    const row = pendingCaptions.shift();
    row.classList.add("caption-visible");
    visibleCaptions.set(row, now + CAPTION_DURATION_MS);
  }
}

function transcriptRow(role) {
  const row = document.createElement("li");
  row.dataset.role = role;
  const name = document.createElement("strong");
  name.className = "speaker-label";
  name.textContent = role === "user" ? "You" : BRAND;
  const line = document.createElement("p");
  row.append(name, line);
  return { row, line };
}

function addTranscript(call, role, id, text, append = false) {
  let line = call.lines.get(id);
  if (typeof text !== "string" || !text.trim()) {
    if (append && line && typeof text === "string") line.textContent += text;
    return;
  }
  const followTranscript = chatSheet.open &&
    chatSheetScroll.scrollHeight - chatSheetScroll.scrollTop - chatSheetScroll.clientHeight < 24;
  if (!line) {
    const message = transcriptRow(role);
    const { row } = message;
    line = message.line;
    transcript.append(row);
    call.lines.set(id, line);
    pendingCaptions.push(row);
  }
  line.textContent = append ? line.textContent + text : text;
  const row = line.parentElement;
  if (visibleCaptions.has(row)) visibleCaptions.set(row, performance.now() + CAPTION_DURATION_MS);
  showPendingCaptions();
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
  if (prompt.voiceTurn) {
    call.prompts.shift();
    sendCurrentFrame(call);
    requestResponse(call);
    return;
  }
  const now = performance.now();
  const throttleDelay = call.frameTime + FRAME_INTERVAL_MS - now;
  if (prompt.requireFrame && throttleDelay > 0) {
    retryPrompt(call, throttleDelay);
    return;
  }
  if (prompt.requireFrame) prompt.expiresAt ??= now + 8_000;
  let imageUrl;
  try {
    imageUrl = captureForChannel(call);
  } catch (error) {
    if (prompt.requireFrame) {
      call.prompts.shift();
      setStatus("Could not capture an image. " + error.message, "error");
      if (call.prompts.length) retryPrompt(call, 0);
      return;
    }
  }
  if (prompt.requireFrame && cameraRequested && !imageUrl && !camera?.failed && now < prompt.expiresAt) {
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
  requestResponse(call, prompt.greeting ? { instructions: imageUrl ? CAMERA_GREETING : VOICE_GREETING } : undefined);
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
      if (call.micMuted) {
        call.mutedSpeechItems.add(event.item_id);
        break;
      }
      call.hearingSpeech = true;
      setStatus("Listening…");
      break;
    case EVENT.speechStopped:
      if (call.mutedSpeechItems.has(event.item_id)) break;
      call.hearingSpeech = false;
      if (!call.playing) setStatus("Listening");
      break;
    case EVENT.userDone:
      if (call.mutedSpeechItems.delete(event.item_id) || !isSpeechRequest(event.transcript)) {
        dispatchPrompts(call);
        break;
      }
      addTranscript(call, "user", event.item_id, event.transcript);
      recordTurn(call.history, "user", event.transcript);
      if (!call.pushToTalk) {
        call.prompts.push({ voiceTurn: true });
        dispatchPrompts(call);
      }
      break;
    case EVENT.userFailed:
      if (!call.mutedSpeechItems.delete(event.item_id)) dispatchPrompts(call);
      break;
    case EVENT.assistantDelta:
      addTranscript(call, "assistant", event.item_id, event.delta, true);
      break;
    case EVENT.assistantDone:
      addTranscript(call, "assistant", event.item_id, event.transcript);
      recordTurn(call.history, "assistant", event.transcript);
      break;
    case EVENT.playbackStarted:
      call.playing = true;
      if (!call.allowInterrupt && !call.pushToTalk) {
        clearTimeout(call.micResumeTimer);
        call.micMuted = true;
        setMicEnabled(call, false);
      }
      status.dataset.speaking = "true";
      setStatus("Sidekick is speaking…");
      break;
    case EVENT.playbackStopped:
    case EVENT.playbackCleared:
      call.playing = false;
      if (call.micMuted) {
        clearTimeout(call.micResumeTimer);
        call.micResumeTimer = setTimeout(() => {
          call.micMuted = false;
          setMicEnabled(call, true);
        }, MIC_RESUME_DELAY_MS);
      }
      status.dataset.speaking = "false";
      if (status.dataset.state === "live" && !call.hearingSpeech) setStatus(call.pushToTalk ? "Hold to talk" : "Listening");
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
      break;
  }
}

function stopCall(message = "Stopped", state = "idle") {
  const call = currentCall;
  if (!call) return;
  currentCall = null;
  call.abort.abort();
  clearTimeout(call.connectionTimer);
  clearTimeout(call.promptTimer);
  clearTimeout(call.micResumeTimer);
  call.channel?.close();
  call.peer?.close();
  stopTracks(call.mic);
  speaker.pause();
  speaker.srcObject = null;
  audioUnlock.hidden = true;
  status.dataset.speaking = "false";
  setCallActive(false);
  if (!call.history.turns.length) deleteSession(call.history);
  else renderHistory();
  setStatus(message, state);
}

function setCallActive(active) {
  const hold = active && currentCall.pushToTalk;
  const label = hold ? "Hold to talk" : active ? "Stop voice" : "Start voice";
  callButton.dataset.hold = String(hold);
  callButton.classList.remove("recording");
  stopVoiceButton.hidden = !hold;
  callButton.classList.toggle("live", active);
  callButton.setAttribute("aria-pressed", String(active));
  callButton.setAttribute("aria-label", label);
  callButton.title = label;
  voiceHint.hidden = !active;
}

async function startCall(initialPrompt) {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    setStatus("Open Sidekick over HTTPS in a browser with microphone access.", "error");
    return;
  }

  const pushToTalk = selectedTalkMode() === "pushToTalk";
  const sessionOptions = {
    voice: selectedVoice(),
    model: TIERS[selectedTier()],
    language: selectedLanguage(),
    speed: Number(selectedPace()),
    mic: matchMedia("(pointer: coarse)").matches ? "near" : "far",
    pushToTalk,
    allowInterrupt: allowInterrupt.checked,
  };
  const call = {
    abort: new AbortController(),
    pushToTalk,
    frameTime: -Infinity,
    allowInterrupt: sessionOptions.allowInterrupt,
    mutedSpeechItems: new Set(),
    lines: new Map(),
    prompts: [initialPrompt || { greeting: true }],
    history: newSession(),
  };
  currentCall = call;
  sessions.unshift(call.history);
  renderHistory();
  setCallActive(true);
  setStatus("Connecting…", "connecting");
  playSpeaker(call);

  try {
    const micRequest = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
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
    for (const track of mic.getAudioTracks()) {
      track.enabled = !pushToTalk;
      peer.addTrack(track, mic);
    }

    const channel = peer.createDataChannel(API.channel);
    call.channel = channel;
    channel.onopen = () => {
      if (currentCall !== call) return;
      clearTimeout(call.connectionTimer);
      setStatus(pushToTalk ? "Hold to talk" : "Listening");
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
  if (!currentCall) void startCall();
  else if (!currentCall.pushToTalk) stopCall();
});
stopVoiceButton.addEventListener("click", () => stopCall());

function beginTalking() {
  const call = currentCall;
  if (!call?.pushToTalk || !call.ready || call.hearingSpeech || call.waitingForResponse || call.runningTools) return false;
  if (!send(call, { type: EVENT.clearInput })) return false;
  if (call.responseId) send(call, { type: EVENT.cancelResponse, response_id: call.responseId });
  if (call.playing) send(call, { type: EVENT.clearPlayback });
  call.hearingSpeech = true;
  call.talkStarted = performance.now();
  setMicEnabled(call, true);
  callButton.classList.add("recording");
  setStatus("Listening…");
  return true;
}

function endTalking(commit) {
  const call = currentCall;
  if (!call?.pushToTalk || !call.hearingSpeech) return;
  call.hearingSpeech = false;
  setMicEnabled(call, false);
  callButton.classList.remove("recording");

  if (!commit || performance.now() - call.talkStarted < 200) {
    send(call, { type: EVENT.clearInput });
    setStatus("Hold to talk");
    dispatchPrompts(call);
    return;
  }
  if (!send(call, { type: EVENT.commitInput })) return;
  sendCurrentFrame(call);
  requestResponse(call);
}

callButton.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && event.isPrimary && beginTalking()) callButton.setPointerCapture(event.pointerId);
});
callButton.addEventListener("pointerup", (event) => {
  if (callButton.hasPointerCapture(event.pointerId)) endTalking(true);
});
callButton.addEventListener("lostpointercapture", () => endTalking(false));
callButton.addEventListener("keydown", (event) => {
  if (event.key !== " " || !currentCall?.pushToTalk) return;
  event.preventDefault();
  if (!event.repeat) beginTalking();
});
callButton.addEventListener("keyup", (event) => {
  if (event.key !== " " || !currentCall?.pushToTalk) return;
  event.preventDefault();
  endTalking(true);
});
callButton.addEventListener("blur", () => endTalking(false));
window.addEventListener("blur", () => endTalking(false));

const voiceOrb = document.querySelector("#voice-orb");
voiceOrb?.addEventListener("click", () => {
  if (currentCall?.pushToTalk) return;
  callButton.click();
});
voiceOrb?.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && event.isPrimary && beginTalking()) voiceOrb.setPointerCapture(event.pointerId);
});
voiceOrb?.addEventListener("pointerup", (event) => {
  if (voiceOrb.hasPointerCapture(event.pointerId)) endTalking(true);
});
voiceOrb?.addEventListener("lostpointercapture", () => endTalking(false));

lookButton.addEventListener("click", () => {
  if (demo) {
    flashShutter();
    return;
  }
  startCamera();
  queuePrompt({ requireFrame: true });
});
audioUnlock.addEventListener("click", () => {
  if (currentCall) playSpeaker(currentCall);
});
soundPicker.addEventListener("change", () => void selectSoundOutput(soundPicker.value));
function startCamera() {
  cameraRequested = true;
  void updateCamera(true);
}
cameraStart.addEventListener("click", startCamera);
voiceCamera.addEventListener("click", startCamera);
cameraToggle.addEventListener("click", () => {
  cameraRequested = !cameraRequested;
  void updateCamera(true);
});
cameraInputs.forEach((input) => input.addEventListener("change", startCamera));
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
    return Array.isArray(stored) ? stored.filter((item) => typeof item?.id === "string" && Number.isFinite(Date.parse(new Date(item.startedAt))) && Array.isArray(item.turns)) : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  sessions = sessions.slice(0, MAX_SESSIONS);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(sessions.filter((session) => session !== currentCall?.history || session.turns.length)));
  } catch (error) {
    console.warn("Could not save history.", error);
  }
  renderHistory();
}

function newSession() {
  const session = { id: String(Date.now()), startedAt: Date.now(), title: "", turns: [] };
  return session;
}

function recordTurn(session, role, text) {
  if (!session || !text?.trim()) return;
  session.turns.push({ role, text: text.trim(), at: Date.now() });
  if (!session.title && role === "user") session.title = text.trim().slice(0, 40);
  saveHistory();
}

function sessionHash(session) {
  return "#chat/" + encodeURIComponent(session.id);
}

function selectedSession() {
  return sessions.find((session) => session !== currentCall?.history && sessionHash(session) === location.hash);
}

function sessionDate(session) {
  return new Date(session.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function showCameraView() {
  if (selectedSession()) history.back();
  else if (location.hash === "#library" || location.hash.startsWith("#chat/")) location.hash = "chat";
}

function deleteSession(session) {
  if (selectedSession() === session) {
    history.replaceState(null, "", "#chat");
  }
  sessions = sessions.filter((item) => item !== session);
  saveHistory();
  if (!pastChat.hidden && !selectedSession()) syncHistoryView();
}

function syncHistoryView() {
  const session = selectedSession();
  const wasOpen = !pastChat.hidden;
  pastChat.hidden = !session;
  cameraScreen.inert = Boolean(session);
  if (session) {
    if (chatSheet.open) chatSheet.close();
    pastChatTitle.textContent = session.title || "Conversation";
    pastChatDate.textContent = sessionDate(session);
    pastChatDate.dateTime = new Date(session.startedAt).toISOString();
    pastChatEmpty.hidden = session.turns.length > 0;
    pastChatTurns.replaceChildren(...session.turns.map(({ role, text }) => {
      const { row, line } = transcriptRow(role);
      line.textContent = text;
      return row;
    }));
    pastChatTurns.parentElement.scrollTop = 0;
    pastChatTitle.focus({ preventScroll: true });
  } else if (wasOpen && !chat.hidden) {
    (desktop.matches ? callButton : openSidebar).focus();
  }
  renderHistory();
}

function renderHistory() {
  const selected = selectedSession();
  historyEmpty.hidden = sessions.length > 0;
  historyList.replaceChildren(...sessions.map((session) => {
    const row = document.createElement("li");
    row.className = "history-entry";
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = "history-select";
    const isLive = currentCall?.history === session;
    if (selected === session || (isLive && !selected && location.hash !== "#library")) {
      entry.setAttribute("aria-current", "page");
    }
    const label = document.createElement("span");
    label.className = "history-label";
    const title = document.createElement("strong");
    title.textContent = session.title || "Conversation";
    label.append(title);
    if (isLive) {
      const live = document.createElement("span");
      live.className = "history-live";
      live.textContent = "Live";
      label.append(live);
    }
    const meta = document.createElement("small");
    meta.className = "history-meta";
    meta.textContent = sessionDate(session);
    entry.append(label, meta);
    entry.addEventListener("click", () => {
      setSidebar(false);
      if (isLive) showCameraView();
      else if (selectedSession()) {
        history.replaceState(history.state, "", sessionHash(session));
        syncHistoryView();
      } else {
        if (location.hash === "#library") history.pushState(null, "", "#chat");
        location.hash = sessionHash(session);
      }
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon history-delete";
    remove.setAttribute("aria-label", "Delete " + title.textContent);
    remove.textContent = "×";
    remove.addEventListener("click", () => deleteSession(session));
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
  pastChatMenu.setAttribute("aria-expanded", String(open));
  if (open) requestAnimationFrame(() => {
    if (sidebar.classList.contains("is-open")) closeSidebar.focus();
  });
  else if (wasOpen && !desktop.matches) (chat.hidden ? libraryMenu : pastChat.hidden ? openSidebar : pastChatMenu).focus();
}

openSidebar.addEventListener("click", () => setSidebar(true));
pastChatMenu.addEventListener("click", () => setSidebar(true));
backToCamera.addEventListener("click", showCameraView);
pastChatDelete.addEventListener("click", () => {
  const session = selectedSession();
  if (session) deleteSession(session);
});
closeSidebar.addEventListener("click", () => setSidebar(false));
backdrop.addEventListener("click", () => setSidebar(false));
desktop.addEventListener("change", ({ matches }) => {
  if (matches) setSidebar(false);
});
sidebar.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setSidebar(false);
});
newChat.addEventListener("click", () => {
  showCameraView();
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
document.querySelector("#just-chat").addEventListener("click", () => queuePrompt({ greeting: true }));
suggestions.querySelectorAll("button[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    if (demo) return;
    startCamera();
    queuePrompt({ text: button.dataset.prompt, requireFrame: true });
  });
});
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = message.value.trim();
  if (!text || demo) return;
  message.value = "";
  queuePrompt({ text });
});

setupLibrary({ chat, setSidebar });

if (selectedSession() && !history.state?.sidekickConversation) {
  const destination = location.hash;
  history.replaceState(null, "", "#chat");
  history.pushState({ sidekickConversation: true }, "", destination);
}
window.addEventListener("hashchange", () => {
  if (selectedSession()) history.replaceState({ sidekickConversation: true }, "");
  syncHistoryView();
});
syncHistoryView();

void updateCamera();
void refreshSoundOutputs();
renderMemories();

if (demo) {
  demoCamera.src = "demo-viewfinder.jpg";
  demoCamera.hidden = false;
  showCameraMessage("");
  setStatus("Demo preview");
  cameraInputs.forEach((input) => { input.disabled = true; });
  callButton.disabled = true;

  const sample = { lines: new Map() };
  addTranscript(sample, "assistant", "greeting", "What would you like to show me?");
  addTranscript(sample, "user", "question", "How much is the chicken rice?");
  addTranscript(sample, "assistant", "answer", "It’s $4.50. Want me to read the rest of the menu?");
}
