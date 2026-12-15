import type { Size } from "@/lib/document/geometry";
import type { DeviceKind, DeviceMockup } from "@/lib/mockups/catalog";

// Fixed devices for tests, so they don't follow the live catalog. The
// screen is inset 100 px from the art's edges.
const testDevice = (
  id: string,
  kind: DeviceKind,
  size: Size,
  screenAspect: number
): DeviceMockup => ({
  base: `/mockup-files/${id}/base.webp`,
  corners: [
    { x: 100, y: 100 },
    { x: size.width - 100, y: 100 },
    { x: size.width - 100, y: size.height - 100 },
    { x: 100, y: size.height - 100 },
  ],
  id,
  kind,
  label: `Test ${kind}`,
  mask: `/mockup-files/${id}/mask.webp`,
  overlay: `/mockup-files/${id}/overlay.webp`,
  preview: `/mockup-files/${id}/preview.webp`,
  screenAspect,
  size,
});

export const TEST_PHONE = testDevice(
  "test-phone",
  "phone",
  { height: 1000, width: 600 },
  0.5
);

export const TEST_LAPTOP = testDevice(
  "test-laptop",
  "laptop",
  { height: 1000, width: 1600 },
  1.6
);

export const TEST_DEVICES = [TEST_PHONE, TEST_LAPTOP] as const;
