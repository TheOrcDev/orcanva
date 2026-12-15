import { describe, expect, it, vi } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import { createCompositeCache } from "@/lib/mockups/composites";
import { holdMockupComposite } from "@/lib/mockups/node-canvas";
import type {
  CompositeNode,
  HeldComposite,
  MockupCanvasLook,
  MockupComposite,
} from "@/lib/mockups/node-canvas";
import type { DeviceImages } from "@/lib/mockups/render";
import { markMockupUndrawn, mockupNodeProblem } from "@/lib/mockups/undrawn";
import type { PictureState } from "@/lib/mockups/undrawn";

const PHONE = {
  id: "phone",
  size: { height: 800, width: 400 },
} as DeviceMockup;
const TABLET = {
  id: "tablet",
  size: { height: 1000, width: 800 },
} as DeviceMockup;

const IMAGES = {} as DeviceImages;
const OLD_PHOTO = {} as HTMLImageElement;
const NEW_PHOTO = {} as HTMLImageElement;

// A Konva image as the hook sees it: a node mounts with no image
const konvaImage = () => {
  let shown: CanvasImageSource | undefined;
  const draw = vi.fn();
  const node = {
    getLayer: () => ({ batchDraw: draw }),
    image: (canvas?: CanvasImageSource) => {
      if (canvas === undefined) {
        return shown;
      }
      shown = canvas;
      return node;
    },
  } as CompositeNode;
  return node;
};

const setup = () => {
  const composites = createCompositeCache<MockupComposite>({
    create: () => ({
      canvas: {} as HTMLCanvasElement,
      painted: false,
      size: { height: 0, width: 0 },
      sources: null,
      viewers: new Set(),
    }),
    dispose: () => null,
    maxIdle: 2,
  });
  const painting: MockupComposite[] = [];
  const waiting: boolean[] = [];
  const deps = {
    composites,
    redraw: vi.fn(),
    requestPaint: (composite: MockupComposite) => painting.push(composite),
    wait: (value: boolean) => waiting.push(value),
  };
  // The frame: paints what was asked
  const paint = () => {
    for (const composite of painting.splice(0)) {
      composite.painted = true;
    }
  };
  return { deps, paint, waiting };
};

const look = (
  device: DeviceMockup,
  picture: PictureState,
  photo: HTMLImageElement | null = null
): MockupCanvasLook => ({
  crop: null,
  device,
  images: IMAGES,
  photo,
  picture,
  size: device.size,
});

describe("holdMockupComposite", () => {
  it("puts the composite on the node and marks it ready once painted with its picture", () => {
    const { deps, paint, waiting } = setup();
    const node = konvaImage();
    const held = holdMockupComposite(
      null,
      node,
      look(PHONE, "ready", OLD_PHOTO),
      deps
    );
    expect(node.image()).toBe(held.composite.canvas);
    expect(held.composite.sources?.photo).toBe(OLD_PHOTO);
    expect(waiting).toEqual([false]);
    // Not drawn yet
    expect(mockupNodeProblem(node)).toBe("loading");
    paint();
    // The viewer callback shows it again (showComposite)
    holdMockupComposite(held, node, look(PHONE, "ready", OLD_PHOTO), deps);
    expect(mockupNodeProblem(node)).toBe(null);
  });

  it("marks a composite neither painter could draw", () => {
    const { deps, paint } = setup();
    const node = konvaImage();
    const held = holdMockupComposite(
      null,
      node,
      look(PHONE, "ready", OLD_PHOTO),
      deps
    );
    paint();
    markMockupUndrawn(held.composite.canvas, true);
    holdMockupComposite(held, node, look(PHONE, "ready", OLD_PHOTO), deps);
    expect(mockupNodeProblem(node)).toBe("undrawn");
  });

  it("marks a mockup whose picture failed, though its empty screen drew", () => {
    const { deps, paint } = setup();
    const node = konvaImage();
    const held = holdMockupComposite(null, node, look(PHONE, "error"), deps);
    expect(held.composite.sources?.photo).toBe(null);
    paint();
    holdMockupComposite(held, node, look(PHONE, "error"), deps);
    expect(mockupNodeProblem(node)).toBe("picture-failed");
  });

  it("leaves a mockup without a picture ready once drawn", () => {
    const { deps, paint } = setup();
    const node = konvaImage();
    const held = holdMockupComposite(null, node, look(PHONE, "none"), deps);
    paint();
    holdMockupComposite(held, node, look(PHONE, "none"), deps);
    expect(mockupNodeProblem(node)).toBe(null);
  });

  it("keeps the picture being replaced up, marked loading, and waits for the new one", () => {
    const { deps, paint, waiting } = setup();
    const node = konvaImage();
    const shown = holdMockupComposite(
      null,
      node,
      look(PHONE, "ready", OLD_PHOTO),
      deps
    );
    paint();
    const replacing = holdMockupComposite(
      shown,
      node,
      look(PHONE, "loading"),
      deps
    );
    expect(replacing.composite).toBe(shown.composite);
    expect(node.image()).toBe(shown.composite.canvas);
    expect(waiting.at(-1)).toBe(true);
    expect(mockupNodeProblem(node)).toBe("loading");

    const replaced = holdMockupComposite(
      replacing,
      node,
      look(PHONE, "ready", NEW_PHOTO),
      deps
    );
    expect(replaced.composite.sources?.photo).toBe(NEW_PHOTO);
    expect(node.image()).toBe(replaced.composite.canvas);
    paint();
    holdMockupComposite(replaced, node, look(PHONE, "ready", NEW_PHOTO), deps);
    expect(mockupNodeProblem(node)).toBe(null);
  });

  it("shows the kept picture on a node remounted by a device switch and back", () => {
    const { deps, paint } = setup();
    const first = konvaImage();
    let held: HeldComposite = holdMockupComposite(
      null,
      first,
      look(PHONE, "ready", OLD_PHOTO),
      deps
    );
    paint();
    // A slow replacement starts
    held = holdMockupComposite(held, first, look(PHONE, "loading"), deps);
    // The device switches to one whose art isn't decoded: the image node
    // unmounts for the loading box, and the hook keeps what it held. Then
    // back to the phone, whose art is decoded: a new image node mounts.
    const remounted = konvaImage();
    held = holdMockupComposite(held, remounted, look(PHONE, "loading"), deps);
    expect(remounted.image()).toBe(held.composite.canvas);
    expect(held.composite.sources?.photo).toBe(OLD_PHOTO);
    expect(mockupNodeProblem(remounted)).toBe("loading");
  });

  it("shows another device's empty screen while the picture loads", () => {
    const { deps } = setup();
    const node = konvaImage();
    const phone = holdMockupComposite(
      null,
      node,
      look(PHONE, "ready", OLD_PHOTO),
      deps
    );
    const tablet = holdMockupComposite(
      phone,
      node,
      look(TABLET, "loading"),
      deps
    );
    expect(tablet.deviceId).toBe("tablet");
    expect(tablet.composite.sources?.photo).toBe(null);
    expect(node.image()).toBe(tablet.composite.canvas);
    expect(mockupNodeProblem(node)).toBe("loading");
  });
});
