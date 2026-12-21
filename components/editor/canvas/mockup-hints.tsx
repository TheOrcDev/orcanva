"use client";

import { useMemo } from "react";
import { Group, Text } from "react-konva";

import { useEditor } from "@/components/editor/editor-store-context";
import type { MockupElement } from "@/lib/document/schema";
import { EDITOR_HINT_NAME } from "@/lib/editor/node-names";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { screenHintLayout } from "@/lib/mockups/screen-point";

const HINT = "In the Mockup panel,\nchoose Add picture";
const HINT_FILL = "#71717a";
const MIN_HINT_PX = 12;

const ScreenHint = ({
  device,
  element,
}: {
  device: DeviceMockup;
  element: MockupElement;
}) => {
  const { height, width } = element;
  const layout = useMemo(
    () => screenHintLayout(device, { height, width }),
    [device, height, width]
  );

  const readable = useEditor(
    (state) => layout.fontSize * state.zoom >= MIN_HINT_PX
  );
  if (!readable) {
    return null;
  }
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
        {...layout}
        align="center"
        fill={HINT_FILL}
        opacity={element.opacity}
      />
    </Group>
  );
};

// Directions on an empty mockup’s screen. Drawn in the page right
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
  if (element.assetId || element.locked || !element.visible || held || moving) {
    return null;
  }
  const device = findDevice(element.deviceId);
  return device ? <ScreenHint device={device} element={element} /> : null;
};
