// Archived. This drew the first, illustrated devices around the screen
// corners lib/mockups/catalog.ts held then. The catalog now holds the
// rendered devices' corners, so it no longer reproduces the pictures beside
// it; it writes here, never to public/mockup-files, which
// scripts/build-device-mockups.ts owns.
import { mkdir } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import type { Point } from "../../../lib/document/geometry";
import { DEVICES } from "../../../lib/mockups/catalog";
import type { DeviceMockup } from "../../../lib/mockups/catalog";

const PUBLIC = import.meta.dirname;

const CANVAS: Record<string, { width: number; height: number }> = {
  "laptop-angle": { height: 980, width: 1440 },
  "laptop-front": { height: 1000, width: 1400 },
  "phone-angle": { height: 1180, width: 760 },
  "phone-front": { height: 1200, width: 640 },
};

const points = (corners: readonly Point[]) =>
  corners.map((corner) => `${corner.x},${corner.y}`).join(" ");

const centroid = (corners: readonly Point[]): Point => ({
  x: corners.reduce((sum, corner) => sum + corner.x, 0) / corners.length,
  y: corners.reduce((sum, corner) => sum + corner.y, 0) / corners.length,
});

// Pushes each corner out from the middle so the body frames the screen.
const expand = (corners: readonly Point[], amount: number): Point[] => {
  const center = centroid(corners);
  return corners.map((corner) => {
    const dx = corner.x - center.x;
    const dy = corner.y - center.y;
    const length = Math.hypot(dx, dy) || 1;
    return {
      x: corner.x + (dx / length) * amount,
      y: corner.y + (dy / length) * amount,
    };
  });
};

const svg = (width: number, height: number, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${body}
</svg>`;

const notch = (corners: readonly Point[]): Point[] => {
  const [topLeft, topRight] = corners;
  const center = centroid(corners);
  const mid = {
    x: (topLeft.x + topRight.x) / 2,
    y: (topLeft.y + topRight.y) / 2,
  };
  const across = { x: topRight.x - topLeft.x, y: topRight.y - topLeft.y };
  const acrossLength = Math.hypot(across.x, across.y) || 1;
  const inward = {
    x: center.x - mid.x,
    y: center.y - mid.y,
  };
  const inwardLength = Math.hypot(inward.x, inward.y) || 1;
  const half = acrossLength * 0.16;
  const depth = Math.min(36, inwardLength * 0.08);
  const ax = across.x / acrossLength;
  const ay = across.y / acrossLength;
  const ix = (inward.x / inwardLength) * depth;
  const iy = (inward.y / inwardLength) * depth;
  return [
    { x: mid.x - ax * half, y: mid.y - ay * half },
    { x: mid.x + ax * half, y: mid.y + ay * half },
    { x: mid.x + ax * half + ix, y: mid.y + ay * half + iy },
    { x: mid.x - ax * half + ix, y: mid.y - ay * half + iy },
  ];
};

const screenMask = (width: number, height: number, screen: string) =>
  svg(
    width,
    height,
    `<defs>
      <mask id="screen">
        <rect width="100%" height="100%" fill="black"/>
        ${screen}
      </mask>
    </defs>
    <rect width="100%" height="100%" fill="white" mask="url(#screen)"/>`
  );

const frontPhone = (device: DeviceMockup) => {
  const { width, height } = CANVAS[device.id];
  const [origin] = device.corners;
  const screenWidth = device.corners[1].x - origin.x;
  const screenHeight = device.corners[3].y - origin.y;
  const cut = notch(device.corners);
  const screen = `<rect x="${origin.x}" y="${origin.y}" width="${screenWidth}" height="${screenHeight}" rx="36" fill="white"/>
        <polygon points="${points(cut)}" fill="black"/>`;
  const base = svg(
    width,
    height,
    `<defs>
      <mask id="body">
        <rect width="100%" height="100%" fill="white"/>
        <rect x="${origin.x}" y="${origin.y}" width="${screenWidth}" height="${screenHeight}" rx="36" fill="black"/>
        <polygon points="${points(cut)}" fill="white"/>
      </mask>
    </defs>
    <rect x="28" y="24" width="584" height="1152" rx="72" fill="#2a2033" mask="url(#body)"/>
    <circle cx="320" cy="167" r="8" fill="#141018"/>
    <rect x="8" y="280" width="8" height="90" rx="3" fill="#1a1420"/>
    <rect x="624" y="240" width="8" height="140" rx="3" fill="#1a1420"/>`
  );
  const mask = screenMask(width, height, screen);
  const overlay = svg(
    width,
    height,
    `<defs>
      <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="white" stop-opacity="0.45"/>
        <stop offset="0.45" stop-color="white" stop-opacity="0"/>
      </linearGradient>
      <mask id="screen">
        <rect width="100%" height="100%" fill="black"/>
        ${screen}
      </mask>
    </defs>
    <g mask="url(#screen)">
      <rect x="${origin.x}" y="${origin.y}" width="${screenWidth}" height="${screenHeight * 0.45}" fill="url(#glass)"/>
      <rect x="${origin.x + 1}" y="${origin.y + 1}" width="${screenWidth - 2}" height="${screenHeight - 2}" rx="35" fill="none" stroke="white" stroke-opacity="0.55" stroke-width="3"/>
    </g>`
  );
  return { base, height, mask, overlay, width };
};

const frontLaptop = (device: DeviceMockup) => {
  const { width, height } = CANVAS[device.id];
  const [origin] = device.corners;
  const screenWidth = device.corners[1].x - origin.x;
  const screenHeight = device.corners[3].y - origin.y;
  const screen = `<rect x="${origin.x}" y="${origin.y}" width="${screenWidth}" height="${screenHeight}" rx="12" fill="white"/>`;
  const keys = Array.from({ length: 4 }, (_row, row) =>
    Array.from({ length: 14 }, (_column, column) => {
      const x = 180 + column * 74;
      const y = 760 + row * 36;
      return `<rect x="${x}" y="${y}" width="58" height="22" rx="4" fill="#3a3432"/>`;
    }).join("")
  ).join("");
  const base = svg(
    width,
    height,
    `<defs>
      <mask id="lid">
        <rect width="100%" height="100%" fill="white"/>
        ${screen.replace('fill="white"', 'fill="black"')}
      </mask>
    </defs>
    <rect x="160" y="16" width="1080" height="680" rx="28" fill="#3a3432" mask="url(#lid)"/>
    <rect x="80" y="700" width="1240" height="260" rx="28" fill="#2a2624"/>
    ${keys}
    <rect x="560" y="910" width="280" height="16" rx="8" fill="#4a4440"/>`
  );
  const mask = screenMask(width, height, screen);
  const overlay = svg(
    width,
    height,
    `<defs>
      <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="white" stop-opacity="0.4"/>
        <stop offset="0.35" stop-color="white" stop-opacity="0"/>
      </linearGradient>
      <mask id="screen"><rect width="100%" height="100%" fill="black"/>${screen}</mask>
    </defs>
    <g mask="url(#screen)">
      <rect x="${origin.x}" y="${origin.y}" width="${screenWidth}" height="${screenHeight}" fill="url(#glass)"/>
      <rect x="${origin.x + 1}" y="${origin.y + 1}" width="${screenWidth - 2}" height="${screenHeight - 2}" rx="11" fill="none" stroke="white" stroke-opacity="0.5" stroke-width="3"/>
    </g>`
  );
  return { base, height, mask, overlay, width };
};

const angled = (
  device: DeviceMockup,
  body: string,
  deck: string,
  withNotch: boolean
) => {
  const { width, height } = CANVAS[device.id];
  const frame = expand(device.corners, 64);
  const cut = withNotch ? notch(device.corners) : [];
  const screen = `<polygon points="${points(device.corners)}" fill="white"/>
        ${cut.length > 0 ? `<polygon points="${points(cut)}" fill="black"/>` : ""}`;
  const base = svg(
    width,
    height,
    `<defs>
      <mask id="body">
        <rect width="100%" height="100%" fill="white"/>
        <polygon points="${points(device.corners)}" fill="black"/>
        ${cut.length > 0 ? `<polygon points="${points(cut)}" fill="white"/>` : ""}
      </mask>
    </defs>
    ${deck}
    <polygon points="${points(frame)}" fill="${body}" mask="url(#body)"/>`
  );
  const mask = screenMask(width, height, screen);
  const overlay = svg(
    width,
    height,
    `<defs>
      <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="white" stop-opacity="0.5"/>
        <stop offset="0.5" stop-color="white" stop-opacity="0"/>
      </linearGradient>
      <mask id="screen">
        <rect width="100%" height="100%" fill="black"/>
        ${screen}
      </mask>
    </defs>
    <g mask="url(#screen)">
      <polygon points="${points(device.corners)}" fill="url(#glass)"/>
      <polygon points="${points(device.corners)}" fill="none" stroke="white" stroke-opacity="0.55" stroke-width="3"/>
    </g>`
  );
  return { base, height, mask, overlay, width };
};

const artwork = (device: DeviceMockup) => {
  if (device.id === "phone-front") {
    return frontPhone(device);
  }
  if (device.id === "laptop-front") {
    return frontLaptop(device);
  }
  if (device.id === "phone-angle") {
    return angled(device, "#2a2033", "", true);
  }
  const [bottomA, bottomB] = device.corners.toSorted((a, b) => b.y - a.y);
  const bottomLeft = bottomA.x < bottomB.x ? bottomA : bottomB;
  const bottomRight = bottomA.x < bottomB.x ? bottomB : bottomA;
  const deck = `<polygon points="${bottomLeft.x - 40},${bottomLeft.y + 24} ${bottomRight.x + 80},${bottomRight.y + 36} ${bottomRight.x + 40},${bottomRight.y + 220} ${bottomLeft.x - 80},${bottomLeft.y + 200}" fill="#2a2624"/>`;
  return angled(device, "#3a3432", deck, false);
};

const alphaAt = (data: Buffer, width: number, x: number, y: number): number =>
  data[(y * width + x) * 4 + 3];

const render = async (device: DeviceMockup) => {
  const drawn = artwork(device);
  const directory = path.join(PUBLIC, device.id);
  await mkdir(directory, { recursive: true });
  const written = await Promise.all(
    (["base", "mask", "overlay"] as const).map(async (name) => {
      const file = path.join(directory, `${name}.webp`);
      const image = sharp(Buffer.from(drawn[name])).resize(
        drawn.width,
        drawn.height
      );
      await image.webp({ lossless: true }).toFile(file);
      const raw = await sharp(file).ensureAlpha().raw().toBuffer({
        resolveWithObject: true,
      });
      return { data: raw.data, file, width: raw.info.width };
    })
  );
  const [base, mask] = written;
  const center = centroid(device.corners);
  const x = Math.round(center.x);
  const y = Math.round(center.y);
  const screenBase = alphaAt(base.data, base.width, x, y);
  const maskAlpha = alphaAt(mask.data, mask.width, x, y);
  if (screenBase !== 0 || maskAlpha < 250) {
    throw new Error(
      `${device.id} screen is not a hole (base ${screenBase}, mask ${maskAlpha})`
    );
  }
  await Promise.all(
    written.map(async ({ file }) => {
      const bytes = await sharp(file).metadata();
      if (bytes.width !== drawn.width || bytes.height !== drawn.height) {
        throw new Error(`${file} is ${bytes.width}×${bytes.height}`);
      }
    })
  );
};

await Promise.all(DEVICES.map((device) => render(device)));
console.log(`Drew ${DEVICES.length} devices into ${PUBLIC}`);
