"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  Ref,
} from "react";

import type { Point } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { applyHomography, screenHomography } from "@/lib/mockups/homography";
import type { Matrix3 } from "@/lib/mockups/homography";
import { DEVICE_MESSAGE, GPU_MESSAGE } from "@/lib/mockups/messages";
import {
  isOnScreen,
  panCrop,
  WHEEL_ZOOM_IN,
  wheelFactor,
  zoomCropAt,
} from "@/lib/mockups/placement";
import {
  canvasPng,
  closeCpuMockup,
  createViewportWarp,
  paintViewportOnCpu,
} from "@/lib/mockups/viewport-cpu";
import type { CpuMockup } from "@/lib/mockups/viewport-cpu";
import type { MockupWarp } from "@/lib/mockups/warp";

export interface MockupViewportHandle {
  png: () => Promise<Blob | null>;
}

interface Raster {
  source: ImageBitmap;
  width: number;
  height: number;
}

interface Gesture {
  kind: "pan" | "pinch";
  anchor: Point;
  lastU: number;
  lastV: number;
  distance: number;
}

// Pixels per wheel unit, by WheelEvent.deltaMode: pixels, lines, pages.
const WHEEL_PIXELS = [1, 40, 800] as const;

// One arrow key press moves the picture by this much of the screen.
const KEY_PAN = 0.05;

// Keys that frame the picture without a pointer. Zooming stays centered.
const KEY_MOVES: Partial<Record<string, (crop: ImageCrop) => ImageCrop>> = {
  "+": (crop) => zoomCropAt(crop, 0.5, 0.5, WHEEL_ZOOM_IN),
  "-": (crop) => zoomCropAt(crop, 0.5, 0.5, 1 / WHEEL_ZOOM_IN),
  "=": (crop) => zoomCropAt(crop, 0.5, 0.5, WHEEL_ZOOM_IN),
  ArrowDown: (crop) => panCrop(crop, 0, KEY_PAN),
  ArrowLeft: (crop) => panCrop(crop, -KEY_PAN, 0),
  ArrowRight: (crop) => panCrop(crop, KEY_PAN, 0),
  ArrowUp: (crop) => panCrop(crop, 0, -KEY_PAN),
};

const loadRaster = async (src: string): Promise<Raster> => {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(DEVICE_MESSAGE);
  }
  // Premultiplied, as the shader composites. Asking for it keeps every
  // browser the same; some default to straight alpha.
  const bitmap = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: "premultiply",
  });
  return { height: bitmap.height, source: bitmap, width: bitmap.width };
};

const maskPixels = (image: ImageBitmap): ImageData | null => {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return null;
  }
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
};

const alphaAt = (mask: ImageData, x: number, y: number): number => {
  const px = Math.min(mask.width - 1, Math.max(0, Math.floor(x)));
  const py = Math.min(mask.height - 1, Math.max(0, Math.floor(y)));
  return mask.data[(py * mask.width + px) * 4 + 3] / 255;
};

const eventPixel = (
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): Point => {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * canvas.width,
    y: ((clientY - rect.top) / rect.height) * canvas.height,
  };
};

const screenPoint = (inverse: Matrix3 | null, pixel: Point): Point | null =>
  inverse ? applyHomography(inverse, pixel.x, pixel.y) : null;

const onGlass = (mask: ImageData | null, pixel: Point, uv: Point): boolean =>
  mask !== null && isOnScreen(uv.x, uv.y, alphaAt(mask, pixel.x, pixel.y));

const closeRasters = (rasters: readonly Raster[]) => {
  for (const raster of rasters) {
    raster.source.close();
  }
};

const pinchOf = (
  pointers: Map<number, Point>
): { distance: number; mid: Point } | null => {
  const points = [...pointers.values()];
  if (points.length < 2) {
    return null;
  }
  const [first, second] = points;
  return {
    distance: Math.hypot(first.x - second.x, first.y - second.y),
    mid: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
  };
};

// The gesture the pointers that are down make: two pinch around their
// midpoint, one pans. Either starts only on the glass.
const gestureFor = (
  pointers: Map<number, Point>,
  inverse: Matrix3 | null,
  mask: ImageData | null
): Gesture | null => {
  const pinch = pinchOf(pointers);
  if (pinch) {
    const mid = screenPoint(inverse, pinch.mid);
    if (!(mid && onGlass(mask, pinch.mid, mid) && pinch.distance > 0)) {
      return null;
    }
    return {
      anchor: mid,
      distance: pinch.distance,
      kind: "pinch",
      lastU: mid.x,
      lastV: mid.y,
    };
  }
  const [pixel] = pointers.values();
  const uv = pixel ? screenPoint(inverse, pixel) : null;
  if (!(pixel && uv && onGlass(mask, pixel, uv))) {
    return null;
  }
  return { anchor: uv, distance: 0, kind: "pan", lastU: uv.x, lastV: uv.y };
};

export const MockupViewport = ({
  crop,
  device,
  onCrop,
  photoUrl,
  ref,
}: {
  crop: ImageCrop;
  device: DeviceMockup;
  onCrop: (crop: ImageCrop) => void;
  photoUrl: string;
  ref?: Ref<MockupViewportHandle>;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Null without WebGL2: the CPU draws instead (cpuRef)
  const warpRef = useRef<MockupWarp | null>(null);
  const cpuRef = useRef<CpuMockup | null>(null);
  // The CPU's next draw, one a frame however fast the framing changes
  const frameRef = useRef<number | null>(null);
  const cropRef = useRef(crop);
  const onCropRef = useRef(onCrop);
  const inverseRef = useRef<Matrix3 | null>(null);
  const maskRef = useRef<ImageData | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const errorRef = useRef<string | null>(null);
  const loadedSourceRef = useRef<string | null>(null);
  // A lost context stays lost, even if the browser restores it: the warp's
  // program and textures went with it. Reloading the page is the recovery.
  const lostRef = useRef(false);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = `${device.id}:${photoUrl}`;
  const [shownSource, setShownSource] = useState(source);
  if (source !== shownSource) {
    setShownSource(source);
    setError(null);
  }

  useEffect(() => {
    cropRef.current = crop;
  }, [crop]);

  useEffect(() => {
    onCropRef.current = onCrop;
  }, [onCrop]);

  useEffect(() => {
    errorRef.current = error;
  }, [error]);

  useImperativeHandle(
    ref,
    () => ({
      png: async () => {
        const warp = warpRef.current;
        if (
          lostRef.current ||
          errorRef.current ||
          loadedSourceRef.current !== source
        ) {
          return null;
        }
        if (!warp) {
          // The CPU draws the latest framing before it's read
          const canvas = canvasRef.current;
          const cpu = cpuRef.current;
          if (
            !(canvas && cpu && paintViewportOnCpu(canvas, cpu, cropRef.current))
          ) {
            return null;
          }
          return await canvasPng(canvas);
        }
        const blob = warp.png(cropRef.current);
        // The GPU failed the export's draw and dropped the pictures, so the
        // screen can't be shown or saved either
        if (!warp.ready) {
          loadedSourceRef.current = null;
          setError(GPU_MESSAGE);
          return null;
        }
        return await blob;
      },
    }),
    [source]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const warp = createViewportWarp(canvas);
    warpRef.current = warp;
    if (!warp) {
      return;
    }
    const onLost = (event: Event) => {
      event.preventDefault();
      lostRef.current = true;
      setLost(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      warpRef.current?.dispose();
      warpRef.current = null;
    };
  }, []);

  useEffect(() => {
    const warp = warpRef.current;
    loadedSourceRef.current = null;
    inverseRef.current = null;
    maskRef.current = null;
    gestureRef.current = null;
    pointersRef.current.clear();
    if (warp && (warp.lost || lostRef.current)) {
      return;
    }
    let cancelled = false;
    const run = async () => {
      const results = await Promise.allSettled([
        loadRaster(device.base),
        loadRaster(device.mask),
        loadRaster(device.overlay),
        loadRaster(photoUrl),
      ]);
      const loaded: Raster[] = [];
      for (const result of results) {
        if (result.status === "fulfilled") {
          loaded.push(result.value);
        }
      }
      if (loaded.length !== results.length) {
        closeRasters(loaded);
        throw new Error(DEVICE_MESSAGE);
      }
      if (cancelled || lostRef.current) {
        closeRasters(loaded);
        return;
      }
      const [base, mask, overlay, photo] = loaded;
      if (
        base.width !== device.size.width ||
        base.height !== device.size.height
      ) {
        closeRasters(loaded);
        throw new Error(DEVICE_MESSAGE);
      }
      if (!warp) {
        // No WebGL2: composite on the CPU and keep the pictures for the
        // next framing
        const canvas = canvasRef.current;
        const cpu: CpuMockup = {
          base: base.source,
          device,
          mask: mask.source,
          overlay: overlay.source,
          photo: photo.source,
        };
        if (canvas && paintViewportOnCpu(canvas, cpu, cropRef.current)) {
          cpuRef.current = cpu;
          inverseRef.current = screenHomography(device.corners).inverse;
          maskRef.current = maskPixels(mask.source);
          loadedSourceRef.current = source;
        } else {
          closeRasters(loaded);
          setError(GPU_MESSAGE);
        }
        return;
      }
      let problem: string | null = null;
      try {
        warp.setDevice(base, mask, overlay, device.corners);
        warp.setPhoto(photo);
        // False when the GPU failed the uploads: nothing is shown or saved
        if (warp.draw(cropRef.current)) {
          inverseRef.current = screenHomography(device.corners).inverse;
          maskRef.current = maskPixels(mask.source);
          loadedSourceRef.current = source;
        } else {
          problem = GPU_MESSAGE;
        }
      } catch (error_) {
        problem =
          error_ instanceof Error && error_.message === GPU_MESSAGE
            ? GPU_MESSAGE
            : DEVICE_MESSAGE;
      }
      closeRasters(loaded);
      if (problem && !cancelled) {
        setError(problem);
      }
    };
    run().catch((error_: unknown) => {
      if (cancelled) {
        return;
      }
      setError(
        error_ instanceof Error && error_.message === GPU_MESSAGE
          ? GPU_MESSAGE
          : DEVICE_MESSAGE
      );
    });
    return () => {
      cancelled = true;
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      closeCpuMockup(cpuRef.current);
      cpuRef.current = null;
    };
  }, [device, photoUrl, source]);

  // Until the device and the photo are on the GPU, the textures and the
  // canvas size can belong to the last device.
  useEffect(() => {
    if (loadedSourceRef.current !== source || lostRef.current) {
      return;
    }
    const warp = warpRef.current;
    if (warp) {
      warp.draw(crop);
      return;
    }
    if (frameRef.current !== null) {
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const canvas = canvasRef.current;
      const cpu = cpuRef.current;
      if (canvas && cpu && !paintViewportOnCpu(canvas, cpu, cropRef.current)) {
        setError(GPU_MESSAGE);
      }
    });
  }, [crop, source]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) {
        return;
      }
      const pixel = eventPixel(canvas, event.clientX, event.clientY);
      const uv = screenPoint(inverseRef.current, pixel);
      if (!(uv && onGlass(maskRef.current, pixel, uv))) {
        return;
      }
      event.preventDefault();
      const next = zoomCropAt(
        cropRef.current,
        uv.x,
        uv.y,
        wheelFactor(event.deltaY * (WHEEL_PIXELS[event.deltaMode] ?? 1))
      );
      cropRef.current = next;
      onCropRef.current(next);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const publish = (next: ImageCrop) => {
    cropRef.current = next;
    onCropRef.current(next);
  };

  const endPointer = (pointerId: number) => {
    pointersRef.current.delete(pointerId);
    // Lifting one finger of a pinch carries on as a pan with the other.
    gestureRef.current = gestureFor(
      pointersRef.current,
      inverseRef.current,
      maskRef.current
    );
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    // Only the main mouse button drags; a right click opens its menu.
    if (!canvas || (event.pointerType === "mouse" && event.button !== 0)) {
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    pointersRef.current.set(
      event.pointerId,
      eventPixel(canvas, event.clientX, event.clientY)
    );
    gestureRef.current = gestureFor(
      pointersRef.current,
      inverseRef.current,
      maskRef.current
    );
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!(canvas && pointersRef.current.has(event.pointerId))) {
      return;
    }
    // A mouse released where the canvas never heard it, e.g. under a menu.
    if (event.pointerType === "mouse" && event.buttons === 0) {
      endPointer(event.pointerId);
      return;
    }
    // Every pointer that is down keeps its place, so a pinch that starts
    // later measures from where the fingers are now.
    const pixel = eventPixel(canvas, event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, pixel);
    const gesture = gestureRef.current;
    if (!gesture) {
      return;
    }
    if (gesture.kind === "pinch") {
      const pinch = pinchOf(pointersRef.current);
      if (!pinch || pinch.distance === 0) {
        return;
      }
      publish(
        zoomCropAt(
          cropRef.current,
          gesture.anchor.x,
          gesture.anchor.y,
          gesture.distance / pinch.distance
        )
      );
      gesture.distance = pinch.distance;
      return;
    }
    const uv = screenPoint(inverseRef.current, pixel);
    if (!uv) {
      return;
    }
    publish(
      panCrop(cropRef.current, uv.x - gesture.lastU, uv.y - gesture.lastV)
    );
    gesture.lastU = uv.x;
    gesture.lastV = uv.y;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    // Leave browser zoom and history shortcuts alone.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const move = KEY_MOVES[event.key];
    if (!(move && inverseRef.current && !lostRef.current)) {
      return;
    }
    event.preventDefault();
    publish(move(cropRef.current));
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    endPointer(event.pointerId);
  };

  const message = lost ? GPU_MESSAGE : error;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="bg-card ring-foreground/10 flex items-center justify-center rounded-3xl p-4 shadow-xl ring-1 sm:p-8">
        {/* Width and height keep the device's proportions while the pictures
            load. CSS fits it inside the box and the window, whichever is
            smaller, so the whole device is always in view. */}
        <canvas
          ref={canvasRef}
          width={device.size.width}
          height={device.size.height}
          tabIndex={0}
          aria-label={`${device.label} mockup. Drag or use the arrow keys to move the picture. Scroll, pinch, or press plus and minus to zoom.`}
          className="focus-visible:ring-ring block h-auto max-h-[70svh] w-auto max-w-full touch-none rounded-lg outline-none focus-visible:ring-2"
          onKeyDown={onKeyDown}
          onLostPointerCapture={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
        />
      </div>
      {message ? (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      ) : null}
    </div>
  );
};
