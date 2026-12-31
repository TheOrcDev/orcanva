import type { Rect } from "@/lib/document/geometry";
import type { ImageCrop, MockupElement } from "@/lib/document/schema";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";

type Art = Pick<DeviceMockup, "bounds" | "size">;

export const deviceBox = ({ bounds, size }: Art): Rect =>
  bounds ?? { ...size, x: 0, y: 0 };

// The device window at any raster resolution, independent of the picture
// crop inside the screen.
export const deviceCrop = (device: Art): ImageCrop => {
  const { x, y, width, height } = deviceBox(device);
  const { size } = device;
  return {
    height: height / size.height,
    width: width / size.width,
    x: x / size.width,
    y: y / size.height,
  };
};

// Old boxes covered the full layer. Translate along the rotated axes,
// preserving independent horizontal and vertical scales, exactly once.
export const trimLegacyMockup = (element: MockupElement): MockupElement => {
  if (element.tightBox) {
    return element;
  }
  const device = findDevice(element.deviceId);
  if (!device?.bounds) {
    return element;
  }
  const { size, bounds } = device;
  const scaleX = element.width / size.width;
  const scaleY = element.height / size.height;
  const dx = bounds.x * scaleX;
  const dy = bounds.y * scaleY;
  const angle = ((element.rotation % 360) * Math.PI) / 180;
  return {
    ...element,
    height: bounds.height * scaleY,
    legacyAnchorDeviceId: device.id,
    tightBox: true,
    width: bounds.width * scaleX,
    x: element.x + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: element.y + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
};
