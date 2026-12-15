// Copies the Affinity documents and their exports from the Desktop into
// design/device-mockups/affinity. The page's layers in public/mockup-files and
// preview.png come from scripts/build-device-mockups.ts, not from here.
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = path.join(homedir(), "Desktop", "Orcanva Mockups");
const design = path.join(root, "design/device-mockups");
const ids = ["phone-front", "phone-angle", "laptop-front", "laptop-angle"];
const install = async (id) => {
  const folder = path.join(source, id);
  const dest = path.join(design, "affinity", id);
  await fs.mkdir(dest, { recursive: true });
  await Promise.all(
    [
      `${id}.af`,
      "mockup.png",
      "base-export.png",
      "mask-export.png",
      "overlay-export.png",
    ].map((name) => fs.copyFile(path.join(folder, name), path.join(dest, name)))
  );
};
await Promise.all(ids.map(install));
