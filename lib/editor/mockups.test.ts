import { describe, expect, it, vi } from "vitest";

import { coverCrop } from "@/lib/document/crop";
import {
  createDocument,
  createImageElement,
  createMockupElement,
  createBoxElement,
} from "@/lib/document/factories";
import type { Point } from "@/lib/document/geometry";
import {
  TEST_DEVICES,
  TEST_LAPTOP,
  TEST_PHONE,
} from "@/lib/document/mockup-test-devices";
import type {
  DesignDocument,
  DesignElement,
  ImageElement,
  MockupElement,
} from "@/lib/document/schema";
import { imageAdjustmentsSchema } from "@/lib/document/schema";
import { resizeDocument } from "@/lib/editor/document-ops";
import { magicResize } from "@/lib/editor/magic-resize";
import {
  bakeMockupTransform,
  clearMockup,
  fillMockup,
  mockupDropsLook,
  mockupFromImage,
  setMockupCrop,
  switchDevice,
} from "@/lib/editor/mockups";

// Looked up when a test runs, after the devices exist
vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => TEST_DEVICES.find((device) => device.id === id),
}));

const PAGE = { height: 720, width: 1280 };
const PHOTO = {
  height: 600,
  id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  width: 1200,
};

const documentWith = (...elements: DesignElement[]): DesignDocument => ({
  ...createDocument(PAGE),
  elements,
});

const only = <T extends DesignElement>(document: DesignDocument): T =>
  document.elements[0] as T;

// The centre of a box that turns about its top-left corner
const centreOf = (box: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}): Point => {
  const radians = (box.rotation * Math.PI) / 180;
  return {
    x:
      box.x +
      (box.width / 2) * Math.cos(radians) -
      (box.height / 2) * Math.sin(radians),
    y:
      box.y +
      (box.width / 2) * Math.sin(radians) +
      (box.height / 2) * Math.cos(radians),
  };
};

describe("createMockupElement", () => {
  it("centres an empty device on the page, as large as fits in 70% of it", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    expect(mockup).toMatchObject({
      assetId: null,
      crop: null,
      deviceId: TEST_PHONE.id,
      name: TEST_PHONE.label,
      type: "mockup",
    });
    expect(mockup.height).toBeCloseTo(PAGE.height * 0.7);
    expect(mockup.width / mockup.height).toBeCloseTo(0.6);
    expect(centreOf(mockup).x).toBeCloseTo(PAGE.width / 2);
    expect(centreOf(mockup).y).toBeCloseTo(PAGE.height / 2);
  });

  it("crops a picture to cover the device's screen", () => {
    const story = { height: 1920, width: 1080 };
    const mockup = createMockupElement(story, TEST_LAPTOP, PHOTO.id, PHOTO);
    expect(mockup.width).toBeCloseTo(story.width * 0.7);
    expect(mockup.width / mockup.height).toBeCloseTo(1.6);
    expect(mockup.assetId).toBe(PHOTO.id);
    expect(mockup.crop).toEqual(coverCrop(PHOTO, { height: 1, width: 1.6 }));
  });
});

describe("fillMockup", () => {
  it("puts a picture on the screen, cropped to cover it", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const filled = only<MockupElement>(
      fillMockup(documentWith(mockup), mockup.id, PHOTO.id, PHOTO)
    );
    expect(filled.assetId).toBe(PHOTO.id);
    // A 2:1 picture on a 1:2 screen shows its middle quarter
    expect(filled.crop).toEqual({ height: 1, width: 0.25, x: 0.375, y: 0 });
    expect(filled).toMatchObject({
      height: mockup.height,
      width: mockup.width,
    });
  });

  it("covers by fit for a device this build doesn't know", () => {
    const mockup = {
      ...createMockupElement(PAGE, TEST_PHONE),
      deviceId: "tablet",
    };
    const filled = only<MockupElement>(
      fillMockup(documentWith(mockup), mockup.id, PHOTO.id, PHOTO)
    );
    expect(filled).toMatchObject({ assetId: PHOTO.id, crop: null });
  });

  it("leaves other elements alone", () => {
    const box = createBoxElement("rect", PAGE);
    const document = documentWith(box);
    expect(fillMockup(document, box.id, PHOTO.id, PHOTO)).toBe(document);
  });
});

describe("clearMockup", () => {
  it("empties the screen", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO);
    const cleared = only<MockupElement>(
      clearMockup(documentWith(mockup), mockup.id)
    );
    expect(cleared).toMatchObject({ assetId: null, crop: null });
    expect(cleared.deviceId).toBe(TEST_PHONE.id);
  });

  it("changes nothing on an empty mockup", () => {
    const document = documentWith(createMockupElement(PAGE, TEST_PHONE));
    expect(clearMockup(document, only(document).id)).toBe(document);
  });
});

describe("switchDevice", () => {
  it("keeps the centre and the width and takes the new device's aspect", () => {
    const mockup = {
      ...createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO),
      rotation: 30,
    };
    const switched = only<MockupElement>(
      switchDevice(documentWith(mockup), mockup.id, TEST_LAPTOP)
    );
    expect(switched.deviceId).toBe(TEST_LAPTOP.id);
    expect(switched.width).toBeCloseTo(mockup.width);
    expect(switched.height).toBeCloseTo((mockup.width * 1000) / 1600);
    expect(centreOf(switched).x).toBeCloseTo(centreOf(mockup).x);
    expect(centreOf(switched).y).toBeCloseTo(centreOf(mockup).y);
    expect(switched.rotation).toBe(30);
    // Cover fit, as the picture's size isn't known here
    expect(switched).toMatchObject({ assetId: PHOTO.id, crop: null });
  });

  it("crops the picture to cover the new screen when its size is known", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO);
    const switched = only<MockupElement>(
      switchDevice(documentWith(mockup), mockup.id, TEST_LAPTOP, PHOTO)
    );
    expect(switched.crop).toEqual(coverCrop(PHOTO, { height: 1, width: 1.6 }));
  });

  it("keeps an empty mockup's crop null", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const switched = only<MockupElement>(
      switchDevice(documentWith(mockup), mockup.id, TEST_LAPTOP, PHOTO)
    );
    expect(switched).toMatchObject({ assetId: null, crop: null });
  });

  it("renames a mockup named after its device, and keeps a typed name", () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const renamed = { ...mockup, id: "renamed", name: "Hero shot" };
    const document = switchDevice(
      switchDevice(documentWith(mockup, renamed), mockup.id, TEST_LAPTOP),
      renamed.id,
      TEST_LAPTOP
    );
    expect(document.elements.map((element) => element.name)).toEqual([
      TEST_LAPTOP.label,
      "Hero shot",
    ]);
  });
});

describe("mockupFromImage", () => {
  const image: ImageElement = {
    ...createImageElement(PHOTO, PAGE),
    // Showing the left half of the picture, squarely
    crop: { height: 1, width: 0.5, x: 0, y: 0 },
    groupId: "group",
    height: 300,
    opacity: 0.8,
    rotation: 90,
    width: 300,
    x: 600,
    y: 200,
  };
  const below = createBoxElement("rect", PAGE);
  const above = createBoxElement("ellipse", PAGE);

  it("puts the image's picture on a device in its place", () => {
    const document = mockupFromImage(
      documentWith(below, image, above),
      image.id,
      TEST_PHONE
    );
    expect(document.elements.map((element) => element.type)).toEqual([
      "rect",
      "mockup",
      "ellipse",
    ]);
    const mockup = document.elements[1] as MockupElement;
    expect(mockup).toMatchObject({
      assetId: PHOTO.id,
      deviceId: TEST_PHONE.id,
      groupId: "group",
      // Whatever pointed at the image points at the mockup
      id: image.id,
      opacity: 0.8,
      rotation: 90,
      type: "mockup",
    });
    expect(mockup.width).toBeCloseTo(300);
    expect(mockup.height).toBeCloseTo(500);
    expect(centreOf(mockup).x).toBeCloseTo(centreOf(image).x);
    expect(centreOf(mockup).y).toBeCloseTo(centreOf(image).y);
  });

  it("crops the whole picture to cover the screen", () => {
    const mockup = mockupFromImage(documentWith(image), image.id, TEST_PHONE)
      .elements[0] as MockupElement;
    expect(mockup.crop).toEqual(coverCrop(PHOTO, { height: 1, width: 0.5 }));
  });

  it("leaves anything but an image alone", () => {
    const document = documentWith(below);
    expect(mockupFromImage(document, below.id, TEST_PHONE)).toBe(document);
  });

  it("shows the picture without the image's mirroring or filter", () => {
    const styled: ImageElement = {
      ...image,
      filter: {
        adjust: imageAdjustmentsSchema.parse({}),
        preset: "mono",
        strength: 100,
      },
      flipX: true,
    };
    expect(mockupDropsLook(image)).toBe(false);
    expect(mockupDropsLook(styled)).toBe(true);
    expect(mockupDropsLook({ ...image, flipY: true })).toBe(true);
    expect(
      mockupDropsLook({
        ...image,
        shadow: { blur: 8, color: "#000000", offsetX: 0, offsetY: 4 },
      })
    ).toBe(true);
    const [mockup] = mockupFromImage(
      documentWith(styled),
      styled.id,
      TEST_PHONE
    ).elements;
    expect(mockup).not.toHaveProperty("flipX");
    expect(mockup).not.toHaveProperty("filter");
  });
});

describe("setMockupCrop", () => {
  const mockup = createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO);
  const document = documentWith(mockup);

  it("keeps the crop inside the picture", () => {
    const set = only<MockupElement>(
      setMockupCrop(document, mockup.id, {
        height: 2,
        width: 0.5,
        x: 0.9,
        y: -0.2,
      })
    );
    expect(set.crop).toEqual({ height: 1, width: 0.5, x: 0.5, y: 0 });
  });

  it("goes back to cover fit with null", () => {
    const set = only<MockupElement>(setMockupCrop(document, mockup.id, null));
    expect(set.crop).toBeNull();
    expect(set.assetId).toBe(PHOTO.id);
  });
});

describe("keeping a mockup's shape", () => {
  const mockup = createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO);
  const aspect = mockup.width / mockup.height;

  it("scales evenly from a handle that stretched it", () => {
    const baked = bakeMockupTransform(mockup, {
      rotation: 0,
      scaleX: 2,
      scaleY: 0.5,
      x: 10,
      y: 20,
    });
    expect(baked.width / baked.height).toBeCloseTo(aspect);
    expect(baked.width).toBeCloseTo(mockup.width);
    expect(baked).toMatchObject({ x: 10, y: 20 });
  });

  it("keeps its aspect when the design is resized with its content", () => {
    const resized = only<MockupElement>(
      resizeDocument(documentWith(mockup), { height: 1920, width: 1080 }, true)
    );
    expect(resized.width / resized.height).toBeCloseTo(aspect);
    expect(resized.width).toBeLessThan(mockup.width);
  });

  it("keeps its aspect in a magic resize, even covering the page", () => {
    const fullPage = {
      ...mockup,
      height: PAGE.height,
      width: PAGE.height * aspect,
      x: 0,
      y: 0,
    };
    for (const target of [
      { height: 1920, width: 1080 },
      { height: 396, width: 1584 },
    ]) {
      const resized = magicResize(documentWith(fullPage), target, () => ({
        height: 0,
        width: 0,
      }));
      const after = only<MockupElement>(resized);
      expect(after.width / after.height).toBeCloseTo(aspect);
      expect(after.crop).toEqual(mockup.crop);
    }
  });
});
