import { mockupCropMounted } from "@/components/editor/canvas/mockup-crop-ready";
import type { EditorStoreApi } from "@/lib/editor/store";
import { preloadOnce, startAdjusting } from "@/lib/mockups/adjust-picture";

// How long adjusting waits for the overlay and toolbar to be on the page
const MOUNT_TIMEOUT_MS = 5000;

// The overlay and toolbar shown while a mockup's picture is adjusted, in a
// chunk of their own (WorkspaceStage shows them through mockup-crop-slots,
// once it has arrived). The editor fetches it as it opens; a failed fetch
// leaves the editor working and is tried again when adjusting starts.
export const mockupCropControls = preloadOnce(() =>
  Promise.all([
    import("@/components/editor/canvas/mockup-crop-overlay"),
    import("@/components/editor/mockup-crop-toolbar"),
  ])
);

// Crop mode on an element; on a mockup, once its controls are mounted.
// Escape while it waits drops it.
export const startCropping = (store: EditorStoreApi, id: string) => {
  const escape = new AbortController();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      escape.abort();
    }
  };
  window.addEventListener("keydown", onKeyDown, { capture: true });
  startAdjusting(
    store,
    id,
    {
      code: mockupCropControls,
      mounted: mockupCropMounted,
      timeoutMs: MOUNT_TIMEOUT_MS,
    },
    escape.signal
  )
    .finally(() =>
      window.removeEventListener("keydown", onKeyDown, { capture: true })
    )
    .catch(() => null);
};
