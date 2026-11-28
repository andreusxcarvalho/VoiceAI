import { drawCover, isVideoFile, openVideo } from "./collage.js";

import { filterFor, paletteFor, readableColour } from "./theme.js";

const DIMENSIONS = {
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
};
const OUTRO_DURATION = 1.5;
const FADE_DURATION = 0.35;
const FORMATS = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

function drawCaption(context, text, width, height, colour) {
  if (!text?.trim()) return;

  const fontSize = 54;
  const maxWidth = width * 0.84;
  context.save();
  context.font = `bold ${fontSize}px system-ui, sans-serif`;
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = words.shift();
  for (const word of words) {
    const combined = `${line} ${word}`;
    if (context.measureText(combined).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = combined;
    }
  }
  lines.push(line);
  if (lines.length > 3) lines.splice(2, lines.length, `${lines[2]}…`);

  const bottom = height - height * 0.1;
  const spacing = fontSize * 1.16;
  const top = bottom - (lines.length - 1) * spacing;
  const shade = context.createLinearGradient(0, top - 150, 0, height);
  shade.addColorStop(0, "#15112400");
  shade.addColorStop(1, "#151124d9");
  context.fillStyle = shade;
  context.fillRect(0, top - 150, width, height - top + 150);
  context.fillStyle = colour || "#fff";
  context.strokeStyle = "#151124";
  context.lineWidth = 5;
  context.lineJoin = "round";
  context.shadowColor = "#000";
  context.shadowBlur = 10;
  context.shadowOffsetY = 3;
  context.textAlign = "center";
  lines.forEach((caption, index) => {
    const y = top + index * spacing;
    if (colour) context.strokeText(caption, width / 2, y, maxWidth);
    context.fillText(caption, width / 2, y, maxWidth);
  });
  context.restore();
}

function drawSlide(context, slide, elapsed, width, height, treatment) {
  const progress = Math.min(1, elapsed / slide.duration);
  const zoom = slide.video ? 1 : 1.035 + 0.12 * progress;
  const pan = slide.video ? 0.5 : slide.index % 2 === 0 ? 0.2 + 0.6 * progress : 0.8 - 0.6 * progress;
  context.filter = treatment.filter;
  drawCover(context, slide.image, 0, 0, width, height, zoom, pan);
  context.filter = "none";
  drawCaption(context, slide.caption, width, height, treatment.caption);
}

function drawOutro(context, width, height, treatment) {
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, treatment.outroStart);
  background.addColorStop(1, treatment.outroEnd);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = treatment.outroInk;
  context.strokeStyle = treatment.outroInk === "#000000" ? "#ffffff" : "#000000";
  context.lineWidth = 4;
  context.lineJoin = "round";
  context.font = "bold 82px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  if (treatment.outroStroke) context.strokeText("Made with Sidekick", width / 2, height / 2, width * 0.84);
  context.fillText("Made with Sidekick", width / 2, height / 2, width * 0.84);
}

export async function makeVideo(files, { narrationAudio, captions = [], aspect = "9:16", style } = {}) {
  if (typeof MediaRecorder !== "function" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    throw new Error("This browser does not support MediaRecorder canvas recording.");
  }
  if (!files.length) throw new Error("Add at least one photo or video to make a video.");
  if (!Object.hasOwn(DIMENSIONS, aspect)) throw new Error("Choose a supported video aspect ratio.");

  const canvas = document.createElement("canvas");
  const [width, height] = DIMENSIONS[aspect];
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  const [background, accent, text, , caption] = paletteFor(style);
  const treatment = {
    filter: filterFor(style),
    caption: caption || accent || background,
    outroStart: background || "#26183e",
    outroEnd: accent || background || "#63468b",
    outroInk: background ? readableColour(background, text) : "#fff8f0",
    outroStroke: Boolean(background),
  };
  const slides = [];
  let audioContext;
  let audioSource;
  let narrationDuration;
  let audioDestination;
  let stream;
  let recorder;
  let frame;
  let recording;

  try {
    if (narrationAudio) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("This browser does not support mixing narration audio.");
      audioContext = new AudioContextClass();
      // Start resuming before the first await so a click can unlock Web Audio.
      const resumed = audioContext.resume();
      resumed.catch(() => {});
      const buffer = await audioContext.decodeAudioData(await narrationAudio.arrayBuffer());
      audioDestination = audioContext.createMediaStreamDestination();
      audioSource = audioContext.createBufferSource();
      audioSource.buffer = buffer;
      audioSource.connect(audioDestination);
      narrationDuration = buffer.duration;
      if (audioContext.state === "suspended") {
        let timeout;
        try {
          await Promise.race([resumed, new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Start the video export with a click to enable narration.")), 2000);
          })]);
        } finally {
          clearTimeout(timeout);
        }
      } else {
        await resumed;
      }
    }

    for (const [index, file] of files.entries()) {
      const slide = { index, caption: captions[index] };
      if (isVideoFile(file)) {
        const source = await openVideo(file);
        const duration = source.video.duration;
        Object.assign(slide, source, {
          image: source.video,
          duration: Number.isFinite(duration) && duration > 0 ? Math.min(4, duration) : 4,
        });
      } else {
        const image = await createImageBitmap(file);
        Object.assign(slide, { image, close: () => image.close(), duration: 3 });
      }
      slides.push(slide);
    }

    if (narrationAudio) {
      const photos = slides.filter(slide => !slide.video);
      const clipsDuration = slides.reduce((total, slide) => total + (slide.video ? slide.duration : 0), 0);
      if (photos.length) {
        const photoDuration = Math.max(2, (narrationDuration - clipsDuration - OUTRO_DURATION) / photos.length);
        for (const photo of photos) photo.duration = photoDuration;
      }
    }

    drawSlide(context, slides[0], 0, width, height, treatment);
    stream = canvas.captureStream(30);
    for (const track of audioDestination?.stream.getAudioTracks() ?? []) stream.addTrack(track);
    const mimeType = FORMATS.find(format => MediaRecorder.isTypeSupported(format));
    if (!mimeType) throw new Error("This browser has no supported WebM or MP4 recording format.");

    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
    const chunks = [];
    recording = new Promise((resolve, reject) => {
      recorder.addEventListener("dataavailable", ({ data }) => {
        if (data.size) chunks.push(data);
      });
      recorder.addEventListener("error", event => {
        reject(event.error || new Error("Video recording failed."));
      }, { once: true });
      recorder.addEventListener("stop", () => {
        if (chunks.length) resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
        else reject(new Error("Video recording produced no data."));
      }, { once: true });
    });
    recording.catch(() => {});
    recorder.start(250);

    const start = performance.now();
    audioSource?.start();
    let currentIndex = 0;
    let slideStart = 0;
    let endTime = null;
    const timeline = new Promise((resolve, reject) => {
      const render = now => {
        try {
          const elapsed = (now - start) / 1000;
          while (slides[currentIndex] && elapsed >= slideStart + slides[currentIndex].duration) {
            slides[currentIndex].video?.pause();
            slideStart += slides[currentIndex].duration;
            currentIndex++;
          }

          const slide = slides[currentIndex];
          if (!slide) {
            endTime ??= now + OUTRO_DURATION * 1000;
            if (now >= endTime) {
              resolve();
              return;
            }
            drawOutro(context, width, height, treatment);
          } else {
            if (slide.video && !slide.started) {
              slide.started = true;
              slide.video.play().catch(reject);
            }
            const slideTime = Math.max(0, elapsed - slideStart);
            drawSlide(context, slide, slideTime, width, height, treatment);
            const nextSlide = slides[currentIndex + 1];
            const fade = Math.min(FADE_DURATION, slide.duration / 2);
            const fadeStart = slide.duration - fade;
            if (nextSlide && slideTime > fadeStart) {
              context.save();
              context.globalAlpha = (slideTime - fadeStart) / fade;
              drawSlide(context, nextSlide, 0, width, height, treatment);
              context.restore();
            }
          }
          frame = requestAnimationFrame(render);
        } catch (error) {
          reject(error);
        }
      };
      render(start);
    });

    await Promise.race([timeline, recording]);
    if (recorder.state !== "inactive") recorder.stop();
    return await recording;
  } finally {
    cancelAnimationFrame(frame);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    for (const track of stream?.getTracks() ?? []) track.stop();
    for (const track of audioDestination?.stream.getTracks() ?? []) track.stop();
    if (audioContext && audioContext.state !== "closed") await audioContext.close();
    for (const slide of slides) slide.close();
  }
}
