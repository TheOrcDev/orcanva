import { describe, expect, it } from "vitest";

import {
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { drawnPictureIds } from "@/lib/export/drawn-pictures";
import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";

const PAGE = { height: 720, width: 1280 };
const PICTURE = { height: 10, width: 10 };

const image = (id: string) =>
  createImageElement({ ...PICTURE, id, name: id }, PAGE);

describe("drawnPictureIds", () => {
  it("lists each drawn picture once", () => {
    const document = {
      ...createDocument(PAGE),
      elements: [
        image("a"),
        image("a"),
        createMockupElement(PAGE, DEFAULT_DEVICE, "b", PICTURE),
      ],
    };
    expect(drawnPictureIds(document)).toEqual(["a", "b"]);
  });

  it("leaves out hidden and fully transparent elements and unknown devices", () => {
    const document = {
      ...createDocument(PAGE),
      elements: [
        { ...image("hidden"), visible: false },
        { ...image("clear"), opacity: 0 },
        {
          ...createMockupElement(PAGE, DEFAULT_DEVICE, "unknown", PICTURE),
          deviceId: "tablet-from-the-future",
        },
        {
          ...createMockupElement(PAGE, DEFAULT_DEVICE, "faint", PICTURE),
          opacity: 0,
        },
      ],
    };
    expect(drawnPictureIds(document)).toEqual([]);
  });
});
