// STUB
export async function makeCollage(files, { layout }) {
  const images = await Promise.all(files.map((file) => createImageBitmap(file)));
  const columns = Math.ceil(Math.sqrt(images.length));
  const tile = 300;
  const gap = layout === "mosaic" ? 0 : 12;
  const canvas = document.createElement("canvas");
  canvas.width = columns * tile + (columns + 1) * gap;
  const rows = Math.ceil(images.length / columns);
  canvas.height = rows * tile + (rows + 1) * gap;
  const context = canvas.getContext("2d");
  context.fillStyle = "#e9eee6";
  context.fillRect(0, 0, canvas.width, canvas.height);
  images.forEach((image, index) => {
    const x = (index % columns) * (tile + gap) + gap;
    const y = Math.floor(index / columns) * (tile + gap) + gap;
    const polaroid = layout === "polaroid";
    if (polaroid) {
      context.fillStyle = "#fff";
      context.fillRect(x, y, tile, tile);
    }
    const size = polaroid ? tile - 32 : tile;
    const crop = Math.min(image.width, image.height);
    context.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop,
      x + (polaroid ? 16 : 0), y + (polaroid ? 12 : 0), size, size);
    image.close();
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not export the collage.")), "image/png");
  });
}
