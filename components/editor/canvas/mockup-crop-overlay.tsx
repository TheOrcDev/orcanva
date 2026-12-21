"use client";

import type Konva from "konva";
import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { Group, Line, Rect } from "react-konva";

import { mockupCropMounted } from "@/components/editor/canvas/mockup-crop-ready";
import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { isInsidePopup, isTypingTarget } from "@/hooks/use-editor-shortcuts";
import type { ContentPinch } from "@/hooks/use-touch-viewport";
import type { Point, Size } from "@/lib/document/geometry";
import type { ImageCrop, MockupElement } from "@/lib/document/schema";
import { cropKeyAction } from "@/lib/editor/crop-keys";
import type { CropKeyTarget } from "@/lib/editor/crop-keys";
import { findElement } from "@/lib/editor/document-ops";
import { setMockupCrop } from "@/lib/editor/mockups";
import { TOOL_UI_NAME } from "@/lib/editor/node-names";
import { createStageCursor } from "@/lib/editor/stage-cursor";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import { distance, midpoint } from "@/lib/editor/viewport";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import type { Matrix3 } from "@/lib/mockups/homography";
import { screenHomography } from "@/lib/mockups/homography";
import { panCrop, wheelFactor, zoomCropAt } from "@/lib/mockups/placement";
import {
  isOnScreenUv,
  screenQuad,
  screenUv,
  shownCrop,
  wheelPixels,
} from "@/lib/mockups/screen-point";

const ACCENT = "#2563eb";

// Widgets that move with the arrow keys themselves (an input, the zoom
// slider's included, is a typing target)
const ARROW_WIDGET =
  '[role="slider"], [role="radiogroup"], [role="tablist"], [role="spinbutton"]';

// Where a key lands: a popup, a field (which keeps its arrows), the crop's
// own toolbar (MockupCropToolbar), or elsewhere. Focus stays on the panel's
// "Adjust picture" button, so Enter there still keeps the framing, as for
// the page, and the arrows move the picture.
const cropKeyTargetOf = (target: EventTarget | null): CropKeyTarget => {
  if (isInsidePopup(target)) {
    return "popup";
  }
  if (!(target instanceof Element)) {
    return "elsewhere";
  }
  if (isTypingTarget(target) || target.closest(ARROW_WIDGET)) {
    return "field";
  }
  return target.closest('[role="toolbar"]') ? "control" : "elsewhere";
};

// A point in the window (clientX/Y), on the screen (UV): into the overlay
// group's own space, then a device pixel, then through the inverse
// homography
const uvAtClient = (
  group: Konva.Group | null,
  device: DeviceMockup,
  inverse: Matrix3,
  box: Size,
  client: Point,
  starting = false
): Point | null => {
  const stage = group?.getStage();
  if (!(group && stage)) {
    return null;
  }
  const bounds = stage.container().getBoundingClientRect();
  const local = group
    .getAbsoluteTransform()
    .copy()
    .invert()
    .point({ x: client.x - bounds.left, y: client.y - bounds.top });
  // Only the initial hit is bounded. A drag can continue off the device.
  if (
    starting &&
    (local.x < 0 || local.y < 0 || local.x > box.width || local.y > box.height)
  ) {
    return null;
  }
  return screenUv(device, inverse, box, local);
};

// The framing as it stands now (a remote change may have landed), with
// cover fit made explicit so it can move
const currentCropOf = (
  store: EditorStoreApi,
  id: string,
  photo: Size,
  device: DeviceMockup
): ImageCrop | null => {
  const latest = findElement(selectDocument(store.getState()), id);
  return latest?.type === "mockup"
    ? shownCrop(latest.crop, photo, device.screenAspect)
    : null;
};

// Adjusting the picture on a mockup's screen (crop mode on a mockup).
// Dragging on the screen slides the picture and the wheel (or a pinch, on
// a trackpad or with two fingers) zooms it around the pointer. The pointer goes into the element's
// own space (undoing the zoom, its position and its rotation), then to a
// device pixel and through the screen's inverse homography to UV, so the
// picture follows the pointer even on an angled screen. Every change is
// written to the element inside the crop's one undo step.
const Overlay = ({
  element,
  pinchRef,
  zoom,
}: {
  element: MockupElement;
  pinchRef?: RefObject<ContentPinch | null>;
  zoom: number;
}) => {
  const store = useEditorStoreApi();
  const groupRef = useRef<Konva.Group>(null);
  // Ends a drag in progress when the overlay goes away mid-gesture
  const stopDragRef = useRef<(() => void) | null>(null);
  // "move" over the screen, put back when the overlay goes away mid-hover
  const stageCursor = useMemo(() => createStageCursor(), []);
  const device = findDevice(element.deviceId);
  const photo = useEditor((state) =>
    state.assets.find((asset) => asset.id === element.assetId)
  );
  const inverse = useMemo(
    () => (device ? screenHomography(device.corners).inverse : null),
    [device]
  );

  const { height, id, width } = element;

  // Enter keeps the new framing and Escape puts it back, as when cropping
  // the page; the editor's own shortcuts sit out meanwhile. A focused
  // control (Cancel, Reset, the slider, a field) handles Enter itself. The
  // arrow keys move the picture a step of the screen (Shift, a bigger one),
  // within the crop's one undo step, unless a field such as the zoom
  // slider uses them.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = cropKeyAction(event, cropKeyTargetOf(event.target));
      if (!action) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof action === "string") {
        store.getState().finishCrop(action === "commit");
        return;
      }
      const crop =
        photo && device ? currentCropOf(store, id, photo, device) : null;
      if (crop) {
        store
          .getState()
          .change((doc) =>
            setMockupCrop(doc, id, panCrop(crop, action.deltaU, action.deltaV))
          );
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [device, id, photo, store]);

  useEffect(() => () => stopDragRef.current?.(), []);

  // Enter or Escape can end adjusting with the pointer still on the screen,
  // which never hears it leave
  useEffect(() => () => stageCursor.reset(), [stageCursor]);

  // Two fingers landing on the screen zoom the picture around their
  // midpoint, which it follows, instead of zooming the page
  useEffect(() => {
    if (!(pinchRef && device && inverse && photo)) {
      return;
    }
    const box = { height, width };
    const uvOf = (a: Point, b: Point) =>
      uvAtClient(groupRef.current, device, inverse, box, midpoint(a, b));
    pinchRef.current = (a, b) => {
      const start = uvAtClient(
        groupRef.current,
        device,
        inverse,
        box,
        midpoint(a, b),
        true
      );
      if (!(start && isOnScreenUv(start))) {
        return null;
      }
      // The first finger's drag gives way to the pinch
      stopDragRef.current?.();
      let last = start;
      let spread = Math.max(1, distance(a, b));
      return (nextA, nextB) => {
        const uv = uvOf(nextA, nextB);
        const crop = currentCropOf(store, id, photo, device);
        if (!(uv && crop)) {
          return;
        }
        const nextSpread = Math.max(1, distance(nextA, nextB));
        const panned = panCrop(crop, uv.x - last.x, uv.y - last.y);
        store
          .getState()
          .change((doc) =>
            setMockupCrop(
              doc,
              id,
              zoomCropAt(panned, uv.x, uv.y, spread / nextSpread)
            )
          );
        last = uv;
        spread = nextSpread;
      };
    };
    return () => {
      pinchRef.current = null;
    };
  }, [device, height, id, inverse, photo, pinchRef, store, width]);

  if (!(device && inverse && photo)) {
    return null;
  }
  const box = { height: element.height, width: element.width };

  // A point in the window, on the screen (UV)
  const uvAt = (
    clientX: number,
    clientY: number,
    starting = false
  ): Point | null =>
    uvAtClient(
      groupRef.current,
      device,
      inverse,
      box,
      {
        x: clientX,
        y: clientY,
      },
      starting
    );
  const currentCrop = () => currentCropOf(store, element.id, photo, device);

  const write = (crop: ImageCrop) =>
    store.getState().change((doc) => setMockupCrop(doc, element.id, crop));

  const startDrag = (event: Konva.KonvaEventObject<PointerEvent>) => {
    const { button, clientX, clientY, pointerId, pointerType } = event.evt;
    if (pointerType === "mouse" && button !== 0) {
      return;
    }
    const start = uvAt(clientX, clientY, true);
    if (!(start && isOnScreenUv(start))) {
      return;
    }
    stopDragRef.current?.();
    let last = start;
    // On the window, so the drag carries on off the screen and the stage
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) {
        return;
      }
      const uv = uvAt(moved.clientX, moved.clientY);
      const crop = currentCrop();
      if (!(uv && crop)) {
        return;
      }
      write(panCrop(crop, uv.x - last.x, uv.y - last.y));
      last = uv;
    };
    const listening = new AbortController();
    const { signal } = listening;
    const end = (ended: PointerEvent) => {
      if (ended.pointerId === pointerId) {
        listening.abort();
        stopDragRef.current = null;
      }
    };
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", end, { signal });
    window.addEventListener("pointercancel", end, { signal });
    stopDragRef.current = () => listening.abort();
  };

  const zoomAt = (event: Konva.KonvaEventObject<WheelEvent>) => {
    const { clientX, clientY, deltaMode, deltaY } = event.evt;
    const uv = uvAt(clientX, clientY, true);
    const crop = currentCrop();
    if (!(uv && crop && isOnScreenUv(uv))) {
      // Off the screen the wheel scrolls the workspace as usual
      return;
    }
    event.evt.preventDefault();
    event.cancelBubble = true;
    write(
      zoomCropAt(crop, uv.x, uv.y, wheelFactor(wheelPixels(deltaY, deltaMode)))
    );
  };

  const setCursor = (next: string) =>
    stageCursor.set(groupRef.current?.getStage()?.container(), next);

  const points = screenQuad(device, box).flatMap(({ x, y }) => [x, y]);

  return (
    <Group
      ref={groupRef}
      name={TOOL_UI_NAME}
      x={element.x}
      y={element.y}
      rotation={element.rotation}
    >
      {/* The mockup's box; presses on it (off the screen) end adjusting */}
      <Rect
        width={element.width}
        height={element.height}
        stroke={ACCENT}
        strokeWidth={1 / zoom}
        dash={[4 / zoom, 4 / zoom]}
        listening={false}
      />
      {/* The screen: what to drag, and where the wheel zooms */}
      <Line
        points={points}
        closed
        fill="transparent"
        stroke={ACCENT}
        strokeWidth={2 / zoom}
        onPointerDown={startDrag}
        onWheel={zoomAt}
        onMouseEnter={() => setCursor("move")}
        onMouseLeave={() => setCursor("")}
      />
    </Group>
  );
};

// The overlay while a mockup's picture is being adjusted (`element`), else
// nothing. Keyed by the mockup, so a drag never carries over to another.
// `pinchRef` is where the workspace's touch handling asks whether two
// fingers zoom the picture (useTouchViewport's pinchContent). Mounted, it
// tells adjusting (mockupCropMounted) that the overlay is there to start.
export const MockupCropOverlay = ({
  element,
  pinchRef,
  zoom,
}: {
  element: MockupElement | undefined;
  pinchRef?: RefObject<ContentPinch | null>;
  zoom: number;
}) => {
  useEffect(() => mockupCropMounted.mount("overlay"), []);
  return element ? (
    <Overlay
      key={element.id}
      element={element}
      pinchRef={pinchRef}
      zoom={zoom}
    />
  ) : null;
};
