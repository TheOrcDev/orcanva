import type {
  DesignDocument,
  DesignElement,
  FrameElement,
  MockupElement,
} from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";

// How a picture was aimed at a frame or a mockup. "canvas": dropped on it
// (the target under the pointer), so it must be visible there. "panel":
// sent to the element selected in a panel (a mockup's "Replace picture"
// opening Uploads, then a click on a picture or an upload there), which may
// be one hidden on the canvas, chosen in Layers.
export type FillAim = "canvas" | "panel";

// Whether a frame or a mockup takes a picture aimed at it that way: it must
// be unlocked, and visible when the picture was dropped on the canvas. A
// mockup needn't have a known device.
export const takesPicture = (
  element: DesignElement,
  aim: FillAim
): element is FrameElement | MockupElement =>
  (element.type === "frame" || element.type === "mockup") &&
  !element.locked &&
  (aim === "panel" || element.visible);

// What an image may fill: a frame or mockup that takes a picture aimed at it
// that way (on the canvas by default) other than the image itself
export const isFillTarget = (
  element: DesignElement,
  photoId: string,
  aim: FillAim = "canvas"
): element is FrameElement | MockupElement =>
  takesPicture(element, aim) && element.id !== photoId;

// The frame or mockup a dragged image fills when it's released, checked
// against the page as it is now: since the last pointer move a collaborator
// may have locked, hidden or deleted it, or moved it to another page. When it
// no longer qualifies, the image just moves.
export const fillTargetAtDrop = (
  document: DesignDocument,
  targetId: string | null,
  photoId: string
): FrameElement | MockupElement | undefined => {
  if (!targetId) {
    return undefined;
  }
  const target = findElement(document, targetId);
  return target && isFillTarget(target, photoId) ? target : undefined;
};
