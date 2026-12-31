// What a mounted mockup node shows once its device art is ready: which
// shared composite (composites.ts) it holds, put on its Konva image, and
// whether that's ready to download (undrawn.ts). useMockupCanvas runs it
// whenever the mockup's look changes; it's apart from the hook so it can
// be tested without React or a DOM.
import { cropToPixels } from "@/lib/document/crop";
import type { Rect, Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { compositeKey } from "@/lib/mockups/composites";
import type { CompositeCache } from "@/lib/mockups/composites";
import { deviceCrop } from "@/lib/mockups/device-box";
import type { DeviceImages, MockupSources } from "@/lib/mockups/render";
import {
  isUndrawnMockup,
  markMockupNode,
  mockupProblem,
} from "@/lib/mockups/undrawn";
import type { CompositeState, PictureState } from "@/lib/mockups/undrawn";

export interface MockupComposite {
  canvas: HTMLCanvasElement;
  // The window on the pixels currently in the canvas, kept until repaint.
  paintedCrop: Rect | null;
  // What it shows, or is about to
  sources: MockupSources | null;
  size: Size;
  // Drawn with `sources`: what its key says (a composite whose look
  // changes is drawn again before this is set)
  painted: boolean;
  // Redraw the layers of the nodes that show it, once it's painted
  viewers: Set<() => void>;
}

// The composite a node holds, and the picture state it was held for
export interface HeldComposite {
  key: string;
  composite: MockupComposite;
  deviceId: string;
  picture: PictureState;
}

// What it needs of the node's Konva.Image
export interface CompositeNode {
  crop: (rect: Rect) => unknown;
  image: {
    (): CanvasImageSource | undefined;
    (canvas: CanvasImageSource): unknown;
  };
  getLayer: () => { batchDraw: () => unknown } | null;
}

export interface MockupCanvasLook {
  device: DeviceMockup;
  images: DeviceImages;
  picture: PictureState;
  // The picture, once loaded (picture "ready")
  photo: CanvasImageSource | null;
  crop: ImageCrop | null;
  // The composite's pixel size (mockupRasterScale)
  size: Size;
}

interface MockupCanvasDeps {
  composites: Pick<CompositeCache<MockupComposite>, "swap">;
  // Draws the composite's sources on a coming frame
  requestPaint: (composite: MockupComposite) => void;
  // Exports wait for this node (its picture is loading), or not
  wait: (waiting: boolean) => void;
  // This node's viewer: called once its composite is painted
  redraw: () => void;
}

const compositeState = (composite: MockupComposite): CompositeState => {
  if (!composite.painted) {
    return "pending";
  }
  return isUndrawnMockup(composite.canvas) ? "undrawn" : "drawn";
};

// The requested size may have changed while a replacement picture loads.
// Update the window only when the actual pixels change, even on a reused canvas.
export const finishCompositePaint = (
  composite: MockupComposite,
  device: DeviceMockup
) => {
  composite.paintedCrop = cropToPixels(deviceCrop(device), composite.canvas);
  composite.painted = true;
  for (const redraw of composite.viewers) {
    redraw();
  }
};

// Puts the held composite on the node (a node remounted after its device
// art reloaded starts with no image) and marks whether it's ready to
// download. Also run when the composite is painted.
export const showComposite = (
  node: CompositeNode | null,
  held: HeldComposite
) => {
  if (!node) {
    return;
  }
  markMockupNode(
    node,
    mockupProblem({
      art: "ready",
      composite: compositeState(held.composite),
      picture: held.picture,
    })
  );
  if (held.composite.paintedCrop) {
    node.crop(held.composite.paintedCrop);
  }
  if (node.image() !== held.composite.canvas) {
    node.image(held.composite.canvas);
    node.getLayer()?.batchDraw();
  }
};

// Holds the composite for `look` (letting go of `held`), has it drawn if
// it isn't, and shows it on the node. Returns what the node now holds.
export const holdMockupComposite = (
  held: HeldComposite | null,
  node: CompositeNode | null,
  look: MockupCanvasLook,
  deps: MockupCanvasDeps
): HeldComposite => {
  const { crop, device, images, picture, size } = look;
  const pending = picture === "loading";
  deps.wait(pending);
  if (pending && held?.deviceId === device.id) {
    // A picture being replaced stays up meanwhile, also on a node mounted
    // since (the device switched away and back while it loads)
    const kept = { ...held, picture };
    showComposite(node, kept);
    return kept;
  }
  // While the picture loads, or when it failed, the device with an empty
  // screen rather than nothing
  const photo = picture === "ready" ? look.photo : null;
  const key = compositeKey({ crop, deviceId: device.id, photo, size });
  const { fresh, value } = deps.composites.swap(held?.key ?? null, key);
  if (held && held.composite !== value) {
    held.composite.viewers.delete(deps.redraw);
  }
  value.viewers.add(deps.redraw);
  if (fresh || !value.painted) {
    value.sources = { ...images, crop, device, photo };
    value.size = size;
    value.painted = false;
  }
  if (!value.painted) {
    deps.requestPaint(value);
  }
  const next = { composite: value, deviceId: device.id, key, picture };
  showComposite(node, next);
  return next;
};
