import { describe, expect, it, vi } from "vitest";

import { coverCrop, MIN_CROP_FRACTION } from "@/lib/document/crop";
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
import {
  imageAdjustmentsSchema,
  mockupElementSchema,
} from "@/lib/document/schema";
import {
  boundEvenSize,
  MAX_ELEMENT_LENGTH,
  resizeDocument,
} from "@/lib/editor/document-ops";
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
import { effectSource, photoClip } from "@/lib/photo-effects/mask";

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

  it("uses the whole device for effects, independent of its screen crop", () => {
    const empty = createMockupElement(PAGE, TEST_PHONE);
    const filled = createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO);
    expect(filled.crop).not.toBeNull();
    expect(effectSource(filled)).toEqual(effectSource(empty));
    expect(effectSource(filled)).toMatchObject({
      assetId: null,
      crop: { height: 1, width: 1, x: 0, y: 0 },
    });
    expect(photoClip(filled)).toEqual({ kind: "box", radius: 0 });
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

  it("scales down evenly, about its centre, rather than pass the size limit", () => {
    // A valid 90,000-wide laptop would make a 150,000-tall phone
    const laptop: MockupElement = {
      ...createMockupElement(PAGE, TEST_LAPTOP),
      height: 56_250,
      rotation: 30,
      width: 90_000,
    };
    expect(mockupElementSchema.safeParse(laptop).success).toBe(true);
    const phone = only<MockupElement>(
      switchDevice(documentWith(laptop), laptop.id, TEST_PHONE)
    );
    expect(phone.height).toBe(MAX_ELEMENT_LENGTH);
    expect(phone.width).toBeCloseTo(60_000);
    expect(centreOf(phone).x).toBeCloseTo(centreOf(laptop).x);
    expect(centreOf(phone).y).toBeCloseTo(centreOf(laptop).y);
    expect(mockupElementSchema.safeParse(phone).success).toBe(true);
  });

  it("changes nothing for the device the mockup already shows", () => {
    // The picture was panned and zoomed on the phone's screen
    const mockup: MockupElement = {
      ...createMockupElement(PAGE, TEST_PHONE, PHOTO.id, PHOTO),
      crop: { height: 0.25, width: 0.125, x: 0.5, y: 0.25 },
    };
    const document = documentWith(mockup);
    expect(switchDevice(document, mockup.id, TEST_PHONE, PHOTO)).toBe(document);
    expect(switchDevice(document, mockup.id, TEST_PHONE)).toBe(document);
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

  it("scales down evenly rather than pass the size limit", () => {
    const wide: ImageElement = {
      ...image,
      crop: null,
      height: 50_000,
      rotation: 0,
      width: 100_000,
    };
    const mockup = mockupFromImage(documentWith(wide), wide.id, TEST_PHONE)
      .elements[0] as MockupElement;
    expect(mockup.height).toBe(MAX_ELEMENT_LENGTH);
    expect(mockup.width).toBeCloseTo(60_000);
    expect(centreOf(mockup).x).toBeCloseTo(centreOf(wide).x);
    expect(centreOf(mockup).y).toBeCloseTo(centreOf(wide).y);
    expect(mockupElementSchema.safeParse(mockup).success).toBe(true);
  });

  it("covers the screen with the whole picture, whatever shape the image was stretched to", () => {
    // A square photo stretched to 800 × 400: its box's shape isn't the
    // photo's, so only the drawn photo can say how to cover the screen
    const stretched: ImageElement = {
      ...createImageElement({ ...PHOTO, height: 500, width: 500 }, PAGE),
      height: 400,
      width: 800,
    };
    for (const shown of [stretched, image]) {
      const mockup = mockupFromImage(documentWith(shown), shown.id, TEST_PHONE)
        .elements[0] as MockupElement;
      expect(mockup.crop).toBeNull();
    }
  });

  it("leaves anything but an image alone", () => {
    const document = documentWith(below);
    expect(mockupFromImage(document, below.id, TEST_PHONE)).toBe(document);
  });

  it("leaves a locked or missing image alone", () => {
    const locked = documentWith({ ...image, locked: true });
    expect(mockupFromImage(locked, image.id, TEST_PHONE)).toBe(locked);
    const gone = documentWith(below);
    expect(mockupFromImage(gone, image.id, TEST_PHONE)).toBe(gone);
  });

  it("keeps effects on the whole device through conversion, saving and resizing", () => {
    const styled = {
      ...image,
      glow: { color: "#123456", size: 4 },
      outline: { color: "#ffffff", width: 3 },
      shadow: { blur: 6, color: "#111111", offsetX: 1, offsetY: 4 },
    };
    expect(mockupDropsLook(styled)).toBe(false);
    const saved = mockupElementSchema.parse(
      mockupFromImage(documentWith(styled), styled.id, TEST_PHONE).elements[0]
    );
    expect(saved).toMatchObject({
      glow: styled.glow,
      outline: styled.outline,
      shadow: styled.shadow,
    });
    const scaled = bakeMockupTransform(saved, {
      rotation: 0,
      scaleX: 2,
      scaleY: 2,
      x: 10,
      y: 30,
    });
    expect(scaled).toMatchObject({
      glow: { size: 8 },
      outline: { width: 6 },
      shadow: { blur: 12, offsetX: 2, offsetY: 8 },
    });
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
    ).toBe(false);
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

  it("keeps the crop inside the picture, scaled evenly", () => {
    const set = only<MockupElement>(
      setMockupCrop(document, mockup.id, {
        height: 2,
        width: 0.5,
        x: 0.9,
        y: -0.2,
      })
    );
    expect(set.crop).toEqual({ height: 1, width: 0.25, x: 0.75, y: 0 });
  });

  it("keeps a panorama's cover crop, though it's thinner than the minimum", () => {
    // A 4,000 x 50 picture covering the phone's screen shows 0.625% of its
    // width; widening that to the minimum would stretch the picture
    const crop = coverCrop(
      { height: 50, width: 4000 },
      { height: 1, width: 0.5 }
    );
    expect(crop.width).toBeLessThan(MIN_CROP_FRACTION);
    const set = only<MockupElement>(
      setMockupCrop(document, mockup.id, { ...crop, x: 0.2 })
    );
    expect(set.crop).toEqual({ ...crop, x: 0.2 });
  });

  it("grows a crop under the minimum evenly", () => {
    const set = only<MockupElement>(
      setMockupCrop(document, mockup.id, {
        height: 0.004,
        width: 0.002,
        x: 0.5,
        y: 0.5,
      })
    );
    expect(set.crop?.width).toBeCloseTo(MIN_CROP_FRACTION);
    expect(set.crop?.height).toBeCloseTo(2 * MIN_CROP_FRACTION);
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

  it("stops a handle at the size limit, keeping its shape", () => {
    const baked = bakeMockupTransform(mockup, {
      rotation: 0,
      scaleX: 1000,
      scaleY: 1000,
      x: 10,
      y: 20,
    });
    expect(baked.height).toBe(MAX_ELEMENT_LENGTH);
    expect(baked.width / baked.height).toBeCloseTo(aspect);
    expect(mockupElementSchema.safeParse(baked).success).toBe(true);
  });

  it("bounds a typed size with one even scale", () => {
    // A side typed into the panel, with the other following the shape
    expect(boundEvenSize({ height: 150_000, width: 90_000 })).toEqual({
      height: MAX_ELEMENT_LENGTH,
      width: 60_000,
    });
    expect(boundEvenSize({ height: 2, width: 1 })).toEqual({
      height: 8,
      width: 4,
    });
    expect(boundEvenSize({ height: 300, width: 200 })).toEqual({
      height: 300,
      width: 200,
    });
    // The upper limit wins when a box can't meet both
    expect(boundEvenSize({ height: 1, width: 200_000 })).toEqual({
      height: 0.5,
      width: MAX_ELEMENT_LENGTH,
    });
  });

  it("keeps its aspect when the design is resized with its content", () => {
    const resized = only<MockupElement>(
      resizeDocument(documentWith(mockup), { height: 1920, width: 1080 }, true)
    );
    expect(resized.width / resized.height).toBeCloseTo(aspect);
    expect(resized.width).toBeLessThan(mockup.width);
  });

  // A 30,000 × 40,000 phone on a 1,000 × 1,000 page, made three times as
  // big: 90,000 × 120,000 is more than the schema takes
  const huge = (rotation: number): DesignDocument => ({
    ...createDocument({ height: 1000, width: 1000 }),
    elements: [
      { ...mockup, height: 40_000, rotation, width: 30_000, x: 100, y: 200 },
    ],
  });
  const tripled = { height: 3000, width: 3000 };

  it("stays within the size limit, keeping its shape and centre, when the page is stretched", () => {
    const before = only<MockupElement>(huge(0));
    const after = only<MockupElement>(resizeDocument(huge(0), tripled, true));
    expect(after.height).toBe(MAX_ELEMENT_LENGTH);
    expect(after.width).toBeCloseTo(75_000);
    expect(centreOf(after).x).toBeCloseTo(centreOf(before).x * 3);
    expect(centreOf(after).y).toBeCloseTo(centreOf(before).y * 3);
    expect(mockupElementSchema.safeParse(after).success).toBe(true);
  });

  it("stays within the size limit, keeping its shape and centre, in a magic resize", () => {
    for (const rotation of [0, 30]) {
      const before = only<MockupElement>(huge(rotation));
      const after = only<MockupElement>(
        magicResize(huge(rotation), tripled, () => ({ height: 0, width: 0 }))
      );
      expect(after.height).toBe(MAX_ELEMENT_LENGTH);
      expect(after.width).toBeCloseTo(75_000);
      expect(after.rotation).toBe(rotation);
      // The page kept its shape, so everything grew three times about its
      // top-left corner
      expect(centreOf(after).x).toBeCloseTo(centreOf(before).x * 3);
      expect(centreOf(after).y).toBeCloseTo(centreOf(before).y * 3);
      expect(mockupElementSchema.safeParse(after).success).toBe(true);
    }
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
