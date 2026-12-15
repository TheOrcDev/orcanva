import { describe, expect, it } from "vitest";

import {
  createDocument,
  createFrameElement,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import type { DesignElement } from "@/lib/document/schema";
import { drawsPicture, pictureMount } from "@/lib/editor/draws-picture";
import { drawnPictureIds } from "@/lib/export/drawn-pictures";
import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";

const PAGE = { height: 720, width: 1280 };
const PICTURE = { height: 10, width: 10 };

const image = createImageElement({ ...PICTURE, id: "photo" }, PAGE);
const frame = { ...createFrameElement(PAGE), assetId: "photo" };
const mockup = createMockupElement(PAGE, DEFAULT_DEVICE, "photo", PICTURE);

const LOOKS = [
  { opacity: 1, visible: true },
  { opacity: 0.01, visible: true },
  { opacity: 0, visible: true },
  { opacity: 1, visible: false },
  { opacity: 0, visible: false },
];

describe("drawsPicture", () => {
  it("draws the picture of a visible element with any opacity above 0%", () => {
    expect(drawsPicture({ opacity: 1, visible: true })).toBe(true);
    expect(drawsPicture({ opacity: 0.01, visible: true })).toBe(true);
  });

  it("draws nothing for a hidden element or one at 0% opacity", () => {
    expect(drawsPicture({ opacity: 1, visible: false })).toBe(false);
    expect(drawsPicture({ opacity: 0, visible: true })).toBe(false);
  });

  it("agrees with what an export prepares, for images, frames and mockups", () => {
    for (const element of [image, frame, mockup] as DesignElement[]) {
      for (const look of LOOKS) {
        const shown = { ...element, ...look } as DesignElement;
        const prepared = drawnPictureIds({
          ...createDocument(PAGE),
          elements: [shown],
        });
        expect(prepared.length > 0).toBe(drawsPicture(shown));
      }
    }
  });
});

describe("what an image, frame or mockup mounts", () => {
  it("mounts the picture while it draws", () => {
    for (const element of [image, frame, mockup]) {
      expect(pictureMount(element)).toBe("picture");
      expect(pictureMount({ ...element, opacity: 0.01 })).toBe("picture");
    }
  });

  it("mounts an empty stand-in at 0% opacity, so it can still be reached", () => {
    for (const element of [image, frame, mockup]) {
      expect(pictureMount({ ...element, opacity: 0 })).toBe("stand-in");
    }
  });

  // The stand-in loads and waits for nothing, but keeps the box's size for
  // the handles of a hidden element selected from Layers
  it("mounts the empty stand-in for a hidden one too", () => {
    for (const element of [image, frame, mockup]) {
      expect(pictureMount({ ...element, visible: false })).toBe("stand-in");
      expect(pictureMount({ ...element, opacity: 0, visible: false })).toBe(
        "stand-in"
      );
    }
  });
});
