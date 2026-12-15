"use client";

import { RiCheckLine, RiCloseLine, RiSmartphoneLine } from "@remixicon/react";
import { useEffect, useId } from "react";

import { mockupCropMounted } from "@/components/editor/canvas/mockup-crop-ready";
import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cropZoom, zoomCrop } from "@/lib/document/crop";
import type { MockupElement } from "@/lib/document/schema";
import { setMockupCrop } from "@/lib/editor/mockups";
import { findDevice } from "@/lib/mockups/catalog";
import { shownCrop } from "@/lib/mockups/screen-point";

const MAX_ZOOM = 5;

// Floats over the canvas while a mockup's picture is adjusted. The slider
// zooms around the middle, for when there's no wheel or trackpad (two
// fingers on a phone move the workspace).
const Toolbar = ({ element }: { element: MockupElement }) => {
  const store = useEditorStoreApi();
  const zoomId = useId();
  const hintId = useId();
  const photo = useEditor((state) =>
    state.assets.find((asset) => asset.id === element.assetId)
  );
  const device = findDevice(element.deviceId);
  const crop =
    photo && device
      ? shownCrop(element.crop, photo, device.screenAspect)
      : null;

  const setZoom = (zoom: number) => {
    if (crop) {
      store
        .getState()
        .change((doc) => setMockupCrop(doc, element.id, zoomCrop(crop, zoom)));
    }
  };

  return (
    // A toolbar, so Enter on its buttons and slider is theirs rather than
    // the crop's (see MockupCropOverlay). The hint describes it, and is
    // hidden only visually on narrow screens.
    <div
      role="toolbar"
      aria-label="Adjust picture"
      aria-describedby={hintId}
      className="bg-background absolute top-3 left-1/2 z-10 flex w-max max-w-full -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-3xl border px-3 py-1.5 shadow-md"
    >
      <RiSmartphoneLine className="text-muted-foreground size-4" aria-hidden />
      <label htmlFor={zoomId} className="text-sm">
        Zoom
      </label>
      <Slider
        id={zoomId}
        aria-label="Zoom"
        className="w-32"
        disabled={!crop}
        value={[Math.min(MAX_ZOOM, cropZoom(crop))]}
        min={1}
        max={MAX_ZOOM}
        step={0.01}
        onValueChange={(next) =>
          setZoom(Array.isArray(next) ? (next[0] ?? 1) : next)
        }
      />
      <span
        id={hintId}
        className="text-muted-foreground sr-only text-xs sm:not-sr-only"
      >
        Drag or use arrow keys to move the picture
      </span>
      <Button
        variant="ghost"
        size="sm"
        // Back to covering the screen from the middle
        onClick={() =>
          store.getState().change((doc) => setMockupCrop(doc, element.id, null))
        }
      >
        Reset
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => store.getState().finishCrop(false)}
      >
        <RiCloseLine data-icon="inline-start" />
        Cancel
      </Button>
      <Button size="sm" onClick={() => store.getState().finishCrop(true)}>
        <RiCheckLine data-icon="inline-start" />
        Done
      </Button>
    </div>
  );
};

// Shown while a mockup's picture is being adjusted (`element`), else nothing
export const MockupCropToolbar = ({
  element,
}: {
  element: MockupElement | undefined;
}) => {
  // Tells adjusting (mockupCropMounted) the toolbar is there to start
  useEffect(() => mockupCropMounted.mount("toolbar"), []);
  return element ? <Toolbar element={element} /> : null;
};
