"use client";

import { useSyncExternalStore } from "react";
import type { ComponentProps } from "react";

import { mockupCropControls } from "@/components/editor/canvas/mockup-crop-controls";
import type { MockupCropOverlay } from "@/components/editor/canvas/mockup-crop-overlay";
import type { MockupCropToolbar } from "@/components/editor/mockup-crop-toolbar";

// The overlay and toolbar shown while a mockup's picture is adjusted, from
// their own chunk (mockupCropControls). Until it has arrived, or if fetching
// it failed, they draw nothing and the editor carries on; adjusting fetches
// it again and waits for it.
// The server never has them
const noControls = () => mockupCropControls.value() && undefined;

const useControls = () =>
  useSyncExternalStore(
    mockupCropControls.subscribe,
    mockupCropControls.value,
    noControls
  );

export const MockupCropOverlaySlot = (
  props: ComponentProps<typeof MockupCropOverlay>
) => {
  const controls = useControls();
  if (!controls) {
    return null;
  }
  const [{ MockupCropOverlay: Overlay }] = controls;
  return <Overlay {...props} />;
};

export const MockupCropToolbarSlot = (
  props: ComponentProps<typeof MockupCropToolbar>
) => {
  const controls = useControls();
  if (!controls) {
    return null;
  }
  const [, { MockupCropToolbar: Toolbar }] = controls;
  return <Toolbar {...props} />;
};
