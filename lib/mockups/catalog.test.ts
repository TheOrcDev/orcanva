import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import type { Size } from "@/lib/document/geometry";
import { DEFAULT_DEVICE, DEVICES, findDevice } from "@/lib/mockups/catalog";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

const PUBLIC = path.join(import.meta.dirname, "../../public");
// The build's preview.webp, on its long side
const PREVIEW_SIDE = 640;

const onDisk = (file: string) => path.join(PUBLIC, file.replace(/^\//u, ""));

// The pixel size from a WebP header, without decoding the picture.
const webpSize = (file: string): Size => {
  const bytes = readFileSync(file);
  const fourCc = (offset: number) =>
    bytes.toString("ascii", offset, offset + 4);
  if (fourCc(0) !== "RIFF" || fourCc(8) !== "WEBP") {
    throw new Error(`${file} is not a WebP`);
  }
  const chunk = fourCc(12);
  if (chunk === "VP8X") {
    return {
      height: bytes.readUIntLE(27, 3) + 1,
      width: bytes.readUIntLE(24, 3) + 1,
    };
  }
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return {
      // oxlint-disable-next-line no-bitwise -- 14-bit fields of a header word
      height: ((bits >> 14) & 0x3f_ff) + 1,
      // oxlint-disable-next-line no-bitwise -- 14-bit fields of a header word
      width: (bits & 0x3f_ff) + 1,
    };
  }
  if (chunk === "VP8 ") {
    return {
      // oxlint-disable-next-line no-bitwise -- the top two bits are scale
      height: bytes.readUInt16LE(28) & 0x3f_ff,
      // oxlint-disable-next-line no-bitwise -- the top two bits are scale
      width: bytes.readUInt16LE(26) & 0x3f_ff,
    };
  }
  throw new Error(`${file} has an unknown WebP chunk ${chunk}`);
};

interface CatalogEntry {
  id: string;
  label: string;
}

const catalog = JSON.parse(
  readFileSync(
    path.join(import.meta.dirname, "../../design/device-mockups/catalog.json"),
    "utf-8"
  )
) as CatalogEntry[];

// devices.json may lag catalog.json while a device's render is missing (the
// full build fails until it lists every one), but never adds a device, or
// reorders or relabels one
describe("device catalog", () => {
  it("lists built devices in catalog.json's order, the first as the default", () => {
    const ids = DEVICES.map((device) => device.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEFAULT_DEVICE).toBe(DEVICES[0]);
    const order = catalog.map((entry) => entry.id);
    const positions = ids.map((id) => order.indexOf(id));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));
    for (const device of DEVICES) {
      const entry = catalog.find(({ id }) => id === device.id);
      expect(device.label).toBe(entry?.label);
      expect(device.kind).toBe(device.id.split("-")[0]);
      expect(findDevice(device.id)).toBe(device);
    }
    expect(findDevice("not-a-device")).toBeUndefined();
  });

  it("offers distinct new views and resolves old designs without a duplicate tile", () => {
    expect(DEVICES.some((device) => device.id === "laptop-open")).toBe(false);
    const retired = findDevice("laptop-open");
    expect(retired?.id).toBe("laptop-open");
    expect(retired?.bounds).toEqual({
      height: 928,
      width: 1183,
      x: 185,
      y: 147,
    });
    if (!retired) {
      throw new Error("Missing legacy laptop");
    }
    for (const file of [retired.base, retired.mask, retired.overlay]) {
      expect(webpSize(onDisk(file))).toEqual(retired.size);
    }
    for (const id of [
      "phone-side",
      "phone-isometric",
      "laptop-left",
      "laptop-above",
    ]) {
      expect(findDevice(id)?.id).toBe(id);
    }
  });

  it("gives each device a finite screen and its four pictures", () => {
    for (const device of DEVICES) {
      expect(device.screenAspect).toBeGreaterThan(0);
      expect(Number.isFinite(device.screenAspect)).toBe(true);
      for (const corner of device.corners) {
        expect(Number.isFinite(corner.x)).toBe(true);
        expect(Number.isFinite(corner.y)).toBe(true);
      }
      for (const file of [
        device.base,
        device.mask,
        device.overlay,
        device.preview,
      ]) {
        expect(existsSync(onDisk(file)), file).toBe(true);
      }
    }
  });

  it("keeps each device's three layers at its size, corners inside", () => {
    for (const device of DEVICES) {
      const { size } = device;
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(
        MAX_IMAGE_SIDE
      );
      for (const file of [device.base, device.mask, device.overlay]) {
        expect(webpSize(onDisk(file)), file).toEqual(size);
      }
      for (const corner of device.corners) {
        expect(corner.x).toBeGreaterThanOrEqual(0);
        expect(corner.y).toBeGreaterThanOrEqual(0);
        expect(corner.x).toBeLessThanOrEqual(size.width);
        expect(corner.y).toBeLessThanOrEqual(size.height);
      }
    }
  });

  it.each(DEVICES)(
    "bounds $id at the outermost visible pixels of the shipped layer",
    async (device) => {
      const { data, info } = await sharp(onDisk(device.base))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const columns = new Uint8Array(info.width);
      const rows = new Uint8Array(info.height);
      for (let i = 0; i < info.height * info.width; i += 1) {
        if (data[i * 4 + 3]) {
          columns[i % info.width] = 1;
          rows[Math.floor(i / info.width)] = 1;
        }
      }
      const x = columns.indexOf(1);
      const y = rows.indexOf(1);
      expect(device.bounds, device.id).toEqual({
        height: rows.lastIndexOf(1) - y + 1,
        width: columns.lastIndexOf(1) - x + 1,
        x,
        y,
      });
    }
  );

  it("keeps the side phone's glass from washing out dark screens", async () => {
    const device = findDevice("phone-side");
    if (!device) {
      throw new Error("Missing side phone");
    }
    const [mask, overlay] = await Promise.all(
      [device.mask, device.overlay].map((file) =>
        sharp(onDisk(file)).extractChannel("alpha").raw().toBuffer()
      )
    );
    let pixels = 0;
    let reflection = 0;
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] === 255) {
        pixels += 1;
        reflection += overlay[i];
      }
    }
    expect(pixels).toBeGreaterThan(0);
    // The other views average at most 8% white over the screen. Allow
    // local highlights but keep the average below 10% after a re-render.
    expect(reflection / (pixels * 255)).toBeLessThan(0.1);
  });

  it("keeps previews small, at the device's proportions", () => {
    for (const device of DEVICES) {
      const preview = webpSize(onDisk(device.preview));
      expect(Math.max(preview.width, preview.height)).toBe(PREVIEW_SIDE);
      expect(preview.width / preview.height).toBeCloseTo(
        device.size.width / device.size.height,
        2
      );
    }
  });
});
