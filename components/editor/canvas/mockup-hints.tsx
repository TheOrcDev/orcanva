"use client";

import { useMemo } from "react";
import { Group, Text } from "react-konva";

import { useEditor } from "@/components/editor/editor-store-context";
import type { MockupElement } from "@/lib/document/schema";
import { EDITOR_HINT_NAME } from "@/lib/editor/node-names";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { screenHomography } from "@/lib/mockups/homography";
import { screenCentre, screenQuad } from "@/lib/mockups/screen-point";

const HINT = "Drop an image";
const HINT_FILL = "#71717a";
// The hint's size against the screen's width and height in the box
const WIDTH_SCALE = 0.1;
const HEIGHT_SCALE = 0.08;

const ScreenHint = ({
  device,
  element,
}: {
  device: DeviceMockup;
  element: MockupElement;
}) => {
  const { height, width } = element;
  const layout = useMemo(() => {
    const box = { height, width };
    const quad = screenQuad(device, box);
    const xs = quad.map((point) => point.x);
    const ys = quad.map((point) => point.y);
    const screenWidth = Math.max(...xs) - Math.min(...xs);
    const screenHeight = Math.max(...ys) - Math.min(...ys);
    const centre = screenCentre(
      device,
      screenHomography(device.corners).forward,
      box
    );
    return {
      centre,
      fontSize: Math.min(
        screenWidth * WIDTH_SCALE,
        screenHeight * HEIGHT_SCALE
      ),
      screenWidth,
    };
  }, [device, height, width]);

  return (
    <Group
      name={EDITOR_HINT_NAME}
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      listening={false}
    >
      <Text
        text={HINT}
        x={layout.centre.x - layout.screenWidth / 2}
        y={layout.centre.y - layout.fontSize / 2}
        width={layout.screenWidth}
        align="center"
        fontSize={layout.fontSize}
        fill={HINT_FILL}
        opacity={element.opacity}
      />
    </Group>
  );
};

// "Drop an image" on an empty mockup's screen. Drawn in the page right
// after the mockup's node, so what's above the mockup covers it and the
// page clips it; renderPage leaves it out of downloads and thumbnails. Left
// off while the element is moved (its node is ahead of the document then)
// and on hidden ones.
export const MockupHint = ({
  element,
  moving,
}: {
  element: MockupElement;
  // Someone else is dragging it right now
  moving: boolean;
}) => {
  const held = useEditor((state) => state.held.has(element.id));
  if (element.assetId || !element.visible || held || moving) {
    return null;
  }
  const device = findDevice(element.deviceId);
  return device ? <ScreenHint device={device} element={element} /> : null;
};
