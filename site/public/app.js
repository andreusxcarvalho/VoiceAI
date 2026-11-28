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
const SCRAPBOOK_KEY = "jalan.scrapbook";
const MAX_MEMORIES = 20;
const JPEG_PREFIX = "data:image/jpeg;base64,";

const callButton = document.querySelector("#call");
const lookButton = document.querySelector("#look");
const status = document.querySelector("#status");
const video = document.querySelector("#phone-camera");
const image = document.querySelector("#xiao-camera");
const cameraMessage = document.querySelector("#camera-message");
const cameraInputs = document.querySelectorAll('input[name="camera"]');
const speaker = document.querySelector("#speaker");
const transcript = document.querySelector("#transcript");
const transcriptEmpty = document.querySelector("#transcript-empty");
const scrapbook = document.querySelector("#memories");
const scrapbookEmpty = document.querySelector("#scrapbook-empty");
const canvas = document.createElement("canvas");
const context = canvas.getContext("2d");

let currentCall = null;
let camera = null;
let memories = loadMemories();

function setStatus(message, state = "live") {
  status.textContent = message;
  status.dataset.state = state;
}

function showCameraMessage(message) {
  cameraMessage.textContent = message;
  cameraMessage.hidden = !message;
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

async function updateCamera() {
  const source = document.querySelector('input[name="camera"]:checked').value;
  const usePhone = source === "phone" && Boolean(currentCall?.mic);
  if (camera?.source === source && camera.usePhone === usePhone) return;

  clearTimeout(camera?.timer);
  stopTracks(camera?.stream);
  video.srcObject = null;
  video.hidden = true;
  image.hidden = true;
  image.removeAttribute("src");

  const preview = { source, usePhone };
  camera = preview;
  if (source === "xiao") {
    showCameraMessage("Waiting for the XIAO camera…");
    pollImage(preview);
    return;
  }
  if (!usePhone) {
    showCameraMessage("Start Jalan to turn on your camera.");
    return;
  }

  showCameraMessage("Opening your camera…");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    if (camera !== preview) {
      stopTracks(stream);
      return;
    }
    preview.stream = stream;
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (camera === preview) showCameraMessage("");
  } catch (error) {
    if (camera !== preview) return;
    stopTracks(preview.stream);
    video.srcObject = null;
    video.hidden = true;
    showCameraMessage("Phone camera unavailable. You can still talk to Jalan.");
    setStatus("Phone camera unavailable. " + error.message, "error");
  }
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

function attachFrame(call) {
  const now = performance.now();
  if (now - call.frameTime < FRAME_INTERVAL_MS) return call.frameCamera === camera;

  const dataChannelLimit = call.peer.sctp?.maxMessageSize || 65_536;
  const imageUrl = captureFrame(Math.min(dataChannelLimit, 131_072) - 512);
  if (!imageUrl) return false;
  if (!send(call, {
    type: EVENT.createItem,
    item: {
      type: ITEM.message,
      role: "user",
      content: [{ type: ITEM.image, image_url: imageUrl }],
    },
  })) return false;

  call.frameTime = now;
  call.frameCamera = camera;
  return true;
}

function addTranscript(call, role, id, text, append = false) {
  let line = call.lines.get(id);
  if (!line) {
    const row = document.createElement("li");
    row.dataset.role = role;
    const name = document.createElement("strong");
    name.textContent = role === "user" ? "You" : "Jalan";
    line = document.createElement("p");
    row.append(name, line);
    transcript.append(row);
    transcriptEmpty.hidden = true;
    call.lines.set(id, line);
  }
  line.textContent = append ? line.textContent + text : text;
  transcript.scrollTop = transcript.scrollHeight;
}

function askForLook(call) {
  if (call.responseId || call.waitingForResponse || call.runningTools) {
    call.queuedLook = true;
    setStatus("Look queued");
    return;
  }

  call.queuedLook = false;
  try {
    if (!attachFrame(call)) {
      setStatus("Camera view unavailable. Try Look again when the preview is ready.", "error");
      return;
    }
    const text = "What am I looking at?";
    send(call, {
      type: EVENT.createItem,
      item: {
        type: ITEM.message,
        role: "user",
        content: [{ type: ITEM.text, text }],
      },
    });
    if (requestResponse(call)) addTranscript(call, "user", Symbol("look"), text);
  } catch (error) {
    setStatus("Could not capture an image. " + error.message, "error");
  }
}

function requestResponse(call) {
  call.waitingForResponse = send(call, { type: EVENT.createResponse });
  if (call.waitingForResponse) setStatus("Thinking…");
  return call.waitingForResponse;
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
    const card = document.createElement("li");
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
    card.append(photo, label, caption, time);
    scrapbook.append(card);
  }
}

function saveMemory({ label, caption }) {
  if (typeof label !== "string" || typeof caption !== "string" || !label.trim() || !caption.trim()) {
    return { error: "A label and caption are required" };
  }
  const photo = captureFrame();
  if (!photo) return { error: "Camera view unavailable" };
  const memory = {
    label: label.trim(),
    caption: caption.trim(),
    image: photo,
    time: new Date().toISOString(),
  };
  memories = [memory, ...memories].slice(0, MAX_MEMORIES);
  renderMemories();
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
    setStatus(response.status_details?.error?.message || "Jalan's response was interrupted.", "error");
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
  if (call.queuedLook && !call.runningTools) askForLook(call);
}

async function handleEvent(call, event) {
  switch (event.type) {
    case EVENT.sessionCreated:
      break;
    case EVENT.speechStarted:
      setStatus("Listening…");
      try {
        attachFrame(call);
      } catch (error) {
        setStatus("Could not capture an image. " + error.message, "error");
      }
      break;
    case EVENT.speechStopped:
      setStatus("Thinking…");
      break;
    case EVENT.userDelta:
      addTranscript(call, "user", event.item_id, event.delta, true);
      break;
    case EVENT.userDone:
      addTranscript(call, "user", event.item_id, event.transcript);
      break;
    case EVENT.userFailed:
      setStatus(event.error?.message || "Could not transcribe your speech.", "error");
      break;
    case EVENT.assistantDelta:
      addTranscript(call, "assistant", event.item_id, event.delta, true);
      break;
    case EVENT.assistantDone:
      addTranscript(call, "assistant", event.item_id, event.transcript);
      break;
    case EVENT.playbackStarted:
      setStatus("Jalan is speaking…");
      break;
    case EVENT.playbackStopped:
    case EVENT.playbackCleared:
      if (status.dataset.state === "live") setStatus("Listening");
      break;
    case EVENT.responseCreated:
      call.waitingForResponse = false;
      call.responseId = event.response.id;
      break;
    case EVENT.responseDone:
      await finishResponse(call, event.response);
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
  call.channel?.close();
  call.peer?.close();
  stopTracks(call.mic);
  speaker.srcObject = null;
  callButton.textContent = "Start";
  lookButton.disabled = true;
  setStatus(message, state);
  void updateCamera();
}

async function startCall() {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    setStatus("Open Jalan over HTTPS in a browser with microphone access.", "error");
    return;
  }

  const call = {
    abort: new AbortController(),
    frameTime: -Infinity,
    lines: new Map(),
  };
  currentCall = call;
  callButton.textContent = "Stop";
  setStatus("Connecting…", "connecting");

  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (currentCall !== call) {
      stopTracks(mic);
      return;
    }
    call.mic = mic;
    void updateCamera();
    call.connectionTimer = setTimeout(() => {
      if (currentCall === call) stopCall("Connection timed out. Tap Start to retry.", "error");
    }, 25_000);

    const { signal } = call.abort;
    const session = await fetch(API.session, { method: "POST", signal });
    const { value, error } = await session.json();
    if (!session.ok || !value) throw new Error(error || "Could not start the voice session.");
    if (currentCall !== call) return;

    const peer = new RTCPeerConnection();
    call.peer = peer;
    peer.ontrack = ({ streams, track }) => {
      if (currentCall !== call) return;
      speaker.srcObject = streams[0] || new MediaStream([track]);
      speaker.play().catch(() => {
        if (currentCall === call) setStatus("Tap Look to enable Jalan's audio.", "error");
      });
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
      lookButton.disabled = false;
      setStatus("Listening");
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
  if (!currentCall) return;
  if (speaker.srcObject && speaker.paused) speaker.play().catch(console.warn);
  askForLook(currentCall);
});
cameraInputs.forEach((input) => input.addEventListener("change", updateCamera));
window.addEventListener("pagehide", () => {
  stopCall();
  clearTimeout(camera?.timer);
  camera = null;
});
window.addEventListener("pageshow", updateCamera);

void updateCamera();
renderMemories();
