import { filterFor, paletteFor, readableColour } from "./theme.js";

const WIDTH = 2048;
const MARGIN = 64;
const GUTTER = 32;

export function isVideoFile(file) {
  return file.type.startsWith("video/") || (!file.type && /\.(mp4|mov|m4v|webm|ogv)$/i.test(file.name));
}

export function drawCover(context, image, x, y, width, height, zoom = 1, pan = 0.5) {
  const sourceWidth = image.videoWidth || image.width;
  const sourceHeight = image.videoHeight || image.height;
  const scale = Math.max(width / sourceWidth, height / sourceHeight) * zoom;
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  context.drawImage(
    image, (sourceWidth - cropWidth) * pan, (sourceHeight - cropHeight) / 2,
    cropWidth, cropHeight, x, y, width, height,
  );
}

export async function openVideo(file) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };

  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await new Promise((resolve, reject) => {
      const events = new AbortController();
      video.addEventListener("loadeddata", () => {
        events.abort();
        resolve();
      }, { signal: events.signal });
      video.addEventListener("error", () => {
        events.abort();
        reject(new Error(`Could not open ${file.name}.`));
      }, { signal: events.signal });
      video.src = url;
    });
    return { video, close };
  } catch (error) {
    close();
    throw error;
  }
}

async function openFrame(file) {
  if (!isVideoFile(file)) {
    const image = await createImageBitmap(file);
    return { image, close: () => image.close() };
  }

  const { video, close } = await openVideo(file);
  try {
    const timestamp = Number.isFinite(video.duration) ? Math.min(1, Math.max(0, video.duration - 0.04)) : 1;
    if (timestamp > 0) {
      await new Promise((resolve, reject) => {
        const events = new AbortController();
        video.addEventListener("seeked", () => {
          events.abort();
          resolve();
        }, { signal: events.signal });
        video.addEventListener("error", () => {
          events.abort();
          reject(new Error(`Could not read a frame from ${file.name}.`));
        }, { signal: events.signal });
        video.currentTime = timestamp;
      });
    }
    return { image: video, close };
  } catch (error) {
    close();
    throw error;
  }
}

function grid(count, inset, gap, width = WIDTH - inset * 2) {
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  gap = Math.min(gap, width / columns * 0.18);
  const size = (width - (columns - 1) * gap) / columns;
  const tiles = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, count - row * columns);
    return {
      x: inset + (columns - inRow) * (size + gap) / 2 + (index % columns) * (size + gap),
      y: inset + row * (size + gap),
      width: size,
      height: size,
    };
  });
  return { tiles, height: Math.ceil(inset * 2 + rows * size + (rows - 1) * gap) };
}

function mosaic(count) {
  if (count === 1) return grid(count, MARGIN, GUTTER);
  const heroWidth = 1176;
  const railStart = MARGIN + heroWidth + GUTTER;
  const railWidth = WIDTH - MARGIN - railStart;
  const rail = grid(count - 1, 0, GUTTER, railWidth);
  const height = Math.max(rail.height, 900);
  const scale = height / rail.height;

  return {
    height: height + MARGIN * 2,
    tiles: [
      { x: MARGIN, y: MARGIN, width: heroWidth, height },
      ...rail.tiles.map(tile => ({
        x: railStart + tile.x,
        y: MARGIN + tile.y * scale,
        width: tile.width,
        height: tile.height * scale,
      })),
    ],
  };
}

function drawPolaroid(context, image, tile, file, index, frameColour, ink, filter) {
  const { x, y, width, height } = tile;
  const frame = width * 0.055;
  const caption = width * 0.15;
  const angle = [-5, 4, -3, 6, -4, 2][index % 6];
  const date = new Date(file.lastModified).toLocaleDateString(undefined, { dateStyle: "medium" });

  context.save();
  context.translate(x + width / 2, y + height / 2);
  context.rotate(angle * Math.PI / 180);
  context.fillStyle = frameColour;
  context.shadowColor = "#4b281c44";
  context.shadowBlur = width * 0.05;
  context.shadowOffsetY = width * 0.023;
  context.fillRect(-width / 2, -height / 2, width, height);
  context.shadowColor = "transparent";
  context.filter = filter;
  drawCover(context, image, -width / 2 + frame, -height / 2 + frame, width - 2 * frame, height - frame - caption);
  context.filter = "none";
  context.fillStyle = ink;
  context.font = `${frame * 0.8}px Georgia`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(date, 0, height / 2 - caption / 2, width - 2 * frame);
  context.restore();
}

export async function makeCollage(files, { layout = "grid", style } = {}) {
  if (!files.length) throw new Error("Add at least one photo or video to make a collage.");
  if (!["grid", "polaroid", "mosaic"].includes(layout)) throw new Error("Choose a collage layout.");

  const polaroid = layout === "polaroid";
  const { tiles, height } = layout === "mosaic"
    ? mosaic(files.length)
    : grid(files.length, polaroid ? 132 : MARGIN, polaroid ? 78 : GUTTER);

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const [background, frame, text] = paletteFor(style);
  const frameColour = frame || "#fffcf8";
  const ink = frame ? readableColour(frame, text) : "#5d4b42";
  const filter = filterFor(style);
  context.fillStyle = background || (polaroid ? "#edcab2" : "#f4ede7");
  context.fillRect(0, 0, WIDTH, height);

  for (const [index, file] of files.entries()) {
    const { image, close } = await openFrame(file);
    try {
      const tile = tiles[index];
      if (polaroid) {
        drawPolaroid(context, image, tile, file, index, frameColour, ink, filter);
      } else {
        const border = frame ? 6 : 0;
        if (border) {
          context.fillStyle = frameColour;
          context.fillRect(tile.x, tile.y, tile.width, tile.height);
        }
        context.filter = filter;
        drawCover(context, image, tile.x + border, tile.y + border, tile.width - 2 * border, tile.height - 2 * border);
        context.filter = "none";
      }
    } finally {
      close();
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not export the collage.")), "image/png");
  });
}
