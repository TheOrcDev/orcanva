"use client";

import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";

import type { Point } from "@/lib/document/geometry";
import { distance, midpoint, pagePointAt } from "@/lib/editor/viewport";

// How far a finger may wander and still count as a tap (CSS px)
const TAP_SLOP = 8;

// Two fingers moving something on the canvas instead of the page, given
// where they are in the window (clientX/Y)
type ContentPinchMove = (a: Point, b: Point) => void;
// Offered two fingers as they land (in the window): the move handler when
// something under them takes the pinch, or null to zoom the page
export type ContentPinch = (a: Point, b: Point) => ContentPinchMove | null;

interface TouchViewportHandlers {
  // Where the page's top-left corner is drawn (workspace px), and its zoom
  view: () => { origin: Point; zoom: number };
  // Put a page point under a workspace point at a zoom (the caller clamps it)
  pin: (pagePoint: Point, screenPoint: Point, zoom: number) => void;
  // A finger came down on empty canvas and lifted without moving
  tap: () => void;
  // A second finger came down: whatever the first one started on the
  // canvas (moving or resizing something) ends where it is
  cancelCanvasGestures: () => void;
  // Lets something on the canvas take a pinch, such as a mockup's picture
  // while it is adjusted
  pinchContent?: ContentPinch;
}

type Gesture =
  // One finger dragging empty canvas: the page point it grabbed follows it
  | {
      kind: "pan";
      id: number;
      start: Point;
      pagePoint: Point;
      zoom: number;
      moved: boolean;
    }
  // Two fingers: the page point between them follows their midpoint, and
  // the zoom follows how far apart they are
  | { kind: "pinch"; pagePoint: Point; spread: number; zoom: number }
  // Two fingers on something that took the pinch (pinchContent)
  | { kind: "content"; move: ContentPinchMove }
  // A pinch ended with a finger still down: ignore it until it lifts
  | { kind: "settling" };

const localPoint = (touch: Touch, bounds: DOMRect): Point => ({
  x: touch.clientX - bounds.left,
  y: touch.clientY - bounds.top,
});

const clientPoint = (touch: Touch): Point => ({
  x: touch.clientX,
  y: touch.clientY,
});

const touchById = (list: TouchList, id: number): Touch | undefined =>
  [...list].find((touch) => touch.identifier === id);

// Touch control of the workspace's view: pinch with two fingers to zoom
// (and move) the page, unless something under them takes the pinch, drag
// empty canvas with one to pan it, tap empty canvas to clear the selection. Listens on the workspace in the capture
// phase, so a second finger never reaches Konva (where it would start a
// drag of its own). One-finger pans start from Konva's touchstart on empty
// canvas, via startPan, so the canvas decides what counts as empty.
export const useTouchViewport = (
  containerRef: RefObject<HTMLDivElement | null>,
  handlers: TouchViewportHandlers
) => {
  const gestureRef = useRef<Gesture | null>(null);

  const onView = useEffectEvent(handlers.view);
  const onPin = useEffectEvent(handlers.pin);
  const onTap = useEffectEvent(handlers.tap);
  const onCancel = useEffectEvent(handlers.cancelCanvasGestures);
  const onPinchContent = useEffectEvent(
    (a: Point, b: Point) => handlers.pinchContent?.(a, b) ?? null
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const startPinch = (event: TouchEvent) => {
      const [first, second] = event.touches;
      if (!(first && second)) {
        return;
      }
      onCancel();
      const move = onPinchContent(clientPoint(first), clientPoint(second));
      if (move) {
        gestureRef.current = { kind: "content", move };
        return;
      }
      const bounds = container.getBoundingClientRect();
      const a = localPoint(first, bounds);
      const b = localPoint(second, bounds);
      const { origin, zoom } = onView();
      gestureRef.current = {
        kind: "pinch",
        pagePoint: pagePointAt(midpoint(a, b), origin, zoom),
        spread: Math.max(1, distance(a, b)),
        zoom,
      };
    };

    const handleStart = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        startPinch(event);
      }
      if (gestureRef.current && gestureRef.current.kind !== "pan") {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const handleMove = (event: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture) {
        return;
      }
      const bounds = container.getBoundingClientRect();
      if (gesture.kind === "pan") {
        const touch = touchById(event.touches, gesture.id);
        if (!touch) {
          return;
        }
        const point = localPoint(touch, bounds);
        if (!gesture.moved && distance(point, gesture.start) < TAP_SLOP) {
          return;
        }
        gesture.moved = true;
        event.preventDefault();
        onPin(gesture.pagePoint, point, gesture.zoom);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const [first, second] = event.touches;
      if (gesture.kind === "content" && first && second) {
        gesture.move(clientPoint(first), clientPoint(second));
        return;
      }
      if (gesture.kind === "pinch" && first && second) {
        const a = localPoint(first, bounds);
        const b = localPoint(second, bounds);
        onPin(
          gesture.pagePoint,
          midpoint(a, b),
          (gesture.zoom * distance(a, b)) / gesture.spread
        );
      }
    };

    const handleEnd = (event: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture) {
        return;
      }
      if (gesture.kind === "pan") {
        if (!touchById(event.changedTouches, gesture.id)) {
          return;
        }
        gestureRef.current = null;
        if (!gesture.moved && event.type === "touchend") {
          onTap();
        }
        // No mouse events copied from this touch afterwards
        if (event.cancelable) {
          event.preventDefault();
        }
        return;
      }
      event.stopPropagation();
      if (event.cancelable) {
        event.preventDefault();
      }
      gestureRef.current =
        event.touches.length > 0 ? { kind: "settling" } : null;
    };

    const options = { capture: true, passive: false };
    container.addEventListener("touchstart", handleStart, options);
    container.addEventListener("touchmove", handleMove, options);
    container.addEventListener("touchend", handleEnd, options);
    container.addEventListener("touchcancel", handleEnd, options);
    return () => {
      container.removeEventListener("touchstart", handleStart, options);
      container.removeEventListener("touchmove", handleMove, options);
      container.removeEventListener("touchend", handleEnd, options);
      container.removeEventListener("touchcancel", handleEnd, options);
    };
  }, [containerRef]);

  // Called from the canvas's own touchstart when a finger lands on empty
  // canvas (after the capture listener above, which lets one finger through)
  const startPan = useCallback(
    (event: TouchEvent, origin: Point, zoom: number) => {
      const container = containerRef.current;
      const [touch] = event.changedTouches;
      if (!(container && touch) || gestureRef.current) {
        return;
      }
      const start = localPoint(touch, container.getBoundingClientRect());
      gestureRef.current = {
        id: touch.identifier,
        kind: "pan",
        moved: false,
        pagePoint: pagePointAt(start, origin, zoom),
        start,
        zoom,
      };
    },
    [containerRef]
  );

  return { startPan };
};
