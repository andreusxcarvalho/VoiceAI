// Free "painted picture book" look for bedtime recaps when ElevenLabs illustrations
// need a Pro plan. Flat colour regions, warm paper wash, soft cream edges.
// Deliberately no ink/edge lines: they leave specks in foliage and smudge faces.
const PAPER = "#FCF4E4";
const MAX_SIDE = 1280;

function median3(source, width, height) {
  const out = new Uint8ClampedArray(source.length);
  const values = new Uint8Array(9);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const row = Math.min(height - 1, Math.max(0, y + dy)) * width;
          for (let dx = -1; dx <= 1; dx++) {
            const column = Math.min(width - 1, Math.max(0, x + dx));
            // Insertion sort as we go: nine values are cheap to keep ordered.
            let value = source[(row + column) * 4 + channel];
            let slot = count++;
            while (slot > 0 && values[slot - 1] > value) {
              values[slot] = values[slot - 1];
              slot--;
            }
            values[slot] = value;
          }
        }
        out[index + channel] = values[4];
      }
      out[index + 3] = 255;
    }
  }
  return out;
}

function canvas(width, height) {
  const node = document.createElement("canvas");
  node.width = width;
  node.height = height;
  return node;
}

/** @param {Blob} blob a photo or poster frame @returns {Promise<Blob>} painted JPEG */
export async function paintPhoto(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const fit = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(2, Math.round(bitmap.width * fit));
    const height = Math.max(2, Math.round(bitmap.height * fit));

    // 1. Downscale by half, median-smooth three times, posterize to 5 bits.
    const small = canvas(Math.round(width / 2), Math.round(height / 2));
    const smallContext = small.getContext("2d", { willReadFrequently: true });
    smallContext.drawImage(bitmap, 0, 0, small.width, small.height);
    const pixels = smallContext.getImageData(0, 0, small.width, small.height);
    let data = pixels.data;
    for (let pass = 0; pass < 3; pass++) data = median3(data, small.width, small.height);
    for (let index = 0; index < data.length; index += 4) {
      data[index] &= 0xf8;
      data[index + 1] &= 0xf8;
      data[index + 2] &= 0xf8;
    }
    pixels.data.set(data);
    smallContext.putImageData(pixels, 0, 0);

    // 2. Scale back up softly and warm the colour.
    const flat = canvas(width, height);
    const flatContext = flat.getContext("2d");
    flatContext.imageSmoothingQuality = "high";
    flatContext.filter = "blur(0.8px) saturate(1.3) brightness(1.08) contrast(0.9)";
    flatContext.drawImage(small, 0, 0, width, height);
    flatContext.filter = "none";
    // 3. 14% warm paper wash.
    flatContext.globalAlpha = 0.14;
    flatContext.fillStyle = PAPER;
    flatContext.fillRect(0, 0, width, height);
    flatContext.globalAlpha = 1;

    // 4. Soft cream rounded vignette edges.
    const margin = Math.round(Math.min(width, height) * 0.06);
    const mask = canvas(width, height);
    const maskContext = mask.getContext("2d");
    maskContext.filter = `blur(${Math.round(margin * 0.8)}px)`;
    maskContext.fillStyle = "#000";
    maskContext.beginPath();
    maskContext.roundRect(margin, margin, width - margin * 2, height - margin * 2, margin * 2);
    maskContext.fill();
    flatContext.globalCompositeOperation = "destination-in";
    flatContext.drawImage(mask, 0, 0);

    const page = canvas(width, height);
    const pageContext = page.getContext("2d");
    pageContext.fillStyle = PAPER;
    pageContext.fillRect(0, 0, width, height);
    pageContext.drawImage(flat, 0, 0);
    return await new Promise((resolve, reject) => page.toBlob(
      (result) => result ? resolve(result) : reject(new Error("Could not paint this photo.")), "image/jpeg", 0.9,
    ));
  } finally {
    bitmap.close();
  }
}
