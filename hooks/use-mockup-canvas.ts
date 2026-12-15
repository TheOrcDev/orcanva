"use client";

import type Konva from "konva";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { toast } from "@/components/ui/toast";
import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import { registerRenderPreparer } from "@/lib/export/prepare";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { compositeKey, createCompositeCache } from "@/lib/mockups/composites";
import { paintMockup } from "@/lib/mockups/paint";
import {
  decodedDeviceImages,
  loadDeviceImages,
  releaseDeviceImages,
  retainDeviceImages,
} from "@/lib/mockups/render";
import type { DeviceImages, MockupSources } from "@/lib/mockups/render";
import { createEffectsScheduler } from "@/lib/photo-effects/scheduler";

// Draws each composite at most once per frame (a crop being dragged changes
// many times a frame), and keeps track of nodes still waiting for their
// device art or picture, so exports and thumbnails wait for them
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

let warnedFailure = false;

const warnFailure = () => {
  if (warnedFailure) {
    return;
  }
  warnedFailure = true;
  toast.add({
    description:
      "This browser couldn't draw a mockup's picture, so its screen shows empty and downloads with it fail.",
    title: "Mockups can't be shown",
    type: "error",
  });
};

interface MockupComposite {
  canvas: HTMLCanvasElement;
  // What it shows, or is about to
  sources: MockupSources | null;
  size: Size;
  painted: boolean;
  // Redraw the layers of the nodes that show it, once it's painted
  viewers: Set<() => void>;
}

// Idle composites kept past their last node (a crop undone, a node that
// remounts); each is up to a device art's size
const MAX_IDLE_COMPOSITES = 2;

const composites = createCompositeCache<MockupComposite>({
  create: (previous) => {
    const canvas = document.createElement("canvas");
    // Until it's drawn, the look it replaces (another node still shows
    // that), so the node doesn't blink empty
    const shown = previous?.painted ? previous.canvas : null;
    if (shown && shown.width > 0 && shown.height > 0) {
      canvas.width = shown.width;
      canvas.height = shown.height;
      canvas.getContext("2d")?.drawImage(shown, 0, 0);
    }
    return {
      canvas,
      painted: false,
      size: { height: canvas.height, width: canvas.width },
      sources: null,
      viewers: new Set(),
    };
  },
  dispose: (composite) => {
    mockupScheduler.release(composite);
    composite.viewers.clear();
    composite.sources = null;
    // Hand the pixels back now rather than at GC
    composite.canvas.width = 0;
    composite.canvas.height = 0;
  },
  // Nobody waits for an idle composite's first draw, and its pixels need
  // no device art or picture kept for them
  idle: (composite) => {
    mockupScheduler.release(composite);
    composite.sources = null;
  },
  maxIdle: MAX_IDLE_COMPOSITES,
});

// Draws the composite's look on the next frame; once per composite however
// many nodes show it
const requestPaint = (composite: MockupComposite) => {
  mockupScheduler.request(composite, () => {
    const { size, sources } = composite;
    if (sources) {
      if (paintMockup(composite.canvas, sources, size) === "failed") {
        warnFailure();
      }
      composite.painted = true;
      for (const redraw of composite.viewers) {
        redraw();
      }
    }
    return true;
  });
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
  // The composite's pixel size (mockupRasterScale)
  size: Size;
}

interface Held {
  key: string;
  composite: MockupComposite;
  deviceId: string;
}

// Puts the canvas a mockup node shows on `nodeRef`'s image (once the
// device art is ready and the node is mounted): the device with its
// picture at `size`, drawn on the editor's shared WebGL context or else on
// the CPU (paintMockup). Nodes with the same device, picture, crop and size
// share one (composites), redrawn whenever the look changes; the export
// clone shares it too, so downloads and thumbnails show the same pixels.
export const useMockupCanvas = (
  nodeRef: RefObject<Konva.Image | null>,
  { crop, device, images, photo, photoPending, size }: MockupLook
): void => {
  // Fixed for the node's life: who the scheduler waits on while the
  // picture loads, and how a composite's paint redraws this node
  // oxlint-disable-next-line react/hook-use-state
  const [{ owner, redraw }] = useState(() => ({
    owner: {},
    redraw: () => {
      nodeRef.current?.getLayer()?.batchDraw();
    },
  }));
  // The composite this node holds
  const heldRef = useRef<Held | null>(null);
  const cropX = crop?.x ?? null;
  const cropY = crop?.y ?? 0;
  const cropWidth = crop?.width ?? 1;
  const cropHeight = crop?.height ?? 1;
  const ready = images.status === "ready" ? images.images : null;
  const { height, width } = size;

  useLayoutEffect(() => {
    const held = heldRef.current;
    if (images.status === "error") {
      // The node shows a placeholder instead
      mockupScheduler.release(owner);
      if (held) {
        held.composite.viewers.delete(redraw);
        composites.release(held.key);
        heldRef.current = null;
      }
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
      // Exports wait for the picture
      mockupScheduler.hold(owner);
      if (held?.deviceId === device.id) {
        // A picture being replaced stays up meanwhile
        return;
      }
    } else {
      mockupScheduler.release(owner);
    }
    // While the picture loads, the device with an empty screen rather
    // than nothing
    const picture = photoPending ? null : photo;
    const look = { height, width };
    const key = compositeKey({
      crop: shown,
      deviceId: device.id,
      photo: picture,
      size: look,
    });
    const { fresh, value } = composites.swap(held?.key ?? null, key);
    if (held && held.composite !== value) {
      held.composite.viewers.delete(redraw);
    }
    value.viewers.add(redraw);
    if (fresh || !value.painted) {
      value.sources = { ...ready, crop: shown, device, photo: picture };
      value.size = look;
      value.painted = false;
    }
    if (!value.painted) {
      requestPaint(value);
    }
    heldRef.current = { composite: value, deviceId: device.id, key };
    // Set on the node rather than through state: the node mounted in this
    // commit (its ref is set before this effect runs), and a render more
    // would only pass the same canvas down
    const node = nodeRef.current;
    if (node && node.image() !== value.canvas) {
      node.image(value.canvas);
      node.getLayer()?.batchDraw();
    }
  }, [
    cropHeight,
    cropWidth,
    cropX,
    cropY,
    device,
    height,
    images.status,
    nodeRef,
    owner,
    photo,
    photoPending,
    ready,
    redraw,
    width,
  ]);

  useEffect(
    () => () => {
      mockupScheduler.release(owner);
      const held = heldRef.current;
      if (held) {
        held.composite.viewers.delete(redraw);
        composites.release(held.key);
        heldRef.current = null;
      }
    },
    [owner, redraw]
  );
};
