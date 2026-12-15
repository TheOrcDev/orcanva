"use client";

import type Konva from "konva";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { toast } from "@/components/ui/toast";
import type { ImageCrop } from "@/lib/document/schema";
import { registerRenderPreparer } from "@/lib/export/prepare";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import {
  decodedDeviceImages,
  drawEmptyDevice,
  loadDeviceImages,
  releaseDeviceImages,
  renderMockup,
  retainDeviceImages,
} from "@/lib/mockups/render";
import type { DeviceImages, MockupSources } from "@/lib/mockups/render";
import { createEffectsScheduler } from "@/lib/photo-effects/scheduler";

// Draws mockups at most once per frame (a crop being dragged changes many
// times a frame), and keeps track of ones still waiting for their device
// art or picture, so exports and thumbnails wait for them
const mockupScheduler = createEffectsScheduler((run) => {
  requestAnimationFrame(run);
});

// Longest an export waits for a mockup (a picture that never loads)
const PREPARE_TIMEOUT_MS = 10_000;

registerRenderPreparer(() => mockupScheduler.settled(PREPARE_TIMEOUT_MS));

type DeviceImagesState =
  | { status: "loading" }
  | { status: "ready"; images: DeviceImages }
  | { status: "error" };

const LOADING: DeviceImagesState = { status: "loading" };

// Already decoded (another node shows the device, or an export's own copy
// of the page mounts), so the node draws at once
const initialImages = (id: string): DeviceImagesState => {
  const images = decodedDeviceImages(id);
  return images ? { images, status: "ready" } : LOADING;
};

// A device's base, mask and overlay, decoded once per device and kept open
// while the node shows it
export const useDeviceImages = (device: DeviceMockup): DeviceImagesState => {
  const [state, setState] = useState(() => ({
    id: device.id,
    value: initialImages(device.id),
  }));

  // Reset synchronously when the device changes (derived state)
  let current = state;
  if (state.id !== device.id) {
    current = { id: device.id, value: initialImages(device.id) };
    setState(current);
  }

  // A layout effect, so the images are retained before anything draws them
  useLayoutEffect(() => {
    retainDeviceImages(device.id);
    let active = true;
    const load = async () => {
      try {
        const images = await loadDeviceImages(device);
        if (!active) {
          return;
        }
        // Usually what it rendered with; not when they were closed (and
        // decoded again) in between
        setState((previous) =>
          previous.id === device.id &&
          previous.value.status === "ready" &&
          previous.value.images === images
            ? previous
            : { id: device.id, value: { images, status: "ready" } }
        );
      } catch {
        if (active) {
          setState({ id: device.id, value: { status: "error" } });
        }
      }
    };
    load().catch(() => null);
    return () => {
      active = false;
      releaseDeviceImages(device.id);
    };
  }, [device]);

  return current.value;
};

let warnedUnsupported = false;

const warnUnsupported = () => {
  if (warnedUnsupported) {
    return;
  }
  warnedUnsupported = true;
  toast.add({
    description:
      "This browser has no WebGL2, so mockups show without their pictures.",
    title: "Mockups can't be shown",
    type: "error",
  });
};

// The mockup on the GPU, or else the device with an empty screen
const paintMockup = (canvas: HTMLCanvasElement, sources: MockupSources) => {
  let drawn = false;
  let unsupported = false;
  try {
    drawn = renderMockup(sources, canvas);
    unsupported = !drawn;
  } catch {
    // Device art that doesn't match its size or the GPU's limit: show it
    // without the picture rather than nothing
  }
  if (unsupported) {
    warnUnsupported();
  }
  if (!drawn) {
    drawEmptyDevice(canvas, sources.device, sources);
  }
};

interface MockupLook {
  device: DeviceMockup;
  images: DeviceImagesState;
  // The picture on the screen, once loaded; null shows an empty screen
  photo: HTMLImageElement | null;
  // The picture is still loading: exports wait rather than catch the
  // empty screen
  photoPending: boolean;
  crop: ImageCrop | null;
}

// The canvas a mockup node shows: the device with its picture, drawn on
// the editor's shared WebGL context (renderMockup) at the device art's
// pixel size. It's redrawn in place whenever the device, the picture or
// the crop changes, and the export clone shares it, so downloads and
// thumbnails show the same pixels.
export const useMockupCanvas = (
  nodeRef: RefObject<Konva.Image | null>,
  { crop, device, images, photo, photoPending }: MockupLook
): HTMLCanvasElement => {
  // Client only: Konva nodes never render on the server. Both are fixed
  // for the node's life; the owner is who the scheduler waits on.
  // oxlint-disable-next-line react/hook-use-state
  const [{ canvas, owner }] = useState(() => ({
    canvas: document.createElement("canvas"),
    owner: {},
  }));
  const cropX = crop?.x ?? null;
  const cropY = crop?.y ?? 0;
  const cropWidth = crop?.width ?? 1;
  const cropHeight = crop?.height ?? 1;
  const ready = images.status === "ready" ? images.images : null;
  // The device the canvas shows, if any
  const paintedRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (images.status === "error") {
      mockupScheduler.release(owner);
      return;
    }
    if (!ready) {
      mockupScheduler.hold(owner);
      return;
    }
    const shown =
      cropX === null
        ? null
        : { height: cropHeight, width: cropWidth, x: cropX, y: cropY };
    if (photoPending) {
      // The device with an empty screen meanwhile rather than nothing (a
      // picture being replaced stays up instead); exports still wait
      if (paintedRef.current !== device.id) {
        paintMockup(canvas, { ...ready, crop: shown, device, photo: null });
        paintedRef.current = device.id;
        nodeRef.current?.getLayer()?.batchDraw();
      }
      mockupScheduler.hold(owner);
      return;
    }
    mockupScheduler.request(owner, () => {
      const node = nodeRef.current;
      if (!node) {
        // Not mounted yet; the scheduler tries again next frame
        return false;
      }
      paintMockup(canvas, { ...ready, crop: shown, device, photo });
      paintedRef.current = device.id;
      node.getLayer()?.batchDraw();
      return true;
    });
  }, [
    canvas,
    cropHeight,
    cropWidth,
    cropX,
    cropY,
    device,
    images.status,
    nodeRef,
    owner,
    photo,
    photoPending,
    ready,
  ]);

  useEffect(
    () => () => {
      mockupScheduler.release(owner);
      // Hand the pixels back now rather than at GC
      canvas.width = 0;
      canvas.height = 0;
      paintedRef.current = null;
    },
    [canvas, owner]
  );

  return canvas;
};
