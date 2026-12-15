import type { Point, Size } from "@/lib/document/geometry";
import built from "@/lib/mockups/devices.json";

export type DeviceKind = "phone" | "laptop";

export interface DeviceMockup {
  id: string;
  // The id's prefix; the gallery groups by it
  kind: DeviceKind;
  label: string;
  // Width / height of the unwarped screen.
  screenAspect: number;
  // Pixel size shared by the base, the mask, and the overlay. The canvas
  // takes this size before the pictures load, so the page does not jump.
  size: Size;
  // Base-image pixels, top-left origin: top-left, top-right, bottom-right,
  // bottom-left.
  corners: readonly [Point, Point, Point, Point];
  base: string;
  mask: string;
  overlay: string;
  // The device with its sample screen, for galleries and pickers
  preview: string;
}

// One entry of devices.json, which scripts/build-device-mockups.ts writes
// from design/device-mockups/catalog.json and the renders
interface BuiltDevice {
  corners: readonly Point[];
  id: string;
  kind: string;
  label: string;
  screenAspect: number;
  size: Size;
}

const KINDS: readonly DeviceKind[] = ["phone", "laptop"];

const isKind = (kind: string): kind is DeviceKind =>
  KINDS.some((known) => known === kind);

const toDevice = ({
  corners,
  id,
  kind,
  label,
  screenAspect,
  size,
}: BuiltDevice): DeviceMockup => {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  if (corners.length !== 4 || !isKind(kind)) {
    throw new Error(`lib/mockups/devices.json has a broken entry for ${id}`);
  }
  const folder = `/mockup-files/${id}`;
  return {
    base: `${folder}/base.webp`,
    corners: [topLeft, topRight, bottomRight, bottomLeft],
    id,
    kind,
    label,
    mask: `${folder}/mask.webp`,
    overlay: `${folder}/overlay.webp`,
    preview: `${folder}/preview.webp`,
    screenAspect,
    size,
  };
};

// In catalog.json's order; the first is the one the page opens with.
export const DEVICES: readonly DeviceMockup[] = built.map(toDevice);

const [first] = DEVICES;
if (!first) {
  throw new Error("lib/mockups/devices.json lists no devices");
}

export const DEFAULT_DEVICE: DeviceMockup = first;

// Undefined for an id this build doesn't ship (documents keep any id)
export const findDevice = (id: string): DeviceMockup | undefined =>
  DEVICES.find((device) => device.id === id);
