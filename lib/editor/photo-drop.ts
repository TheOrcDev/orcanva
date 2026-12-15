import type {
  DesignDocument,
  DesignElement,
  FrameElement,
  MockupElement,
} from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";

// What an image dragged on the canvas may fill: a visible, unlocked frame or
// mockup other than the image itself. A mockup needn't have a known device.
export const isFillTarget = (
  element: DesignElement,
  photoId: string
): element is FrameElement | MockupElement =>
  (element.type === "frame" || element.type === "mockup") &&
  !element.locked &&
  element.visible &&
  element.id !== photoId;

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
