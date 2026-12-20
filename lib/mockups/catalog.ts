import type { Point, Rect, Size } from "@/lib/document/geometry";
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
  // Visible art in layer pixels, used for tight boxes in designs.
  bounds?: Rect;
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
  // Visible art in layer pixels, used for tight boxes in designs.
  bounds?: Rect;
}

const KINDS: readonly DeviceKind[] = ["phone", "laptop"];

const isKind = (kind: string): kind is DeviceKind =>
  KINDS.some((known) => known === kind);

const toDevice = ({
  bounds,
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
    bounds,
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
const allDevices = built.map(toDevice);
// Keep retired art available to existing designs, versions and handoffs.
export const DEVICES: readonly DeviceMockup[] = allDevices.filter(
  (device) => device.id !== "laptop-open"
);

const [first] = DEVICES;
if (!first) {
  throw new Error("lib/mockups/devices.json lists no devices");
}

export const DEFAULT_DEVICE: DeviceMockup = first;

export const findDevice = (id: string): DeviceMockup | undefined =>
  allDevices.find((device) => device.id === id);
