import { drawCover, isVideoFile, openVideo } from "./collage.js";

const DIMENSIONS = {
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
};
const OUTRO_DURATION = 1.5;
const TITLE_DURATION = 3;
const NARRATION_DELAY = 0.35;
const FADE_DURATION = 0.35;
const FORMATS = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

function wrapLines(context, words, maxWidth) {
  const lines = [];
  let line = words[0];
  for (const word of words.slice(1)) {
    const combined = `${line} ${word}`;
    if (context.measureText(combined).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = combined;
    }
  }
  lines.push(line);
  return lines;
}

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

// Captions are sized from the frame's shorter side and wrapped to 84% of the width.
// Past 5 lines the font shrinks; text is never cut off.
export function layoutCaption(context, text, width, height) {
  const words = text.trim().split(/\s+/);
  const maxWidth = width * 0.84;
  let fontSize = Math.round(Math.min(width, height) * 0.045);
  let lines;
  for (;;) {
    context.font = `bold ${fontSize}px system-ui, sans-serif`;
    lines = wrapLines(context, words, maxWidth);
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    if ((lines.length <= 5 && widest <= maxWidth) || fontSize <= 12) break;
    fontSize -= 2;
  }
  return { lines, fontSize };
}

function drawCaption(context, text, width, height) {
  if (!text?.trim()) return;

  context.save();
  const { lines, fontSize } = layoutCaption(context, text, width, height);
  const spacing = fontSize * 1.25;
  const padX = fontSize * 0.7;
  const padY = fontSize * 0.55;
  const textWidth = Math.max(...lines.map((line) => context.measureText(line).width));
  const boxWidth = textWidth + padX * 2;
  const boxHeight = lines.length * spacing + padY * 2 - (spacing - fontSize);
  const bottom = height * (height > width ? 0.88 : 0.92);
  const boxTop = bottom - boxHeight;
  context.fillStyle = "#140f1fb8";
  roundedRect(context, (width - boxWidth) / 2, boxTop, boxWidth, boxHeight, fontSize * 0.55);
  context.fill();
  context.fillStyle = "#fff";
  context.textAlign = "center";
  context.textBaseline = "top";
  lines.forEach((caption, index) => context.fillText(caption, width / 2, boxTop + padY + index * spacing));
  context.restore();
}

function drawTitle(context, title, image, width, height, theme) {
  if (image) {
    drawCover(context, image, 0, 0, width, height, 1.06);
    context.fillStyle = theme === "bedtime" ? "#2a1d3fcc" : "#120d1db0";
    context.fillRect(0, 0, width, height);
  } else {
    context.fillStyle = "#26183e";
    context.fillRect(0, 0, width, height);
  }
  context.save();
  const fontSize = Math.round(Math.min(width, height) * 0.085);
  context.font = `bold ${fontSize}px Georgia, serif`;
  const lines = wrapLines(context, title.trim().split(/\s+/), width * 0.8);
  const spacing = fontSize * 1.18;
  const top = height / 2 - ((lines.length - 1) * spacing) / 2;
  context.fillStyle = theme === "bedtime" ? "#fff4dc" : "#fff8f0";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.shadowColor = "#0008";
  context.shadowBlur = 12;
  lines.forEach((line, index) => context.fillText(line, width / 2, top + index * spacing, width * 0.9));
  context.restore();
}

function drawSlide(context, slide, elapsed, width, height) {
  const progress = Math.min(1, elapsed / slide.duration);
  const zoom = slide.video ? 1 : 1.035 + 0.12 * progress;
  const pan = slide.video ? 0.5 : slide.index % 2 === 0 ? 0.2 + 0.6 * progress : 0.8 - 0.6 * progress;
  drawCover(context, slide.image, 0, 0, width, height, zoom, pan);
  drawCaption(context, slide.caption, width, height);
}

function drawOutro(context, width, height) {
  const fontSize = Math.round(Math.min(width, height) * 0.076);
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#26183e");
  background.addColorStop(1, "#63468b");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#fff8f0";
  context.font = `bold ${fontSize}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("Made with Sidekick", width / 2, height / 2, width * 0.84);
}

/**
 * Render a video in the browser.
 * Recap options: `scenes` (one per file: {duration, narration?: Blob, sfx?: Blob}) sets each slide's
 * length and mixes its audio; `title` adds a 3 s title card; `music` loops under everything at
 * `musicVolume` with a 2 s fade-in and 3 s fade-out; `resolution: 720` renders at 720p.
 */
export async function makeVideo(files, {
  narrationAudio, captions = [], aspect = "9:16", scenes, title, theme, music, musicVolume = 0.14,
  sfxVolume = 0.2, resolution, onProgress,
} = {}) {
  if (typeof MediaRecorder !== "function" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    throw new Error("This browser does not support MediaRecorder canvas recording.");
  }
  if (!files.length) throw new Error("Add at least one photo or video to make a video.");
  if (!Object.hasOwn(DIMENSIONS, aspect)) throw new Error("Choose a supported video aspect ratio.");

  const canvas = document.createElement("canvas");
  const scale = resolution ? resolution / Math.min(...DIMENSIONS[aspect]) : 1;
  const [width, height] = DIMENSIONS[aspect].map((side) => Math.round(side * scale / 2) * 2);
  const titleDuration = title ? TITLE_DURATION : 0;
  const mixed = Array.isArray(scenes);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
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
    if (narrationAudio || mixed) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("This browser does not support mixing narration audio.");
      audioContext = new AudioContextClass();
      // Start resuming before the first await so a click can unlock Web Audio.
      const resumed = audioContext.resume();
      resumed.catch(() => {});
      audioDestination = audioContext.createMediaStreamDestination();
      if (narrationAudio) {
        const buffer = await audioContext.decodeAudioData(await narrationAudio.arrayBuffer());
        audioSource = audioContext.createBufferSource();
        audioSource.buffer = buffer;
        audioSource.connect(audioDestination);
        narrationDuration = buffer.duration;
      }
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
      const scene = mixed ? scenes[index] : null;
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
      if (scene) {
        slide.duration = Math.max(1, scene.duration);
        if (slide.video) slide.video.loop = true;
      }
      slides.push(slide);
    }

    if (narrationAudio && !mixed) {
      const photos = slides.filter(slide => !slide.video);
      const clipsDuration = slides.reduce((total, slide) => total + (slide.video ? slide.duration : 0), 0);
      if (photos.length) {
        const photoDuration = Math.max(2, (narrationDuration - clipsDuration - OUTRO_DURATION) / photos.length);
        for (const photo of photos) photo.duration = photoDuration;
      }
    }

    // Decode the recap mix up front so playback can be scheduled sample-accurately.
    const mix = [];
    if (mixed) {
      const decode = async (blob) => blob ? audioContext.decodeAudioData(await blob.arrayBuffer()).catch(() => null) : null;
      let offset = titleDuration;
      for (const [index, slide] of slides.entries()) {
        const [narration, sfx] = await Promise.all([decode(scenes[index].narration), decode(scenes[index].sfx)]);
        if (narration) mix.push({ buffer: narration, at: offset + NARRATION_DELAY, gain: 1 });
        if (sfx) mix.push({ buffer: sfx, at: offset, gain: sfxVolume, stop: offset + slide.duration, fade: 0.6 });
        offset += slide.duration;
      }
      const musicBuffer = await decode(music);
      if (musicBuffer) mix.push({ buffer: musicBuffer, at: 0, gain: musicVolume, stop: offset + OUTRO_DURATION, fadeIn: 2, fade: 3, loop: true });
    }

    if (title) drawTitle(context, title, slides[0].image, width, height, theme);
    else drawSlide(context, slides[0], 0, width, height);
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

    const lead = audioContext ? 0.08 : 0;
    const start = performance.now() + lead * 1000;
    audioSource?.start();
    if (mix.length) {
      const base = audioContext.currentTime + lead;
      for (const part of mix) {
        const source = audioContext.createBufferSource();
        source.buffer = part.buffer;
        source.loop = Boolean(part.loop);
        const gain = audioContext.createGain();
        const begin = base + part.at;
        if (part.fadeIn) {
          gain.gain.setValueAtTime(0, begin);
          gain.gain.linearRampToValueAtTime(part.gain, begin + part.fadeIn);
        } else {
          gain.gain.setValueAtTime(part.gain, begin);
        }
        if (part.stop) {
          const end = base + part.stop;
          gain.gain.setValueAtTime(part.gain, Math.max(begin, end - part.fade));
          gain.gain.linearRampToValueAtTime(0, end);
        }
        source.connect(gain).connect(audioDestination);
        source.start(begin);
        if (part.stop) source.stop(base + part.stop + 0.05);
      }
    }
    const total = titleDuration + slides.reduce((sum, slide) => sum + slide.duration, 0) + OUTRO_DURATION;
    let currentIndex = 0;
    let slideStart = titleDuration;
    let endTime = null;
    const timeline = new Promise((resolve, reject) => {
      const render = now => {
        try {
          const elapsed = Math.max(0, (now - start) / 1000);
          onProgress?.(Math.min(1, elapsed / total));
          if (elapsed < titleDuration) {
            drawTitle(context, title, slides[0].image, width, height, theme);
            const fadeStart = titleDuration - FADE_DURATION;
            if (elapsed > fadeStart) {
              context.save();
              context.globalAlpha = (elapsed - fadeStart) / FADE_DURATION;
              drawSlide(context, slides[0], 0, width, height);
              context.restore();
            }
            frame = requestAnimationFrame(render);
            return;
          }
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
            drawOutro(context, width, height);
          } else {
            if (slide.video && !slide.started) {
              slide.started = true;
              slide.video.play().catch(reject);
            }
            const slideTime = Math.max(0, elapsed - slideStart);
            drawSlide(context, slide, slideTime, width, height);
            const nextSlide = slides[currentIndex + 1];
            const fade = Math.min(FADE_DURATION, slide.duration / 2);
            const fadeStart = slide.duration - fade;
            if (nextSlide && slideTime > fadeStart) {
              context.save();
              context.globalAlpha = (slideTime - fadeStart) / fade;
              drawSlide(context, nextSlide, 0, width, height);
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
