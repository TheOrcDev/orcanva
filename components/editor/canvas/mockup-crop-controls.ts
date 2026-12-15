import type { EditorStoreApi } from "@/lib/editor/store";
import { preloadOnce, startAdjusting } from "@/lib/mockups/adjust-picture";

// The overlay and toolbar shown while a mockup's picture is adjusted, in a
// chunk of their own (WorkspaceStage shows them with next/dynamic, from the
// same modules). The editor fetches it as it opens.
export const mockupCropControls = preloadOnce(() =>
  Promise.all([
    import("@/components/editor/canvas/mockup-crop-overlay"),
    import("@/components/editor/mockup-crop-toolbar"),
  ])
);

// Crop mode on an element; on a mockup, once its controls are there
export const startCropping = (store: EditorStoreApi, id: string) => {
  startAdjusting(store, id, mockupCropControls).catch(() => null);
};
