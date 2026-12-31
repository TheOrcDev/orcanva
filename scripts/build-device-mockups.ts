// Turns each device's layers in design/device-mockups/renders into the
// site's files: public/mockup-files/<id>/{base,mask,overlay,preview}.webp
// and lib/mockups/devices.json, which lib/mockups/catalog.ts reads. The
// devices and their order come from design/device-mockups/catalog.json; the
// corners, size and screen aspect come from each render's metadata.json, so
// the render is the source of truth. It also draws each device with the
// sample screen through the same composite the page's shader uses
// (renders/<id>/mockup.png, which preview.webp is made from), and lays them
// out two by two in design/device-mockups/preview.png.
//
// Run after scripts/generate-device-mockup.ts:
//   pnpm mockups:build [device-id ...]
// With no ids it rebuilds every device in the catalog; with ids it rebuilds
// those and keeps the others' entries in devices.json as the last build left
// them. Either way it fails, writing nothing, when a device it was to build
// has no render.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import type { Rgba } from "../lib/mockups/raster";
import {
  composeMockup,
  fitPhotoToScreen,
  readRgba,
} from "../lib/mockups/raster";
import { REFLECTION_STRENGTH, reflection, writePng } from "./mockup-raster";
import type { RenderMetadata } from "./mockup-raster";

const ROOT = path.join(import.meta.dirname, "..");
const DESIGN = path.join(ROOT, "design/device-mockups");
const CATALOG = path.join(DESIGN, "catalog.json");
const RENDERS = path.join(DESIGN, "renders");
const PUBLIC = path.join(ROOT, "public/mockup-files");
const DEVICES_JSON = path.join(ROOT, "lib/mockups/devices.json");

// Matches MAX_IMAGE_SIDE: the page uploads device art at its own size
const MAX_SIDE = 4096;
const KINDS = new Set(["phone", "laptop"]);
const LAYERS = ["base.webp", "mask.webp", "overlay.webp", "preview.webp"];

const PREVIEW_SIDE = 640;
const PREVIEW_QUALITY = 85;

const SHEET_CELL = 700;
const SHEET_GAP = 20;
const SHEET_BACKGROUND = { alpha: 1, b: 239, g: 244, r: 246 };

interface CatalogEntry {
  id: string;
  label: string;
}

// One entry of lib/mockups/devices.json, keys in the order they're written
interface BuiltDevice {
  bounds: { height: number; width: number; x: number; y: number };
  corners: RenderMetadata["corners"];
  id: string;
  kind: string;
  label: string;
  screenAspect: number;
  size: { height: number; width: number };
}

const kindOf = (id: string) => id.split("-")[0];

const readCatalog = async (): Promise<CatalogEntry[]> => {
  const entries = JSON.parse(await readFile(CATALOG, "utf-8")) as unknown;
  if (!Array.isArray(entries)) {
    throw new TypeError(`${CATALOG} is not a list`);
  }
  const seen = new Set<string>();
  return entries.map((entry: unknown) => {
    const { id, label } = (entry ?? {}) as Partial<CatalogEntry>;
    if (typeof id !== "string" || typeof label !== "string") {
      throw new TypeError(`${CATALOG}: every entry needs an id and a label`);
    }
    if (!KINDS.has(kindOf(id))) {
      throw new Error(`${id}: an id starts with phone- or laptop-`);
    }
    if (seen.has(id)) {
      throw new Error(`${id} is in ${CATALOG} twice`);
    }
    seen.add(id);
    return { id, label };
  });
};

const readPrevious = async (): Promise<BuiltDevice[]> =>
  existsSync(DEVICES_JSON)
    ? (JSON.parse(await readFile(DEVICES_JSON, "utf-8")) as BuiltDevice[])
    : [];

const checkMetadata = (id: string, metadata: RenderMetadata) => {
  const { corners, height, screenAspect, width } = metadata;
  const inside = corners.every(
    ({ x, y }) => x >= 0 && y >= 0 && x <= width && y <= height
  );
  const valid =
    corners.length === 4 &&
    inside &&
    Math.max(width, height) <= MAX_SIDE &&
    screenAspect > 0 &&
    Number.isFinite(screenAspect);
  if (!valid) {
    throw new Error(`renders/${id}/metadata.json is out of range`);
  }
};

// Keep the standalone tool's composition. In designs the selection box
// follows the visible device, including any hand holding it.
const deviceBounds = ({ data, width, height }: Rgba) => {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) {
        continue;
      }
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) {
    throw new Error("The device layer is entirely transparent");
  }
  return { height: bottom - top + 1, width: right - left + 1, x: left, y: top };
};

const build = async ({ id, label }: CatalogEntry): Promise<BuiltDevice> => {
  const folder = path.join(RENDERS, id);
  const out = path.join(PUBLIC, id);
  const metadata = JSON.parse(
    await readFile(path.join(folder, "metadata.json"), "utf-8")
  ) as RenderMetadata;
  checkMetadata(id, metadata);
  await mkdir(out, { recursive: true });
  const [base, mask, glass] = await Promise.all(
    ["base.png", "mask.png", "glass.png"].map((name) =>
      readRgba(path.join(folder, name))
    )
  );
  if (base.width !== metadata.width || base.height !== metadata.height) {
    throw new Error(`renders/${id}/base.png doesn't match its metadata.json`);
  }
  const overlay = reflection(glass, REFLECTION_STRENGTH);
  const kind = kindOf(id);
  const screen = await fitPhotoToScreen(
    metadata,
    await readRgba(path.join(DESIGN, `${kind}-screen.png`)),
    null
  );
  const mockup = composeMockup(metadata, base, mask, overlay, screen, null);
  await Promise.all([
    writePng(mockup, path.join(folder, "mockup.png")).then(() =>
      sharp(path.join(folder, "mockup.png"))
        .resize({ fit: "inside", height: PREVIEW_SIDE, width: PREVIEW_SIDE })
        .webp({ quality: PREVIEW_QUALITY })
        .toFile(path.join(out, "preview.webp"))
    ),
    sharp(path.join(folder, "base.png"))
      .webp({ quality: 95 })
      .toFile(path.join(out, "base.webp")),
    sharp(path.join(folder, "mask.png"))
      .webp({ lossless: true })
      .toFile(path.join(out, "mask.webp")),
    writePng(overlay, path.join(folder, "overlay.png")).then(() =>
      sharp(path.join(folder, "overlay.png"))
        .webp({ lossless: true })
        .toFile(path.join(out, "overlay.webp"))
    ),
  ]);
  process.stdout.write(`Built ${id}\n`);
  return {
    bounds: deviceBounds(base),
    corners: metadata.corners,
    id,
    kind,
    label,
    screenAspect: metadata.screenAspect,
    size: { height: metadata.height, width: metadata.width },
  };
};

// Every device's sample composite on one sheet, to check them by eye
const sheet = async (devices: readonly BuiltDevice[]) => {
  const shown = devices.filter((device) =>
    existsSync(path.join(RENDERS, device.id, "mockup.png"))
  );
  const cells = await Promise.all(
    shown.map(async (device, index) => ({
      input: await sharp(path.join(RENDERS, device.id, "mockup.png"))
        .resize(SHEET_CELL, SHEET_CELL, {
          background: SHEET_BACKGROUND,
          fit: "contain",
        })
        .png()
        .toBuffer(),
      left: (index % 2) * (SHEET_CELL + SHEET_GAP) + SHEET_GAP,
      top: Math.floor(index / 2) * (SHEET_CELL + SHEET_GAP) + SHEET_GAP,
    }))
  );
  const rows = Math.max(1, Math.ceil(shown.length / 2));
  const image = await sharp({
    create: {
      background: "#f6f4ef",
      channels: 4,
      height: rows * (SHEET_CELL + SHEET_GAP) + SHEET_GAP,
      width: 2 * (SHEET_CELL + SHEET_GAP) + SHEET_GAP,
    },
  })
    .composite(cells)
    .png()
    .toBuffer();
  await writeFile(path.join(DESIGN, "preview.png"), image);
};

const hasRender = (id: string) =>
  existsSync(path.join(RENDERS, id, "metadata.json"));

const hasFiles = (id: string) =>
  LAYERS.every((file) => existsSync(path.join(PUBLIC, id, file)));

const catalog = await readCatalog();
const requested = process.argv.slice(2);
for (const id of requested) {
  if (!catalog.some((entry) => entry.id === id)) {
    throw new Error(`${id} is not in ${CATALOG}`);
  }
}
const full = requested.length === 0;
const targets = catalog.filter((entry) => full || requested.includes(entry.id));
// Fails before writing anything, so a device that shipped before never
// drops out of devices.json and a requested one is never quietly skipped
const missing = targets.filter((entry) => !hasRender(entry.id));
if (missing.length > 0) {
  throw new Error(
    `No render for ${missing.map((entry) => entry.id).join(", ")}: renders/<id>/metadata.json is missing (run scripts/generate-device-mockup.ts first)`
  );
}
const built = await Promise.all(targets.map(build));

// A partial build keeps the other devices as the last build left them, as
// long as their files are still there
const previous = full ? [] : await readPrevious();
const devices = catalog.flatMap(({ id, label }) => {
  const fresh = built.find((device) => device.id === id);
  if (fresh) {
    return [fresh];
  }
  const kept = previous.find((device) => device.id === id);
  return kept && hasFiles(id) ? [{ ...kept, label }] : [];
});
if (devices.length === 0) {
  throw new Error("No device has a render; devices.json would be empty");
}
await writeFile(DEVICES_JSON, `${JSON.stringify(devices, null, 2)}\n`);
await sheet(devices);

// The site should ship every device the catalog lists. A full build always
// does; a partial one can leave out a device it wasn't asked for that has
// never been built.
const absent = catalog.filter(
  (entry) => !devices.some((device) => device.id === entry.id)
);
if (absent.length > 0) {
  process.stderr.write(
    `devices.json is missing ${absent.map((entry) => entry.id).join(", ")}: build them once their renders exist\n`
  );
}
