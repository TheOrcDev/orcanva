// Makes a device's layers with Nano Banana 3 instead of Blender. The model
// draws the scene with the display as one flat chroma-green panel on a
// transparent background; everything the page needs to be exact is measured
// here, not trusted to the model:
//
// - the mask is the green, keyed per pixel, so it follows the model's
//   bezels and anything in front of the screen;
// - the corners are four straight lines fitted to the mask's edges, and the
//   picture is rejected if the edges are not straight enough for the page's
//   homography, or the screen is cut off by the frame;
// - a second request repaints only the screen, as switched-off glass, which
//   becomes the base under the picture and the glass pass for the reflection,
//   and is rejected if it is still green or moved anything else.
//
// Writes source.png, screen-off.png (the repaint), base.png, mask.png,
// glass.png, metadata.json, generation.json, fit.png (the fitted screen over
// the base) and mockup.png (the page's composite with the sample screen) to
// design/device-mockups/renders/<id>. Then add the printed line to
// design/device-mockups/catalog.json and run `pnpm mockups:build <id>`.
//
//   GEMINI_API_KEY=… pnpm mockups:generate <id>
//     [--prompt file]     scene prompt; default design/device-mockups/prompts/<id>.txt
//     [--aspect 3:4]      the model's aspect ratio for a new scene
//     [--source file]     key and fit this picture instead of generating one
//     [--regenerate]      draw a new scene even if renders/<id>/source.png exists
//     [--repaint]         repaint the screen even if screen-off.png fits the scene
//     [--occluded]        something covers part of the screen; skip the fill check
//     [--screen-aspect n] the screen's width / height (0.47 or 8/17); needed
//                         when the view is angled, where the measured one is wrong
//     [--label text]      the device's button label in the printed line
//     [--turn n]          turn the picture n quarter turns clockwise when the
//                         guessed top (see fit.png's larger ring) is wrong
//
// Nothing in the folder changes until the scene and its repaint both pass. A
// rejected drawing stays in source.next.png, and the next run without
// --regenerate refits it (say with --occluded) rather than drawing again; a
// rejected repaint stays in screen-off.next.png. A repaint is only reused for
// the scene it was made from.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import sharp from "sharp";

import type { Point } from "../lib/document/geometry";
import {
  REFLECTION_STRENGTH,
  compose,
  readRgba,
  reflection,
  writePng,
} from "./mockup-raster";
import type { RenderMetadata, Rgba } from "./mockup-raster";

const ROOT = path.join(import.meta.dirname, "..");
const DESIGN = path.join(ROOT, "design/device-mockups");
const RENDERS = path.join(DESIGN, "renders");

const MODEL = "gemini-nano-banana-3";
const ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const IMAGE_SIZE = "2K";
const DEFAULT_ASPECT = "3:4";
// Google: complex requests can take minutes.
const REQUEST_TIMEOUT = 400_000;
const RETRY_DELAY = 5000;

// The page's images match the Blender renders' long side.
const OUTPUT_LONG_SIDE = 1600;

// The model's "transparent" background is mostly clean: reject a scene that
// is not, and clear the faint speckle it leaves away from the subject (the
// largest region at least half opaque, grown by SUBJECT_GROW).
const MIN_TRANSPARENT_SHARE = 0.1;
const SUBJECT_ALPHA = 128;
const SUBJECT_GROW = 3;
// The model leaves alpha a step or two short of opaque inside the subject;
// taken as opaque, or a screen pixel there would leave no base under it.
const OPAQUE_SNAP = 248;

// Greenness is G - max(R, B): the panel's on the panel, 0 on any grey, and
// t times the panel's for the panel blended with a grey at t, which is what
// the display's anti-aliased edge against the bezel is. Below FLOOR is the
// model's noise.
const GREEN_FLOOR = 24;
// The panel is measured from its own pixels: those above HALF.
const GREEN_HALF = 128;
const PANEL_SHARE = 0.97;
// The screen is fully covered INNER px inside its edge, whatever shading the
// model put on the green; a panel shaded more than UNEVEN is reported.
const INNER = 2;
const UNEVEN = 0.9;
// The screen must be at least this share of the picture.
const MIN_SCREEN_SHARE = 0.01;
// A second piece of green larger than this share of the screen means the
// screen is split (or there is other green in the scene).
const MAX_SPLIT_SHARE = 0.02;

// The fit: points within EDGE_BAND px of a side, away from its rounded
// corners by CORNER_SKIP of its length, belong to it.
const EDGE_BAND = 3;
const CORNER_SKIP = 0.15;
const OUTLIER = 1.5;
const MIN_CANDIDATES = 10;
// Rejections: a side that bends (judged on every boundary point nearest it,
// not only those near the first guess), mask outside the quad, a quad much
// larger than the mask (beyond its rounded corners), or too little of a
// side to fit.
const MAX_SIDE_RMS = 0.8;
const MAX_BEND_P95 = 1.2;
const MAX_BEND = 2.5;
// With something over the screen, only points this near the line count.
const OCCLUDED_BAND = 6;
const MAX_OUTSIDE_SHARE = 0.001;
const MAX_EMPTY_SHARE = 0.03;
const MIN_SUPPORT = 0.3;
// Which pair of sides is the top is a guess when they are this close, or
// when the device lies within SIDEWAYS_DEGREES of sideways.
const AMBIGUOUS_SIDES = 0.1;
const SIDEWAYS_DEGREES = 20;
// With --occluded, the fit may cover no more than this share of bezel (or
// background) away from its sides: pixels EXPOSED_MARGIN px inside, within
// BEZEL_LIKE (RGB distance) of the bezel colour read BEZEL_NEAR to BEZEL_FAR
// px outside the sides.
const MAX_EXPOSED_SHARE = 0.001;
const EXPOSED_MARGIN = 2;
const BEZEL_NEAR = 3;
const BEZEL_FAR = 6;
const BEZEL_LIKE = 30;

// The repaint: its mask is the screen grown by MASK_GROW; afterwards no
// more than GLASS_GREEN_SHARE of the screen may still be clearly green, and
// the subject away from the screen must not have moved.
const MASK_GROW = 4;
const EDIT_BACKGROUND = "#808080";
const GLASS_GREEN = 48;
const MAX_GLASS_GREEN_SHARE = 0.002;
const UNMOVED_MARGIN = 8;
const MAX_REPAINT_DRIFT = 6;
// Soft key alpha is kept within ALPHA_GROW px of the screen for finding it,
// and green spill taken out of the bezel within SPILL_GROW px.
const ALPHA_GROW = 2;
const SPILL_GROW = 5;
// The edge is matted within MATTE_BAND px of the screen, from colours read
// within LOCAL_RADIUS (or FAR_RADIUS) px. The base under the edge is the
// unmixed colour at low coverage and the colour in front as read nearby at
// high coverage (between TRUST_UNMIX and TRUST_FRONT it blends), and the
// unmix never divides by less than 1 - SURE; below MIN_CONTRAST (squared RGB distance) the panel and
// what is in front are too alike to measure between, and the key is used.
const MATTE_BAND = 3;
const LOCAL_RADIUS = 8;
const FAR_RADIUS = 20;
const SURE = 0.9;
const TRUST_UNMIX = 0.2;
const TRUST_FRONT = 0.6;
const MIN_CONTRAST = 900;
// A pixel further than this share of the contrast off the line from F to P
// is not a mix of the two.
const MAX_RESIDUAL = 0.25;

const GLASS_PROMPT = `Edit only the white area of the mask, which is the device's display. The display is switched off: replace the flat green with powered-off glossy black glass, almost black, with one very soft, faint diagonal reflection of a large studio softbox across its upper part. Do not change the black bezel around the display or the device's frame. No green at all, no interface, no text, no icons, no notch. Leave every pixel outside the mask exactly as it is, including the transparent background.`;

type Quad = [Point, Point, Point, Point];
type Kind = "phone" | "laptop";

interface Line {
  // A point on the line and its unit direction.
  origin: Point;
  direction: Point;
}

interface Interaction {
  id: string;
  status?: string;
  steps?: {
    type: string;
    content?: { type: string; data?: string; text?: string }[];
  }[];
}

interface Generation {
  scene?: {
    aspectRatio?: string;
    from?: string;
    interaction?: string;
    model?: string;
    prompt?: string;
    sourceHash?: string;
  };
  glass?: {
    interaction: string;
    model: string;
    prompt: string;
    sourceHash: string;
  };
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const length = (a: Point) => Math.hypot(a.x, a.y);
const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

const centroid = (points: readonly Point[]): Point => {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
};

const percentile = (values: readonly number[], share: number) => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
};

const intersect = (a: Line, b: Line): Point | null => {
  const denominator = cross(a.direction, b.direction);
  if (Math.abs(denominator) < 1e-9) {
    return null;
  }
  const t = cross(sub(b.origin, a.origin), b.direction) / denominator;
  return {
    x: a.origin.x + a.direction.x * t,
    y: a.origin.y + a.direction.y * t,
  };
};

const through = (from: Point, to: Point): Line => {
  const delta = sub(to, from);
  const size = length(delta);
  return { direction: { x: delta.x / size, y: delta.y / size }, origin: from };
};

const distance = (line: Line, point: Point) =>
  Math.abs(cross(line.direction, sub(point, line.origin)));

const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

// "0.47", "8/17" or "1.6" as a positive number.
const parseRatio = (text: string, flag: string): number => {
  const [numerator, denominator = "1", ...rest] = text.split("/");
  const value = Number(numerator) / Number(denominator);
  const valid =
    rest.length === 0 &&
    numerator.trim() !== "" &&
    denominator.trim() !== "" &&
    Number.isFinite(value) &&
    value > 0;
  if (!valid) {
    throw new Error(`${flag} must be a positive ratio such as 0.47 or 8/17.`);
  }
  return value;
};

// --- The API ---------------------------------------------------------------

const imagePart = (png: Buffer, referenceType?: string) => ({
  data: png.toString("base64"),
  mime_type: "image/png",
  type: "image",
  ...(referenceType
    ? {
        annotations: [
          { reference_type: referenceType, type: "image_metadata" },
        ],
      }
    : {}),
});

const send = async (body: object, attempt = 0): Promise<Interaction> => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error("Set GEMINI_API_KEY to a key for the Gemini API.");
  }
  const response = await fetch(ENDPOINT, {
    body: JSON.stringify(body),
    headers: {
      "Api-Revision": API_REVISION,
      "Content-Type": "application/json",
      "x-goog-api-key": key,
    },
    method: "POST",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  const retryable = response.status === 429 || response.status >= 500;
  if (retryable && attempt === 0) {
    await sleep(RETRY_DELAY);
    return send(body, attempt + 1);
  }
  if (!response.ok) {
    throw new Error(
      `${MODEL} answered ${response.status}: ${await response.text()}`
    );
  }
  const interaction: Interaction = await response.json();
  return interaction;
};

// The first image the model returned, with any text it wrote instead.
const outputImage = (interaction: Interaction): Buffer => {
  const blocks = (interaction.steps ?? [])
    .filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? []);
  const image = blocks.find((block) => block.type === "image" && block.data);
  if (!image?.data) {
    const text = blocks.map((block) => block.text ?? "").join(" ");
    throw new Error(
      `${MODEL} returned no image (${interaction.status ?? "no status"}): ${text}`
    );
  }
  return Buffer.from(image.data, "base64");
};

// --- Regions -----------------------------------------------------------------

// The largest 4-connected region of set pixels, its size, and the size of
// the next largest.
const largestComponent = (
  on: Uint8Array,
  width: number
): { region: Uint8Array; size: number; second: number } => {
  const label = new Int32Array(on.length);
  let best = 0;
  let bestSize = 0;
  let second = 0;
  let next = 0;
  const stack: number[] = [];
  for (let start = 0; start < on.length; start += 1) {
    if (on[start] === 0 || label[start] !== 0) {
      continue;
    }
    next += 1;
    label[start] = next;
    stack.push(start);
    let size = 0;
    while (stack.length > 0) {
      const pixel = stack.pop() as number;
      size += 1;
      const x = pixel % width;
      const neighbours = [
        x > 0 ? pixel - 1 : -1,
        x < width - 1 ? pixel + 1 : -1,
        pixel - width,
        pixel + width,
      ];
      for (const neighbour of neighbours) {
        if (
          neighbour >= 0 &&
          neighbour < on.length &&
          label[neighbour] === 0 &&
          on[neighbour] === 1
        ) {
          label[neighbour] = next;
          stack.push(neighbour);
        }
      }
    }
    if (size > bestSize) {
      second = bestSize;
      best = next;
      bestSize = size;
    } else if (size > second) {
      second = size;
    }
  }
  const region = new Uint8Array(on.length);
  for (let pixel = 0; pixel < on.length; pixel += 1) {
    region[pixel] = best > 0 && label[pixel] === best ? 1 : 0;
  }
  return { region, second, size: bestSize };
};

// Square dilation by r pixels, as a separable max.
const grow = (
  region: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array => {
  const rows = new Uint8Array(region.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let on = 0;
      for (let dx = -radius; dx <= radius && on === 0; dx += 1) {
        const sx = x + dx;
        if (sx >= 0 && sx < width) {
          on = region[y * width + sx];
        }
      }
      rows[y * width + x] = on;
    }
  }
  const out = new Uint8Array(region.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let on = 0;
      for (let dy = -radius; dy <= radius && on === 0; dy += 1) {
        const sy = y + dy;
        if (sy >= 0 && sy < height) {
          on = rows[sy * width + x];
        }
      }
      out[y * width + x] = on;
    }
  }
  return out;
};

const invert = (region: Uint8Array) => region.map((value) => 1 - value);

const shrink = (
  region: Uint8Array,
  width: number,
  height: number,
  radius: number
) => invert(grow(invert(region), width, height, radius));

// --- The scene ---------------------------------------------------------------

// Rejects a scene drawn on an opaque background, clears the speckle the
// model leaves on a transparent one away from the subject, and makes the
// subject's nearly opaque pixels opaque. Changes the
// picture's alpha in place.
const cleanBackground = (image: Rgba) => {
  const count = image.width * image.height;
  const opaque = new Uint8Array(count);
  let clear = 0;
  for (let pixel = 0; pixel < count; pixel += 1) {
    const alpha = image.data[pixel * 4 + 3];
    opaque[pixel] = alpha >= SUBJECT_ALPHA ? 1 : 0;
    clear += alpha === 0 ? 1 : 0;
  }
  if (clear / count < MIN_TRANSPARENT_SHARE) {
    throw new Error(
      "The scene's background is not transparent; run again with --regenerate."
    );
  }
  const subject = grow(
    largestComponent(opaque, image.width).region,
    image.width,
    image.height,
    SUBJECT_GROW
  );
  for (let pixel = 0; pixel < count; pixel += 1) {
    const offset = pixel * 4 + 3;
    if (subject[pixel] === 0) {
      image.data[offset] = 0;
    } else if (image.data[offset] >= OPAQUE_SNAP) {
      image.data[offset] = 255;
    }
  }
};

const greenness = (image: Rgba, pixel: number) => {
  const offset = pixel * 4;
  const { data } = image;
  return (
    ((data[offset + 1] - Math.max(data[offset], data[offset + 2])) *
      data[offset + 3]) /
    255
  );
};

// The green the model actually drew: the median of each channel over the
// clearly green pixels. Unmixing against it, not the ideal #00FF00, keeps
// the glass from taking on the difference as a tint.
const measurePanel = (image: Rgba) => {
  const channels: number[][] = [[], [], []];
  const green: number[] = [];
  for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
    const value = greenness(image, pixel);
    if (value > GREEN_HALF) {
      green.push(value);
      for (const channel of [0, 1, 2]) {
        channels[channel].push(image.data[pixel * 4 + channel]);
      }
    }
  }
  if (green.length === 0) {
    throw new Error("The picture has no chroma-green screen.");
  }
  return {
    color: channels.map((values) => percentile(values, 0.5)),
    green: percentile(green, 0.5),
  };
};

interface Key {
  // Per-pixel screen coverage in 0..1.
  alpha: Float32Array;
  // The screen: the largest region at least half covered.
  region: Uint8Array;
  color: number[];
  // The 2nd-percentile greenness inside the screen against the median.
  evenness: number;
  // The greenness taken as full coverage.
  full: number;
}

const key = (image: Rgba): Key => {
  const { width, height } = image;
  const count = width * height;
  const panel = measurePanel(image);
  const full = panel.green * PANEL_SHARE;
  const alpha = new Float32Array(count);
  const half = new Uint8Array(count);
  for (let pixel = 0; pixel < count; pixel += 1) {
    const value =
      (greenness(image, pixel) - GREEN_FLOOR) / (full - GREEN_FLOOR);
    alpha[pixel] = Math.min(1, Math.max(0, value));
    half[pixel] = alpha[pixel] >= 0.5 ? 1 : 0;
  }
  const { region, second, size } = largestComponent(half, width);
  if (size < count * MIN_SCREEN_SHARE) {
    throw new Error("The green screen is too small to be the device's.");
  }
  // A screen in two pieces can't be fitted as one, whatever covers it.
  if (second > size * MAX_SPLIT_SHARE) {
    throw new Error(
      "The green is in more than one piece: something crosses the whole screen, or there is other green in the scene. Regenerate with nothing across the display."
    );
  }
  const near = grow(region, width, height, ALPHA_GROW);
  const inner = shrink(region, width, height, INNER);
  const interior: number[] = [];
  for (let pixel = 0; pixel < count; pixel += 1) {
    if (near[pixel] === 0) {
      alpha[pixel] = 0;
    } else if (inner[pixel] === 1) {
      interior.push(greenness(image, pixel));
      alpha[pixel] = 1;
    }
  }
  return {
    alpha,
    color: panel.color,
    evenness: percentile(interior, 0.02) / panel.green,
    full,
    region,
  };
};

// --- Fitting the screen ----------------------------------------------------

// Midpoints of the region's outer pixel edges, in pixel-edge coordinates
// (pixel x covers x..x+1), the space the catalog's corners use.
const boundary = (region: Uint8Array, width: number, height: number) => {
  const points: Point[] = [];
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && region[y * width + x] === 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!inside(x, y)) {
        continue;
      }
      if (!inside(x - 1, y)) {
        points.push({ x, y: y + 0.5 });
      }
      if (!inside(x + 1, y)) {
        points.push({ x: x + 1, y: y + 0.5 });
      }
      if (!inside(x, y - 1)) {
        points.push({ x: x + 0.5, y });
      }
      if (!inside(x, y + 1)) {
        points.push({ x: x + 0.5, y: y + 1 });
      }
    }
  }
  return points;
};

const touchesFrame = (region: Uint8Array, width: number, height: number) => {
  for (let x = 0; x < width; x += 1) {
    if (region[x] === 1 || region[(height - 1) * width + x] === 1) {
      return true;
    }
  }
  for (let y = 0; y < height; y += 1) {
    if (region[y * width] === 1 || region[y * width + width - 1] === 1) {
      return true;
    }
  }
  return false;
};

// One half of the hull, turning one way over points sorted along x.
const hullHalf = (list: Point[]) => {
  const out: Point[] = [];
  for (const point of list) {
    while (
      out.length >= 2 &&
      cross(
        sub(out.at(-1) as Point, out.at(-2) as Point),
        sub(point, out.at(-2) as Point)
      ) <= 0
    ) {
      out.pop();
    }
    out.push(point);
  }
  out.pop();
  return out;
};

// Andrew's monotone chain.
const convexHull = (points: Point[]): Point[] => {
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  return [...hullHalf(sorted), ...hullHalf(sorted.toReversed())];
};

// Shrinks a convex polygon to four sides by repeatedly dropping the edge
// whose neighbours, extended to meet, add the least area. The arcs of
// rounded corners go first, leaving the four long sides.
const toQuad = (hull: Point[]): Point[] => {
  let polygon = [...hull];
  while (polygon.length > 4) {
    const n = polygon.length;
    let bestIndex = -1;
    let bestArea = Number.POSITIVE_INFINITY;
    let bestPoint: Point | null = null;
    for (let index = 0; index < n; index += 1) {
      const a = polygon[(index - 1 + n) % n];
      const b = polygon[index];
      const c = polygon[(index + 1) % n];
      const d = polygon[(index + 2) % n];
      const meet = intersect(through(a, b), through(d, c));
      if (
        meet &&
        dot(sub(meet, b), sub(b, a)) >= 0 &&
        dot(sub(meet, c), sub(c, d)) >= 0
      ) {
        const area = Math.abs(cross(sub(c, b), sub(meet, b))) / 2;
        if (area < bestArea) {
          bestArea = area;
          bestIndex = index;
          bestPoint = meet;
        }
      }
    }
    if (!bestPoint) {
      throw new Error("The screen's outline does not reduce to four sides.");
    }
    const replaced = bestPoint;
    polygon = polygon.flatMap((point, index) => {
      if (index === bestIndex) {
        return [replaced];
      }
      return index === (bestIndex + 1) % n ? [] : [point];
    });
  }
  return polygon;
};

// Clockwise on screen (y down), starting anywhere.
const clockwise = (points: Point[]): Quad => {
  const center = centroid(points);
  return points.toSorted(
    (a, b) =>
      Math.atan2(a.y - center.y, a.x - center.x) -
      Math.atan2(b.y - center.y, b.x - center.x)
  ) as Quad;
};

// Top-left, top-right, bottom-right, bottom-left. The top is one of the
// shorter pair of sides on a phone and of the longer pair on a laptop,
// whichever of the two is higher, so a phone tilted past 45 degrees keeps
// its picture upright; turn adds quarter turns clockwise. The guess is
// flagged when the pairs are nearly equal, when steep perspective makes the
// other pair the flatter one, or when the device lies nearly sideways.
const oriented = (quad: Quad, kind: Kind, turn: number) => {
  const sides = [0, 1, 2, 3].map((index) =>
    length(sub(quad[(index + 1) % 4], quad[index]))
  );
  const evenPair = (sides[0] + sides[2]) / 2;
  const oddPair = (sides[1] + sides[3]) / 2;
  const evenShorter = evenPair < oddPair;
  const topPair = (kind === "phone") === evenShorter ? [0, 2] : [1, 3];
  const [first, second] = topPair.map((index) =>
    midpoint(quad[index], quad[(index + 1) % 4])
  );
  const start = ((first.y <= second.y ? topPair[0] : topPair[1]) + turn) % 4;
  const corners = [0, 1, 2, 3].map((step) => quad[(start + step) % 4]) as Quad;
  const slope = (index: number) => {
    const delta = sub(quad[(index + 1) % 4], quad[index]);
    return Math.abs(delta.y) / length(delta);
  };
  const evenFlatter = slope(0) + slope(2) < slope(1) + slope(3);
  const axis = sub(second, first);
  const sideways =
    Math.abs(axis.y) <
    Math.abs(axis.x) * Math.tan((SIDEWAYS_DEGREES * Math.PI) / 180);
  const ambiguous =
    Math.abs(evenPair - oddPair) / Math.max(evenPair, oddPair) <
      AMBIGUOUS_SIDES ||
    (topPair[0] === 0) !== evenFlatter ||
    sideways;
  return { ambiguous, corners, start };
};

// Total least squares: the line through the points' centroid along their
// principal direction.
const fitLine = (points: Point[]): Line => {
  const mean = centroid(points);
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const point of points) {
    const dx = point.x - mean.x;
    const dy = point.y - mean.y;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return {
    direction: { x: Math.cos(angle), y: Math.sin(angle) },
    origin: mean,
  };
};

interface SideFit {
  line: Line;
  rms: number;
  support: number;
}

// The points of a side's straight run, away from its corners by
// CORNER_SKIP of its length or by skip px, whichever is more.
const along = (
  from: Point,
  to: Point,
  points: Point[],
  band: number,
  skip = 0
) => {
  const line = through(from, to);
  const span = length(sub(to, from));
  const cut = Math.max(span * CORNER_SKIP, skip);
  return points.filter((point) => {
    const position = dot(sub(point, from), line.direction);
    return (
      position > cut && position < span - cut && distance(line, point) < band
    );
  });
};

const fitSide = (from: Point, to: Point, points: Point[]): SideFit | null => {
  const candidates = along(from, to, points, EDGE_BAND);
  if (candidates.length < MIN_CANDIDATES) {
    return null;
  }
  const first = fitLine(candidates);
  const inliers = candidates.filter(
    (point) => distance(first, point) < OUTLIER
  );
  if (inliers.length < MIN_CANDIDATES) {
    return null;
  }
  const line = fitLine(inliers);
  let squares = 0;
  for (const point of inliers) {
    squares += distance(line, point) ** 2;
  }
  const span = length(sub(to, from));
  // An axis-aligned side has one edge midpoint per pixel of its length; a
  // diagonal one has up to two.
  return {
    line,
    rms: Math.sqrt(squares / inliers.length),
    support: inliers.length / (span * (1 - 2 * CORNER_SKIP)),
  };
};

const polygonArea = (quad: readonly Point[]) => {
  let twice = 0;
  for (const [index, point] of quad.entries()) {
    twice += cross(point, quad[(index + 1) % quad.length]);
  }
  return Math.abs(twice) / 2;
};

// Clockwise on screen: inside is to the right of each side.
const insideQuad = (quad: Quad, point: Point, margin: number) =>
  quad.every((corner, index) => {
    const side = through(corner, quad[(index + 1) % 4]);
    return cross(side.direction, sub(point, side.origin)) >= -margin;
  });

// The side a boundary point belongs to: the fitted line it is nearest.
const nearestSide = (lines: Line[], point: Point) => {
  let best = 0;
  for (const [index, line] of lines.entries()) {
    if (distance(line, point) < distance(lines[best], point)) {
      best = index;
    }
  }
  return best;
};

const sideName = (center: Point, from: Point, to: Point) => {
  const middle = sub(midpoint(from, to), center);
  if (Math.abs(middle.x) > Math.abs(middle.y)) {
    return middle.x > 0 ? "right" : "left";
  }
  return middle.y > 0 ? "bottom" : "top";
};

// How far each side's boundary bends from its fitted line, judged on every
// boundary point nearest that line along the side's middle, so an edge that
// bows away from the first guess can't hide. With something over the
// screen, only points near the line count. Corners rounder than
// CORNER_SKIP allows for are skipped by their radius.
const bendsOf = (
  points: Point[],
  lines: Line[],
  fitted: Quad,
  occluded: boolean,
  radius: number
) => {
  const groups: Point[][] = [[], [], [], []];
  for (const point of points) {
    groups[nearestSide(lines, point)].push(point);
  }
  const band = occluded ? OCCLUDED_BAND : Number.POSITIVE_INFINITY;
  return fitted.map((corner, index) => {
    const run = along(
      corner,
      fitted[(index + 1) % 4],
      groups[index],
      band,
      radius
    );
    const deviations = run.map((point) => distance(lines[index], point));
    return deviations.length > 0
      ? { max: Math.max(...deviations), p95: percentile(deviations, 0.95) }
      : { max: 0, p95: 0 };
  });
};

// The share of the screen outside the fit, and of the fit outside the
// screen.
const fitCoverage = (
  region: Uint8Array,
  width: number,
  height: number,
  fitted: Quad
) => {
  let regionArea = 0;
  let outside = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (region[y * width + x] === 1) {
        regionArea += 1;
        if (!insideQuad(fitted, { x: x + 0.5, y: y + 0.5 }, 1)) {
          outside += 1;
        }
      }
    }
  }
  return {
    emptyShare: 1 - regionArea / polygonArea(fitted),
    outsideShare: outside / regionArea,
  };
};

// The region with its holes filled: everything not reachable from the
// frame through pixels outside it.
const filled = (region: Uint8Array, width: number, height: number) => {
  const outside = new Uint8Array(region.length);
  const stack: number[] = [];
  const visit = (pixel: number) => {
    if (region[pixel] === 0 && outside[pixel] === 0) {
      outside[pixel] = 1;
      stack.push(pixel);
    }
  };
  for (let x = 0; x < width; x += 1) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (stack.length > 0) {
    const pixel = stack.pop() as number;
    const x = pixel % width;
    if (x > 0) {
      visit(pixel - 1);
    }
    if (x < width - 1) {
      visit(pixel + 1);
    }
    if (pixel >= width) {
      visit(pixel - width);
    }
    if (pixel < region.length - width) {
      visit(pixel + width);
    }
  }
  return outside.map((value) => 1 - value);
};

const colourAt = (image: Rgba, point: Point) => {
  const x = Math.floor(point.x);
  const y = Math.floor(point.y);
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) {
    return null;
  }
  return y * image.width + x;
};

// The bezel's colour: just outside the middle of each fitted side, where
// the pixel just inside is clearly screen.
const bezelColour = (source: Rgba, fitted: Quad) => {
  const channels: number[][] = [[], [], []];
  for (const [index, from] of fitted.entries()) {
    const to = fitted[(index + 1) % 4];
    const { direction } = through(from, to);
    const outward = { x: direction.y, y: -direction.x };
    const span = length(sub(to, from));
    for (
      let step = span * CORNER_SKIP;
      step < span * (1 - CORNER_SKIP);
      step += 1
    ) {
      const point = {
        x: from.x + direction.x * step,
        y: from.y + direction.y * step,
      };
      const inside = colourAt(source, {
        x: point.x - outward.x * 2,
        y: point.y - outward.y * 2,
      });
      if (inside !== null && greenness(source, inside) > GREEN_HALF) {
        for (let out = BEZEL_NEAR; out <= BEZEL_FAR; out += 1) {
          const pixel = colourAt(source, {
            x: point.x + outward.x * out,
            y: point.y + outward.y * out,
          });
          if (
            pixel !== null &&
            source.data[pixel * 4 + 3] >= SUBJECT_ALPHA &&
            greenness(source, pixel) <= GREEN_FLOOR
          ) {
            for (const channel of [0, 1, 2]) {
              channels[channel].push(source.data[pixel * 4 + channel]);
            }
          }
        }
      }
    }
  }
  return channels[0].length > 0
    ? channels.map((values) => percentile(values, 0.5))
    : null;
};

// The share of the fitted screen, away from its sides and rounded corners,
// that shows bezel or background rather than screen or an occluder.
const exposedBezel = (source: Rgba, region: Uint8Array, fitted: Quad) => {
  const bezel = bezelColour(source, fitted);
  const lines = fitted.map((corner, index) =>
    through(corner, fitted[(index + 1) % 4])
  );
  const shortest = Math.min(
    ...fitted.map((corner, index) =>
      length(sub(fitted[(index + 1) % 4], corner))
    )
  );
  const round = shortest * CORNER_SKIP;
  const xs = fitted.map((point) => point.x);
  const ys = fitted.map((point) => point.y);
  let exposed = 0;
  for (
    let y = Math.max(0, Math.floor(Math.min(...ys)));
    y < Math.min(source.height, Math.ceil(Math.max(...ys)));
    y += 1
  ) {
    for (
      let x = Math.max(0, Math.floor(Math.min(...xs)));
      x < Math.min(source.width, Math.ceil(Math.max(...xs)));
      x += 1
    ) {
      const pixel = y * source.width + x;
      const centre = { x: x + 0.5, y: y + 0.5 };
      const gaps = lines.map((line) =>
        cross(line.direction, sub(centre, line.origin))
      );
      const inCorner = gaps.some(
        (gap, index) =>
          gap < round &&
          gaps[(index + 1) % 4] < round &&
          (round - gap) ** 2 + (round - gaps[(index + 1) % 4]) ** 2 > round ** 2
      );
      const away = gaps.every((gap) => gap >= EXPOSED_MARGIN) && !inCorner;
      if (
        away &&
        region[pixel] === 0 &&
        greenness(source, pixel) < GREEN_FLOOR
      ) {
        const offset = pixel * 4;
        const transparent = source.data[offset + 3] < SUBJECT_ALPHA;
        const likeBezel =
          bezel !== null &&
          Math.hypot(
            source.data[offset] - bezel[0],
            source.data[offset + 1] - bezel[1],
            source.data[offset + 2] - bezel[2]
          ) < BEZEL_LIKE;
        exposed += transparent || likeBezel ? 1 : 0;
      }
    }
  }
  return exposed / polygonArea(fitted);
};

interface FitOptions {
  kind: Kind;
  occluded: boolean;
  turn: number;
}

const fitScreen = (screen: Key, source: Rgba, options: FitOptions) => {
  const { width, height } = source;
  const { occluded } = options;
  // Holes in the green (a camera cutout, a speck) are not edges.
  const region = filled(screen.region, width, height);
  if (touchesFrame(region, width, height)) {
    throw new Error(
      "The screen is cut off by the frame; regenerate with the whole device in view."
    );
  }
  const points = boundary(region, width, height);
  const rough = clockwise(toQuad(convexHull(points)));
  const center = centroid(rough);
  const names = rough.map((corner, index) =>
    sideName(center, corner, rough[(index + 1) % 4])
  );
  const fits = rough.map((corner, index) =>
    fitSide(corner, rough[(index + 1) % 4], points)
  );
  const problems: string[] = [];
  for (const [index, fit] of fits.entries()) {
    if (!fit || fit.support < MIN_SUPPORT) {
      problems.push(
        `too little of the ${names[index]} edge is straight and visible`
      );
    } else if (fit.rms > MAX_SIDE_RMS) {
      problems.push(
        `the ${names[index]} edge is ragged (${fit.rms.toFixed(2)} px)`
      );
    }
  }
  if (problems.length > 0) {
    throw new Error(`The screen can't be fitted: ${problems.join("; ")}.`);
  }
  const sides = fits as SideFit[];
  const lines = sides.map((side) => side.line);
  const meets = lines.map((line, index) =>
    intersect(lines[(index + 3) % 4], line)
  );
  if (meets.some((point) => point === null)) {
    throw new Error(
      "The screen can't be fitted: two of its sides are parallel."
    );
  }
  const fitted = meets as Quad;

  const { emptyShare, outsideShare } = fitCoverage(
    region,
    width,
    height,
    fitted
  );
  // The corner radius the empty share implies, when nothing covers it.
  const radius = occluded
    ? 0
    : Math.sqrt(
        (Math.max(0, emptyShare) * polygonArea(fitted)) / (4 - Math.PI)
      );
  const bends = bendsOf(points, lines, fitted, occluded, radius);
  for (const [index, bend] of bends.entries()) {
    const bent = bend.p95 > MAX_BEND_P95 || (!occluded && bend.max > MAX_BEND);
    if (bent) {
      problems.push(
        `the ${names[index]} edge bends (${bend.p95.toFixed(1)} px, at most ${bend.max.toFixed(1)} px)`
      );
    }
  }

  if (outsideShare > MAX_OUTSIDE_SHARE) {
    problems.push(
      `${(outsideShare * 100).toFixed(2)}% of the screen is outside the fit`
    );
  }
  if (!occluded && emptyShare > MAX_EMPTY_SHARE) {
    problems.push(
      `the fit is ${(emptyShare * 100).toFixed(1)}% larger than the screen (pass --occluded if something covers it)`
    );
  }
  // With something over the screen the fit may be larger than the green,
  // but only where that something is: not onto the bezel, which is what a
  // straight-edged occluder over a corner taken for a side would leave.
  if (
    occluded &&
    exposedBezel(source, screen.region, fitted) > MAX_EXPOSED_SHARE
  ) {
    problems.push(
      "the fit reaches past the screen onto the bezel (a straight edge in front of a corner was probably taken for a side)"
    );
  }
  if (problems.length > 0) {
    throw new Error(`The screen can't be fitted: ${problems.join("; ")}.`);
  }
  const { ambiguous, corners, start } = oriented(
    fitted,
    options.kind,
    options.turn
  );
  const turn = (list: readonly number[]) =>
    [0, 1, 2, 3].map((step) => list[(start + step) % 4]);
  return {
    ambiguous,
    bends: turn(bends.map((bend) => bend.p95)),
    corners,
    emptyShare,
    rms: turn(sides.map((side) => side.rms)),
  };
};

// --- Layers ------------------------------------------------------------------

const resizeTo = async (image: Rgba, width: number, height: number) => {
  if (image.width === width && image.height === height) {
    return image;
  }
  const png = await sharp(image.data, {
    raw: { channels: 4, height: image.height, width: image.width },
  })
    .resize(width, height, { fit: "fill", kernel: "lanczos3" })
    .png()
    .toBuffer();
  return readRgba(png);
};

const maskPng = (region: Uint8Array, width: number, height: number) => {
  const data = Buffer.alloc(width * height * 3);
  for (let pixel = 0; pixel < region.length; pixel += 1) {
    const value = region[pixel] === 1 ? 255 : 0;
    data[pixel * 3] = value;
    data[pixel * 3 + 1] = value;
    data[pixel * 3 + 2] = value;
  }
  return sharp(data, { raw: { channels: 3, height, width } })
    .png()
    .toBuffer();
};

// The mean colour of the marked pixels within radius of a pixel, if any.
const localMean = (
  image: Rgba,
  marked: Uint8Array,
  pixel: number,
  radius: number
): number[] | null => {
  const { width, height } = image;
  const px = pixel % width;
  const py = Math.floor(pixel / width);
  const sum = [0, 0, 0];
  let count = 0;
  for (
    let y = Math.max(0, py - radius);
    y <= Math.min(height - 1, py + radius);
    y += 1
  ) {
    for (
      let x = Math.max(0, px - radius);
      x <= Math.min(width - 1, px + radius);
      x += 1
    ) {
      const index = y * width + x;
      if (marked[index] === 1) {
        for (const channel of [0, 1, 2]) {
          sum[channel] += image.data[index * 4 + channel];
        }
        count += 1;
      }
    }
  }
  return count > 0 ? sum.map((value) => value / count) : null;
};

const nearby = (
  image: Rgba,
  marked: Uint8Array,
  pixel: number
): number[] | null =>
  localMean(image, marked, pixel, LOCAL_RADIUS) ??
  localMean(image, marked, pixel, FAR_RADIUS);

const clampByte = (value: number) =>
  Math.round(Math.min(255, Math.max(0, value)));

const greenOf = (rgb: readonly number[]) => rgb[1] - Math.max(rgb[0], rgb[2]);

// Green above the mean of red and blue is spill, except as much as the
// colour in front has of its own: that leaves greys and skin alone.
const despill = (rgb: number[], front: readonly number[] | null) => {
  const own = front ? Math.max(0, front[1] - (front[0] + front[2]) / 2) : 0;
  return [rgb[0], Math.min(rgb[1], (rgb[0] + rgb[2]) / 2 + own), rgb[2]];
};

// At the screen's edge a pixel is the panel P over whatever is in front of
// or around it, F, at some coverage a. Both are read from the pixel's
// neighbourhood (the panel as it is drawn there, shading and all; F from
// pixels clear of any green), and a is where the pixel lies between them.
// Measuring against the local F matters where it is not grey: green keyed
// against grey reads a skin-and-green edge as barely covered. A pixel far
// off the line from F to P (F read from beyond a bezel thinner than the
// window) falls back to the key, and a pixel with no green of its own (the
// shaded edge of a thumb) holds no more panel than its greenness allows.
// Colours are straight, not premultiplied; layers() applies the pixel's
// alpha.
interface EdgePixel {
  coverage: number;
  // What the base shows under the picture's soft edge: F, unmixed.
  color: number[];
}

const edgePixel = (
  source: Rgba,
  screen: Key,
  inner: Uint8Array,
  clear: Uint8Array,
  pixel: number
): EdgePixel => {
  const color = [0, 1, 2].map((channel) => source.data[pixel * 4 + channel]);
  const panel = nearby(source, inner, pixel) ?? screen.color;
  const front = nearby(source, clear, pixel);
  const keyed = Math.min(
    1,
    Math.max(0, (greenOf(color) - GREEN_FLOOR) / (screen.full - GREEN_FLOOR))
  );
  let coverage = keyed;
  if (front) {
    let contrast = 0;
    let projection = 0;
    for (const channel of [0, 1, 2]) {
      contrast += (panel[channel] - front[channel]) ** 2;
      projection +=
        (color[channel] - front[channel]) * (panel[channel] - front[channel]);
    }
    const t = contrast > 0 ? projection / contrast : 0;
    let residual = 0;
    for (const channel of [0, 1, 2]) {
      residual +=
        (color[channel] -
          front[channel] -
          t * (panel[channel] - front[channel])) **
        2;
    }
    if (contrast >= MIN_CONTRAST && residual <= MAX_RESIDUAL * contrast) {
      // Greenness is convex in the mix, so a true mix has at least t of it.
      const allowed =
        greenOf(color) <= GREEN_FLOOR
          ? Math.max(
              0,
              (greenOf(color) - greenOf(front)) /
                Math.max(1, greenOf(panel) - greenOf(front))
            )
          : 1;
      coverage = Math.min(1, Math.max(0, t), allowed);
    }
  }
  const unmixed = color.map(
    (value, channel) =>
      (value - coverage * panel[channel]) / (1 - Math.min(coverage, SURE))
  );
  if (!front) {
    return { color: despill(unmixed, null).map(clampByte), coverage };
  }
  // The unmix divides by 1 - a, so it magnifies whatever the model's
  // anti-aliasing put in the pixel as a goes up; from TRUST_UNMIX to
  // TRUST_FRONT coverage it hands over to the colour read nearby.
  const share = Math.min(
    1,
    Math.max(0, (coverage - TRUST_UNMIX) / (TRUST_FRONT - TRUST_UNMIX))
  );
  const blended = unmixed.map(
    (value, channel) => value + share * (front[channel] - value)
  );
  return { color: despill(blended, front).map(clampByte), coverage };
};

// The page's layers from the scene and the repaint: the screen inside its
// edge is the glass under a fully opaque mask; at the edge, the mask is the
// measured coverage of the pixel's own alpha and the base the unmixed
// colour in front, at the alpha that the picture drawn over it leaves to
// make up the pixel's; around the screen, spill is taken out.
const layers = (source: Rgba, glass: Rgba, screen: Key) => {
  const { width, height } = source;
  const count = width * height;
  const inner = shrink(screen.region, width, height, INNER);
  const edge = grow(screen.region, width, height, MATTE_BAND);
  const keyed = new Uint8Array(count);
  for (let pixel = 0; pixel < count; pixel += 1) {
    keyed[pixel] = greenness(source, pixel) > GREEN_FLOOR ? 1 : 0;
  }
  const nearGreen = grow(keyed, width, height, MATTE_BAND);
  const clear = new Uint8Array(count);
  for (let pixel = 0; pixel < count; pixel += 1) {
    clear[pixel] =
      nearGreen[pixel] === 0 && source.data[pixel * 4 + 3] >= SUBJECT_ALPHA
        ? 1
        : 0;
  }
  const spill = grow(screen.region, width, height, SPILL_GROW);
  const base = Buffer.from(source.data);
  const mask = Buffer.alloc(source.data.length);
  const pass = Buffer.alloc(source.data.length);
  for (let pixel = 0; pixel < count; pixel += 1) {
    const offset = pixel * 4;
    const opacity = source.data[offset + 3] / 255;
    let coverage = 0;
    if (inner[pixel] === 1) {
      coverage = opacity;
      for (const channel of [0, 1, 2]) {
        base[offset + channel] = glass.data[offset + channel];
      }
    } else if (edge[pixel] === 1 && opacity > 0) {
      const result = edgePixel(source, screen, inner, clear, pixel);
      coverage = result.coverage * opacity;
      for (const channel of [0, 1, 2]) {
        base[offset + channel] = result.color[channel];
      }
      // The page draws the picture over the base, so the base's alpha is
      // what is left of the pixel's after the picture's share: an opaque
      // pixel keeps an opaque base, and one that is all screen leaves none.
      // At full coverage that tends to 1 for an opaque pixel and 0 for a
      // translucent one.
      const left = 1 - coverage;
      const opaqueLimit = opacity >= 1 ? 255 : 0;
      base[offset + 3] =
        left > 1e-6
          ? Math.round(((opacity * (1 - result.coverage)) / left) * 255)
          : opaqueLimit;
    } else if (spill[pixel] === 1) {
      const rgb = [0, 1, 2].map((channel) => base[offset + channel]);
      base[offset + 1] = clampByte(
        despill(rgb, nearby(source, clear, pixel))[1]
      );
    }
    for (const channel of [0, 1, 2]) {
      mask[offset + channel] = 255;
      pass[offset + channel] = glass.data[offset + channel];
    }
    mask[offset + 3] = Math.round(coverage * 255);
    pass[offset + 3] = Math.round(coverage * 255);
  }
  const size = { height, width };
  return {
    base: { ...size, data: base },
    glass: { ...size, data: pass },
    mask: { ...size, data: mask },
  };
};

// The share of the screen the repaint left clearly green.
const greenShare = (glass: Rgba, region: Uint8Array) => {
  let green = 0;
  let count = 0;
  for (let pixel = 0; pixel < region.length; pixel += 1) {
    if (region[pixel] === 1) {
      const offset = pixel * 4;
      const value =
        glass.data[offset + 1] -
        Math.max(glass.data[offset], glass.data[offset + 2]);
      green += value > GLASS_GREEN ? 1 : 0;
      count += 1;
    }
  }
  return green / count;
};

// Mean RGB difference over the subject away from the screen: the repaint
// should have left it as it was.
const drift = (before: Rgba, after: Rgba, subject: Rgba, away: Uint8Array) => {
  let sum = 0;
  let count = 0;
  for (let pixel = 0; pixel < away.length; pixel += 1) {
    if (away[pixel] === 0 && subject.data[pixel * 4 + 3] >= SUBJECT_ALPHA) {
      const offset = pixel * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        sum += Math.abs(
          before.data[offset + channel] - after.data[offset + channel]
        );
      }
      count += 3;
    }
  }
  return count > 0 ? sum / count : 0;
};

const fitOverlay = (quad: Quad, width: number, height: number) => {
  const points = quad.map((point) => `${point.x},${point.y}`).join(" ");
  const rings = quad
    .map(
      (point, index) =>
        `<circle cx="${point.x}" cy="${point.y}" r="${index === 0 ? 9 : 5}" fill="none" stroke="#ff2d55" stroke-width="1.5"/>`
    )
    .join("");
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><polygon points="${points}" fill="none" stroke="#ff2d55" stroke-width="1.5"/>${rings}</svg>`
  );
};

const flattened = (png: Buffer) =>
  sharp(png).flatten({ background: EDIT_BACKGROUND }).png().toBuffer();

// --- Main ------------------------------------------------------------------

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    aspect: { type: "string" },
    label: { type: "string" },
    occluded: { default: false, type: "boolean" },
    prompt: { type: "string" },
    regenerate: { default: false, type: "boolean" },
    repaint: { default: false, type: "boolean" },
    "screen-aspect": { type: "string" },
    source: { type: "string" },
    turn: { type: "string" },
  },
});

const [id] = positionals;
const idMatch = id
  ? /^(?<kind>phone|laptop)-(?<name>[a-z0-9-]+)$/u.exec(id)
  : null;
if (!idMatch) {
  throw new Error(
    "Name the device phone-… or laptop-…, which picks the sample screen and which way is up."
  );
}
const kind = idMatch.groups?.kind as Kind;
const screenAspectFlag = values["screen-aspect"]
  ? parseRatio(values["screen-aspect"], "--screen-aspect")
  : null;
const turn = Number(values.turn ?? "0");
if (![0, 1, 2, 3].includes(turn)) {
  throw new Error("--turn takes 1, 2 or 3 quarter turns clockwise.");
}
const label =
  values.label ??
  `${kind === "phone" ? "Phone" : "Laptop"}, ${(idMatch.groups?.name ?? "").replaceAll("-", " ")}`;

const folder = path.join(RENDERS, id);
await mkdir(folder, { recursive: true });
const sourceFile = path.join(folder, "source.png");
const candidateFile = path.join(folder, "source.next.png");
const candidateRecord = path.join(folder, "generation.next.json");
const screenOffFile = path.join(folder, "screen-off.png");
const rejectedRepaint = path.join(folder, "screen-off.next.png");
const generationFile = path.join(folder, "generation.json");
const readJson = async <T>(file: string, fallback: T): Promise<T> => {
  if (!existsSync(file)) {
    return fallback;
  }
  const text = await readFile(file, "utf-8");
  return JSON.parse(text) as T;
};
const generation = await readJson<Generation>(generationFile, {});
const promptFile = values.prompt ?? path.join(DESIGN, "prompts", `${id}.txt`);

// Refuses to reuse a scene drawn from another prompt or aspect.
const checkUnchanged = async (drawn: Generation["scene"]) => {
  const promptText = existsSync(promptFile)
    ? await readFile(promptFile, "utf-8")
    : null;
  const promptChanged =
    drawn?.prompt !== undefined &&
    promptText !== null &&
    promptText.trim() !== drawn.prompt;
  const aspectChanged =
    values.aspect !== undefined && values.aspect !== drawn?.aspectRatio;
  if (promptChanged || aspectChanged) {
    throw new Error(
      `The ${promptChanged ? "prompt" : "aspect"} differs from the one ${id}'s scene was drawn with; pass --regenerate to draw it again.`
    );
  }
};

// Which scene this run works on: a picture given with --source, a new
// drawing, a drawing rejected last time (to refit, say with --occluded), or
// the folder's own.
let sceneFile = sourceFile;
let scene: Generation["scene"] = generation.scene;
if (values.source) {
  sceneFile = values.source;
  const bytes = await readFile(values.source);
  // The folder's own scene keeps its record.
  scene =
    generation.scene?.sourceHash === sha256(bytes)
      ? generation.scene
      : { from: path.basename(values.source) };
} else if (
  !values.regenerate &&
  existsSync(candidateFile) &&
  existsSync(candidateRecord)
) {
  sceneFile = candidateFile;
  scene = await readJson<Generation["scene"]>(candidateRecord, {});
  await checkUnchanged(scene);
  process.stdout.write(
    `Refitting the scene rejected last time (source.next.png); pass --regenerate for a new one.\n`
  );
} else if (values.regenerate || !existsSync(sourceFile)) {
  const promptText = await readFile(promptFile, "utf-8");
  const prompt = promptText.trim();
  const aspectRatio = values.aspect ?? DEFAULT_ASPECT;
  process.stdout.write(`Drawing ${id}…\n`);
  const interaction = await send({
    input: [{ text: prompt, type: "text" }],
    model: MODEL,
    response_format: {
      aspect_ratio: aspectRatio,
      background: "transparent",
      image_size: IMAGE_SIZE,
      mime_type: "image/png",
      type: "image",
    },
  });
  scene = { aspectRatio, interaction: interaction.id, model: MODEL, prompt };
  await writeFile(candidateFile, outputImage(interaction));
  await writeFile(candidateRecord, `${JSON.stringify(scene, null, 2)}\n`);
  sceneFile = candidateFile;
} else {
  await checkUnchanged(scene);
}

const sceneBytes = await readFile(sceneFile);
const sourceHash = sha256(sceneBytes);
const source = await readRgba(sceneBytes);
const { width, height } = source;
cleanBackground(source);
const screen = key(source);
const fit = fitScreen(screen, source, {
  kind,
  occluded: values.occluded,
  turn,
});

// A repaint is reused only for the scene it was made from. A new one is
// kept, with the scene, only once both pass: until then the folder is
// left as it was.
const reuse =
  !values.repaint &&
  generation.glass?.sourceHash === sourceHash &&
  existsSync(screenOffFile);
let glassRecord = generation.glass;
const repaint = async (): Promise<Buffer> => {
  process.stdout.write(`Repainting ${id}'s screen as glass…\n`);
  const editMask = await maskPng(
    grow(screen.region, width, height, MASK_GROW),
    width,
    height
  );
  // Masked edits take no alpha; only the screen of the result is used, so
  // the background it is flattened onto does not matter. With no aspect
  // ratio given, the result keeps the scene's own.
  const edit = await send({
    input: [
      imagePart(await flattened(sceneBytes), "base_image"),
      imagePart(editMask, "mask"),
      { text: GLASS_PROMPT, type: "text" },
    ],
    model: MODEL,
    response_format: {
      image_size: IMAGE_SIZE,
      mime_type: "image/png",
      type: "image",
    },
    response_modalities: ["text", "image"],
  });
  glassRecord = {
    interaction: edit.id,
    model: MODEL,
    prompt: GLASS_PROMPT,
    sourceHash,
  };
  return outputImage(edit);
};
const screenOff = reuse ? await readFile(screenOffFile) : await repaint();
const screenOffImage = await readRgba(screenOff);
const repainted = await resizeTo(screenOffImage, width, height);
const flatSource = await readRgba(await flattened(sceneBytes));
const stillGreen = greenShare(repainted, screen.region);
const moved = drift(
  flatSource,
  repainted,
  source,
  grow(screen.region, width, height, MASK_GROW + UNMOVED_MARGIN)
);
const glassProblem =
  stillGreen > MAX_GLASS_GREEN_SHARE
    ? `the repainted screen is still ${(stillGreen * 100).toFixed(1)}% green`
    : moved > MAX_REPAINT_DRIFT &&
      `the repaint changed the scene outside the screen (mean ${moved.toFixed(1)} per channel)`;
if (glassProblem) {
  if (!reuse) {
    await writeFile(rejectedRepaint, screenOff);
  }
  throw new Error(
    `${glassProblem[0].toUpperCase()}${glassProblem.slice(1)}; it is in ${reuse ? "screen-off.png" : "screen-off.next.png"}. Run again with --repaint.`
  );
}

// Both passed: the scene and its repaint become the folder's.
if (sceneFile !== sourceFile) {
  await (sceneFile === candidateFile
    ? rename(candidateFile, sourceFile)
    : writeFile(sourceFile, sceneBytes));
}
await rm(candidateRecord, { force: true });
if (!reuse) {
  await writeFile(screenOffFile, screenOff);
  await rm(rejectedRepaint, { force: true });
}
generation.scene = { ...scene, sourceHash };
generation.glass = glassRecord;
await writeFile(generationFile, `${JSON.stringify(generation, null, 2)}\n`);

const full = layers(source, repainted, screen);
const scale = OUTPUT_LONG_SIDE / Math.max(width, height);
const outWidth = Math.round(width * scale);
const outHeight = Math.round(height * scale);
const [base, mask, glass] = await Promise.all(
  [full.base, full.mask, full.glass].map((image) =>
    resizeTo(image, outWidth, outHeight)
  )
);
const round = (value: number) => Math.round(value * 10_000) / 10_000;
const corners = fit.corners.map((point) => ({
  x: round((point.x * outWidth) / width),
  y: round((point.y * outHeight) / height),
})) as Quad;
const [topLeft, topRight, bottomRight, bottomLeft] = corners;
const measuredAspect =
  (length(sub(topRight, topLeft)) + length(sub(bottomRight, bottomLeft))) /
  (length(sub(bottomLeft, topLeft)) + length(sub(bottomRight, topRight)));
const screenAspect = round(screenAspectFlag ?? measuredAspect);
const metadata: RenderMetadata = {
  corners,
  height: outHeight,
  screenAspect,
  width: outWidth,
};

const sample = await readRgba(path.join(DESIGN, `${kind}-screen.png`));
const overlay = reflection(glass, REFLECTION_STRENGTH);
const fitPicture = sharp(base.data, {
  raw: { channels: 4, height: outHeight, width: outWidth },
})
  .flatten({ background: "#ffffff" })
  .composite([{ input: fitOverlay(corners, outWidth, outHeight) }])
  .png();
await Promise.all([
  writePng(base, path.join(folder, "base.png")),
  writePng(mask, path.join(folder, "mask.png")),
  writePng(glass, path.join(folder, "glass.png")),
  writePng(
    compose(base, mask, overlay, sample, corners),
    path.join(folder, "mockup.png")
  ),
  fitPicture.toFile(path.join(folder, "fit.png")),
  writeFile(
    path.join(folder, "metadata.json"),
    `${JSON.stringify(metadata, null, 2)}\n`
  ),
]);

const list = (numbers: number[]) =>
  numbers.map((value) => value.toFixed(2)).join(", ");
const notes = [
  `Fitted ${id}: edges (top, right, bottom, left) ragged ${list(fit.rms)} px, bent ${list(fit.bends)} px; the fit covers ${Math.max(0, fit.emptyShare * 100).toFixed(1)}% beyond the mask (${values.occluded ? "its rounded corners and what covers it" : "its rounded corners"}); measured screen ${measuredAspect.toFixed(4)} wide per tall.`,
];
if (fit.ambiguous) {
  notes.push(
    "Which side is the top is a guess here (the sides are nearly equal, steep perspective swapped which pair is flatter, or the device lies nearly sideways): check the larger ring in fit.png is the top-left, and pass --turn 1, 2 or 3 to turn it clockwise if not."
  );
}
if (screen.evenness < UNEVEN) {
  notes.push(
    `The model shaded the green (its darkest 2% are at ${Math.round(screen.evenness * 100)}%); the screen is still fully covered, but check the occluder edges.`
  );
}
if (screenAspectFlag === null) {
  notes.push(
    "The screen aspect is measured; under perspective pass the real one with --screen-aspect."
  );
}
// The build reads the corners, size and aspect from metadata.json; the
// catalog only adds the id and label, in the order the site lists them.
const entry = `  ${JSON.stringify({ id, label })},`;
process.stdout.write(
  `${notes.join("\n")}
Add to design/device-mockups/catalog.json, then run pnpm mockups:build ${id}:
${entry}
`
);
