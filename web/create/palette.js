// Seed each cluster with the pixel farthest from its nearest existing centre.
function distance(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

export function sampleColours(image) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 24;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, 24, 24);
  const { data } = context.getImageData(0, 0, 24, 24);
  const pixels = [];
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] > 127) pixels.push([data[offset], data[offset + 1], data[offset + 2]]);
  }
  return pixels;
}

export function dominantColours(pixels) {
  if (!pixels.length) return [];
  const centres = [pixels[Math.floor(pixels.length / 2)]];
  while (centres.length < 5) {
    let farthest = pixels[0];
    let largest = -1;
    for (const pixel of pixels) {
      const nearest = Math.min(...centres.map(centre => distance(pixel, centre)));
      if (nearest > largest) {
        farthest = pixel;
        largest = nearest;
      }
    }
    centres.push(farthest);
  }

  let counts;
  for (let pass = 0; pass < 8; pass++) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const pixel of pixels) {
      let nearest = 0;
      for (let index = 1; index < centres.length; index++) {
        if (distance(pixel, centres[index]) < distance(pixel, centres[nearest])) nearest = index;
      }
      counts[nearest]++;
      for (let channel = 0; channel < 3; channel++) sums[nearest][channel] += pixel[channel];
    }
    for (let index = 0; index < centres.length; index++) {
      if (counts[index]) centres[index] = sums[index].map(total => total / counts[index]);
    }
  }

  return centres.map((colour, index) => ({ colour, count: counts[index] }))
    .sort((a, b) => b.count - a.count)
    .map(({ colour }) => "#" + colour.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join(""));
}
