import { parseHex } from "@/lib/document/color";
import type { Rgba } from "@/lib/document/color";
import { lru } from "@/lib/lru";

const TRANSPARENT: Rgba = [0, 0, 0, 0];
// Colours that aren't hex, read once each; only the ones used lately are
// kept, since any CSS colour string can arrive (plan 06). A miss costs a
// one-pixel canvas read.
const COLOR_LIMIT = 256;
const resolved = lru<string, Rgba>(COLOR_LIMIT);

// The pickers store hex; any other CSS colour (an older or hand-made row)
// is read back from a one-pixel canvas, once per colour
export const effectRgba = (color: string): Rgba => {
  const hex = parseHex(color);
  if (hex) {
    return hex;
  }
  const known = resolved.get(color);
  if (known) {
    return known;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return TRANSPARENT;
  }
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(
    0,
    0,
    1,
    1
  ).data;
  const rgba: Rgba = [red, green, blue, alpha];
  resolved.set(color, rgba);
  return rgba;
};
