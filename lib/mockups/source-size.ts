import type { Size } from "@/lib/document/geometry";

const length = (value: number | SVGAnimatedLength) =>
  typeof value === "number" ? value : value.baseVal.value;

// A picture's own pixel size, whatever kind of source it is
export const sourceSize = (source: CanvasImageSource): Size => {
  if ("naturalWidth" in source) {
    return { height: source.naturalHeight, width: source.naturalWidth };
  }
  if ("videoWidth" in source) {
    return { height: source.videoHeight, width: source.videoWidth };
  }
  if ("displayWidth" in source) {
    return { height: source.displayHeight, width: source.displayWidth };
  }
  return { height: length(source.height), width: length(source.width) };
};

// `size` scaled down to fit `maxSide` on its long side, or as it is
export const fitInside = (size: Size, maxSide: number): Size => {
  const long = Math.max(size.width, size.height);
  if (long <= maxSide) {
    return size;
  }
  const scale = maxSide / long;
  return {
    height: Math.max(1, Math.round(size.height * scale)),
    width: Math.max(1, Math.round(size.width * scale)),
  };
};
