import { clampCropShape } from "@/lib/document/crop";
import { mockupCoverCrop } from "@/lib/document/factories";
import type { Point, Size } from "@/lib/document/geometry";
import type {
  DesignDocument,
  ImageCrop,
  ImageElement,
  MockupElement,
} from "@/lib/document/schema";
import { MIN_ELEMENT_SIZE, normalizeRotation } from "@/lib/editor/bake";
import type { NodeTransform } from "@/lib/editor/bake";
import { findElement, updateElement } from "@/lib/editor/document-ops";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";

// Pure document operations on mockups. A mockup's box always has its
// device art's aspect; its crop is null for cover fit, which is also what
// it falls back to when the picture's size isn't known.

const findMockup = (
  document: DesignDocument,
  id: string
): MockupElement | undefined => {
  const element = findElement(document, id);
  return element?.type === "mockup" ? element : undefined;
};

// The longest side a saved element may have (`length` in
// lib/document/schema.ts)
export const MAX_ELEMENT_LENGTH = 100_000;

// A box scaled evenly, so it keeps its shape, until neither side is longer
// than the save route takes and, as far as that allows, neither is shorter
// than an element may be
export const boundEvenSize = (size: Size): Size => {
  if (!(Math.min(size.width, size.height) > 0)) {
    return size;
  }
  const scale = Math.min(
    MAX_ELEMENT_LENGTH / Math.max(size.width, size.height),
    Math.max(1, MIN_ELEMENT_SIZE / Math.min(size.width, size.height))
  );
  // Rounding can't nudge the longest side past the limit
  return {
    height: Math.min(MAX_ELEMENT_LENGTH, size.height * scale),
    width: Math.min(MAX_ELEMENT_LENGTH, size.width * scale),
  };
};

// The box a device takes at a given width, kept within the size limits
const mockupSize = (device: DeviceMockup, width: number): Size =>
  boundEvenSize({
    height: (width * device.size.height) / device.size.width,
    width,
  });

// Boxes turn about their top-left corner, so a turned box's centre isn't
// its unturned one
const centreOf = (box: Point & Size & { rotation: number }): Point => {
  const radians = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  return {
    x: box.x + halfWidth * cos - halfHeight * sin,
    y: box.y + halfWidth * sin + halfHeight * cos,
  };
};

// Where a box of `size`, turned by `rotation`, has its top-left corner when
// its centre is at `centre`
const originAround = (centre: Point, size: Size, rotation: number): Point => {
  const radians = (rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const halfWidth = size.width / 2;
  const halfHeight = size.height / 2;
  return {
    x: centre.x - (halfWidth * cos - halfHeight * sin),
    y: centre.y - (halfWidth * sin + halfHeight * cos),
  };
};

// The cover crop for a device's screen, or cover fit (null) for a device
// this build doesn't know
const coverFor = (deviceId: string, photo: Size): ImageCrop | null => {
  const device = findDevice(deviceId);
  return device ? mockupCoverCrop(photo, device) : null;
};

// Puts a picture on a mockup's screen, cropped from the middle to cover it
export const fillMockup = (
  document: DesignDocument,
  id: string,
  assetId: string,
  photo: Size
): DesignDocument => {
  const mockup = findMockup(document, id);
  if (!mockup) {
    return document;
  }
  return updateElement(document, id, {
    assetId,
    crop: coverFor(mockup.deviceId, photo),
  });
};

// Empties a mockup's screen
export const clearMockup = (
  document: DesignDocument,
  id: string
): DesignDocument =>
  findMockup(document, id)
    ? updateElement(document, id, { assetId: null, crop: null })
    : document;

// Puts a mockup's picture on another device. The box keeps its centre and
// width and takes the new device's aspect, scaled down evenly when that
// makes it taller than an element may be. The crop goes back to covering
// the new screen: worked out from `photo` when the caller knows its size,
// cover fit otherwise.
export const switchDevice = (
  document: DesignDocument,
  id: string,
  device: DeviceMockup,
  photo?: Size
): DesignDocument => {
  const mockup = findMockup(document, id);
  if (!mockup) {
    return document;
  }
  const size = mockupSize(device, mockup.width);
  const origin = originAround(centreOf(mockup), size, mockup.rotation);
  // A mockup still named after its device follows it; a name someone
  // typed stays
  const namedAfterDevice = mockup.name === findDevice(mockup.deviceId)?.label;
  return updateElement(document, id, {
    ...size,
    ...origin,
    crop: mockup.assetId && photo ? mockupCoverCrop(photo, device) : null,
    deviceId: device.id,
    name: namedAfterDevice ? device.label : mockup.name,
  });
};

// Whether an image is mirrored, filtered or has effects (shadow, glow,
// outline), which its mockup won't show, so the Mockups tab can say so
// before the change
export const mockupDropsLook = (image: ImageElement): boolean =>
  image.flipX ||
  image.flipY ||
  image.filter !== null ||
  image.shadow !== null ||
  image.glow !== null ||
  image.outline !== null;

// Turns an image into a mockup showing its picture: centred where the image
// was, as wide as it (or as wide as the size limits allow), in its place in the stack, with the picture covering
// the screen. The mockup keeps the image's id, so whatever pointed at the
// image (the selection, comments) points at the mockup. A mockup has no
// mirroring, filter or effects, so the screen shows the picture as uploaded
// (see `mockupDropsLook`).
export const mockupFromImage = (
  document: DesignDocument,
  imageId: string,
  device: DeviceMockup
): DesignDocument => {
  const image = findElement(document, imageId);
  if (image?.type !== "image") {
    return document;
  }
  // The whole picture's shape, from the part of it the image shows
  const crop = image.crop ?? { height: 1, width: 1, x: 0, y: 0 };
  const photo = {
    height: image.height / crop.height,
    width: image.width / crop.width,
  };
  const size = mockupSize(device, image.width);
  const mockup: MockupElement = {
    ...size,
    ...originAround(centreOf(image), size, image.rotation),
    assetId: image.assetId,
    crop: mockupCoverCrop(photo, device),
    deviceId: device.id,
    groupId: image.groupId,
    id: image.id,
    locked: image.locked,
    name: device.label,
    opacity: image.opacity,
    rotation: image.rotation,
    type: "mockup",
    visible: image.visible,
  };
  return {
    ...document,
    elements: document.elements.map((element) =>
      element.id === imageId ? mockup : element
    ),
  };
};

// Reframes the picture on a mockup's screen, kept inside the picture and
// scaled evenly so the picture keeps its proportions; null goes back to
// cover fit
export const setMockupCrop = (
  document: DesignDocument,
  id: string,
  crop: ImageCrop | null
): DesignDocument =>
  findMockup(document, id)
    ? updateElement(document, id, { crop: crop ? clampCropShape(crop) : null })
    : document;

// Konva's gesture written into the box. Mockups only have corner handles,
// but Shift frees a corner's ratio, so the box scales evenly by the
// gesture's average scale to keep the device's shape, within the size
// limits.
export const bakeMockupTransform = (
  element: MockupElement,
  transform: NodeTransform
): MockupElement => {
  const even = Math.max(
    Math.sqrt(Math.abs(transform.scaleX * transform.scaleY)),
    MIN_ELEMENT_SIZE / element.width,
    MIN_ELEMENT_SIZE / element.height
  );
  return {
    ...element,
    ...boundEvenSize({
      height: element.height * even,
      width: element.width * even,
    }),
    rotation: normalizeRotation(transform.rotation),
    x: transform.x,
    y: transform.y,
  };
};
