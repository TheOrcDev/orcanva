// Raster helpers shared by the mockup scripts: reading and writing RGBA,
// turning a glass pass into the reflection overlay, and the page shader's
// composite on the CPU, used to check a device's layers by eye. The
// composite itself lives in lib/mockups/raster.ts, which the server's PNG
// export shares.
import sharp from "sharp";

import { FULL_CROP } from "../lib/document/crop";
import type { Point } from "../lib/document/geometry";
import { composeMockup } from "../lib/mockups/raster";
import type { Rgba } from "../lib/mockups/raster";

export { readRgba } from "../lib/mockups/raster";
export type { Rgba } from "../lib/mockups/raster";

// What a render or a generation leaves in renders/<id>/metadata.json.
export interface RenderMetadata {
  width: number;
  height: number;
  corners: [Point, Point, Point, Point];
  screenAspect: number;
}

// The glass pass becomes a white reflection whose opacity follows its
// brightness, as prepare-real-device-mockups.mjs did for Affinity.
export const REFLECTION_STRENGTH = 0.35;

export const writePng = (image: Rgba, file: string) =>
  sharp(image.data, {
    raw: { channels: 4, height: image.height, width: image.width },
  })
    .png()
    .toFile(file);

export const reflection = (glass: Rgba, strength: number): Rgba => {
  const data = Buffer.from(glass.data);
  for (let index = 0; index < data.length; index += 4) {
    const luminance =
      data[index] * 0.2126 +
      data[index + 1] * 0.7152 +
      data[index + 2] * 0.0722;
    data[index + 3] = Math.round(
      (luminance * strength * data[index + 3]) / 255
    );
    data[index] = 255;
    data[index + 1] = 255;
    data[index + 2] = 255;
  }
  return { ...glass, data };
};

// The composite with a screen picture that has the screen's proportions, so
// the crop is all of it (the generator's fit check)
export const compose = (
  base: Rgba,
  mask: Rgba,
  overlay: Rgba,
  screen: Rgba,
  corners: readonly [Point, Point, Point, Point]
): Rgba =>
  composeMockup(
    { corners, screenAspect: screen.width / screen.height },
    base,
    mask,
    overlay,
    screen,
    FULL_CROP
  );
