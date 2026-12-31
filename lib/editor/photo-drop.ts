import type {
  DesignDocument,
  DesignElement,
  FrameElement,
  MockupElement,
} from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";

// Canvas drops fill frames only. Mockups require an explicit Add/Replace
// picture action, which can also target a hidden element chosen in Layers.
export type FillAim = "canvas" | "panel";

// A canvas drop needs a visible target. Locked elements never take fills.
export const takesPicture = (
  element: DesignElement,
  aim: FillAim
): element is FrameElement | MockupElement =>
  (element.type === "frame" ||
    (aim === "panel" && element.type === "mockup")) &&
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

// A visible mockup shields any frame behind it, including when locked.
export const hoveredFrame = (
  document: DesignDocument,
  photoId: string,
  hit: (element: FrameElement | MockupElement) => boolean
): string | null => {
  for (const element of document.elements.toReversed()) {
    if (element.type === "mockup" && element.visible && hit(element)) {
      return null;
    }
    if (isFillTarget(element, photoId) && hit(element)) {
      return element.id;
    }
  }
  return null;
};

// The frame a dragged image fills when it's released, checked
// against the page as it is now: since the last pointer move a collaborator
// may have locked, hidden or deleted it, or moved it to another page. When it
// no longer qualifies, the image just moves.
export const fillTargetAtDrop = (
  document: DesignDocument,
  targetId: string | null,
  photoId: string
): FrameElement | undefined => {
  if (!targetId) {
    return undefined;
  }
  const target = findElement(document, targetId);
  return target?.type === "frame" && isFillTarget(target, photoId)
    ? target
    : undefined;
};
