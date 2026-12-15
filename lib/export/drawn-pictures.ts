import type { DesignDocument } from "@/lib/document/schema";
import { drawsPicture } from "@/lib/editor/draws-picture";
import { findDevice } from "@/lib/mockups/catalog";

// The pictures a page's export draws, so preparing it fetches nothing it
// won't use: photos of images, frames and mockups that are visible and not
// fully transparent, and only mockups of a device this build knows (an
// unknown one draws a grey box)
export const drawnPictureIds = (document: DesignDocument): string[] => {
  const ids = new Set<string>();
  for (const element of document.elements) {
    if (
      (element.type === "image" ||
        element.type === "frame" ||
        element.type === "mockup") &&
      drawsPicture(element) &&
      element.assetId &&
      (element.type !== "mockup" || findDevice(element.deviceId))
    ) {
      ids.add(element.assetId);
    }
  }
  return [...ids];
};
