import { IMAGE_STYLES, isHexColour } from "../style-options.js";

function luminance(hex) {
  const channels = [1, 3, 5].map(start => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function readableColour(background, preferred) {
  const base = luminance(background);
  const contrast = colour => {
    const foreground = luminance(colour);
    return (Math.max(base, foreground) + 0.05) / (Math.min(base, foreground) + 0.05);
  };
  if (preferred && contrast(preferred) >= 4.5) return preferred;
  return contrast("#000000") >= contrast("#ffffff") ? "#000000" : "#ffffff";
}

export function paletteFor(style) {
  return style?.palette?.filter(isHexColour) || [];
}

export function filterFor(style) {
  const name = style?.imageStyle;
  return Object.hasOwn(IMAGE_STYLES, name) ? IMAGE_STYLES[name] : "none";
}
