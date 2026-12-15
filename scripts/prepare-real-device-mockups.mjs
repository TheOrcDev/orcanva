import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const root = fileURLToPath(
  new URL("../design/device-mockups", import.meta.url)
);
const desktop = path.join(homedir(), "Desktop", "Orcanva Mockups");
// Affinity reads from the Desktop only. The layers come from
// scripts/build-device-mockups.ts, which writes overlay.png with each
// device's reflection strength, so run that first.
const prepareLayers = async (id) => {
  const dir = `${root}/blender/${id}`;
  await fs.mkdir(`${desktop}/${id}`, { recursive: true });
  await Promise.all(
    ["base.png", "mask.png", "overlay.png", "metadata.json"].map((name) =>
      fs.copyFile(`${dir}/${name}`, `${desktop}/${id}/${name}`)
    )
  );
};
const prepareScreenArtwork = async (kind) => {
  const w = kind === "phone" ? 800 : 1280;
  const h = kind === "phone" ? 1700 : 800;
  const r = kind === "phone" ? 75 : 9;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#0c2630"/><stop offset="1" stop-color="#173f3f"/></linearGradient><clipPath id="clip"><rect width="${w}" height="${h}" rx="${r}"/></clipPath></defs><g clip-path="url(#clip)"><rect width="${w}" height="${h}" fill="url(#bg)"/><circle cx="${w * 0.88}" cy="${h * 0.7}" r="${w * 0.65}" fill="#e4ab79"/><circle cx="${w * 0.7}" cy="${h * 0.76}" r="${w * 0.49}" fill="#edc9a8"/><circle cx="${w * 0.55}" cy="${h * 0.85}" r="${w * 0.4}" fill="#d77b5f"/><text x="${w * 0.09}" y="${h * 0.1}" font-family="Helvetica,sans-serif" font-size="${w * 0.026}" letter-spacing="6" fill="#e4e9de">ORCANVA / STUDIO</text><text x="${w * 0.09}" y="${h * 0.24}" font-family="Georgia,serif" font-size="${w * 0.09}" fill="#fff2da">Make room</text><text x="${w * 0.09}" y="${h * 0.24 + w * 0.11}" font-family="Georgia,serif" font-size="${w * 0.09}" fill="#fff2da">for ideas.</text><text x="${w * 0.09}" y="${h * 0.24 + w * 0.21}" font-family="Helvetica,sans-serif" font-size="${w * 0.025}" fill="#d6dfd3">A little space. A fresh perspective.</text><rect x="${w * 0.09}" y="${h * 0.24 + w * 0.27}" width="${w * 0.27}" height="${w * 0.065}" rx="${w * 0.032}" fill="#fff2da"/><text x="${w * 0.125}" y="${h * 0.24 + w * 0.312}" font-family="Helvetica,sans-serif" font-size="${w * 0.022}" fill="#173b3b">Start creating  →</text></g></svg>`;
  await fs.writeFile(`${root}/${kind}-screen.svg`, svg);
  await sharp(Buffer.from(svg)).png().toFile(`${desktop}/${kind}-screen.png`);
  await fs.copyFile(
    `${desktop}/${kind}-screen.png`,
    `${root}/${kind}-screen.png`
  );
};
const prepareScreenMask = async (kind) => {
  const w = kind === "phone" ? 800 : 1280;
  const h = kind === "phone" ? 1700 : 800;
  const r = kind === "phone" ? 75 : 9;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="white"/></svg>`;
  await sharp(Buffer.from(svg))
    .png()
    .toFile(`${desktop}/${kind}-screen-mask.png`);
};
await Promise.all(
  ["phone-front", "phone-angle", "laptop-front", "laptop-angle"].map(
    prepareLayers
  )
);
await Promise.all(
  ["phone", "laptop"].flatMap((kind) => [
    prepareScreenArtwork(kind),
    prepareScreenMask(kind),
  ])
);
