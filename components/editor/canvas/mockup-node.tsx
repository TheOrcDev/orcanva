"use client";

import type Konva from "konva";
import { useRef } from "react";
import { Image as KonvaImage, Rect, Text } from "react-konva";

import { useEditor } from "@/components/editor/editor-store-context";
import { useAssetImage } from "@/hooks/use-asset-image";
import { useDeviceImages, useMockupCanvas } from "@/hooks/use-mockup-canvas";
import type { MockupElement } from "@/lib/document/schema";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import {
  mockupRasterScale,
  rasterSizeAt,
  screenPixelRatio,
} from "@/lib/mockups/composites";
import {
  markMockupNode,
  mockupPictureState,
  mockupProblem,
} from "@/lib/mockups/undrawn";
import type { MockupProblem } from "@/lib/mockups/undrawn";

// While the device art loads
const LOADING_FILL = "#e4e4e7";
// A device this build doesn't ship, or whose art failed: a grey box named
// after it, also in downloads, so the element is kept and can be found
const UNKNOWN_FILL = "#d4d4d8";
const UNKNOWN_TEXT = "#52525b";
// The name's size against the box's width
const UNKNOWN_TEXT_SCALE = 0.06;
const MIN_UNKNOWN_TEXT = 8;

// Marks the box a mockup draws instead of its device with why it can't be
// downloaded, if it can't (renderPage's failOnUnready)
const markedAs =
  (problem: MockupProblem | null) => (node: Konva.Rect | null) => {
    markMockupNode(node, problem);
  };

const UnknownDevice = ({
  element,
  label,
  problem = null,
}: {
  element: MockupElement;
  label: string;
  problem?: MockupProblem | null;
}) => (
  <>
    <Rect
      ref={markedAs(problem)}
      width={element.width}
      height={element.height}
      fill={UNKNOWN_FILL}
      perfectDrawEnabled={false}
    />
    <Text
      text={label}
      width={element.width}
      height={element.height}
      align="center"
      verticalAlign="middle"
      wrap="char"
      fontSize={Math.max(MIN_UNKNOWN_TEXT, element.width * UNKNOWN_TEXT_SCALE)}
      fill={UNKNOWN_TEXT}
      listening={false}
    />
  </>
);

const DeviceNode = ({
  device,
  element,
}: {
  device: DeviceMockup;
  element: MockupElement;
}) => {
  const imageRef = useRef<Konva.Image>(null);
  const { assetId } = element;
  const url = useEditor((state) =>
    assetId
      ? state.assets.find((asset) => asset.id === assetId)?.url
      : undefined
  );
  const missing = useEditor(
    (state) => assetId !== null && state.missingAssetIds.includes(assetId)
  );
  const picture = useAssetImage(url);
  const pictureState = mockupPictureState({
    assigned: assetId !== null,
    missing,
    status: picture.status,
  });
  const images = useDeviceImages(device);
  const { height, width } = element;
  // Pixels enough for the largest download and for the screen at this zoom,
  // up to the art's own (a number, so zooming re-renders only when the
  // composite's size changes)
  const scale = useEditor((state) =>
    mockupRasterScale(
      device.size,
      { height, width },
      screenPixelRatio(state.zoom, globalThis.devicePixelRatio)
    )
  );
  useMockupCanvas(imageRef, {
    crop: element.crop,
    device,
    elementId: element.id,
    images,
    photo: picture.image ?? null,
    // A picture that failed or is gone shows an empty screen
    picture: pictureState,
    size: rasterSizeAt(device.size, scale),
  });

  if (images.status !== "ready") {
    // With a picture, downloads refuse these (the art failed, or is
    // still loading past the export's wait)
    const problem = mockupProblem({
      art: images.status,
      composite: "pending",
      picture: pictureState,
    });
    if (images.status === "error") {
      return (
        <UnknownDevice
          element={element}
          label={device.label}
          problem={problem}
        />
      );
    }
    return (
      <Rect
        ref={markedAs(problem)}
        width={element.width}
        height={element.height}
        fill={LOADING_FILL}
        perfectDrawEnabled={false}
      />
    );
  }
  // The device art keeps the box's aspect, so it fills it exactly. The
  // image is the mockup's composite, which useMockupCanvas sets.
  return (
    <KonvaImage
      ref={imageRef}
      image={undefined}
      width={element.width}
      height={element.height}
    />
  );
};

// A device with a picture on its screen. An id this build doesn't know (a
// newer client's device) draws a grey box with the id, which downloads
// keep. A hidden mockup isn't mounted (ElementNode), so it holds no
// composite. Double-click to adjust the picture is ElementNode's, as for
// images.
export const MockupNode = ({ element }: { element: MockupElement }) => {
  const device = findDevice(element.deviceId);
  if (!device) {
    return <UnknownDevice element={element} label={element.deviceId} />;
  }
  return <DeviceNode device={device} element={element} />;
};
