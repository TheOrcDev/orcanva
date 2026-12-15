import { isValidElement } from "react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";

import { ElementContent } from "@/components/editor/canvas/element-node";
import { FrameNode } from "@/components/editor/canvas/frame-node";
import { ImageNode } from "@/components/editor/canvas/image-node";
import { MockupNode } from "@/components/editor/canvas/mockup-node";
import {
  createFrameElement,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { DesignElement } from "@/lib/document/schema";

const PAGE = { height: 720, width: 1280 };
const image = createImageElement({ height: 10, id: "photo", width: 10 }, PAGE);
const frame = { ...createFrameElement(PAGE), assetId: "photo" };
const mockup = createMockupElement(PAGE, TEST_PHONE, "picture", PAGE);

// What ElementContent puts in the element's group (it calls no hooks)
const content = (element: DesignElement): ReactElement | null => {
  const node = ElementContent({ element }) as unknown;
  return isValidElement(node) ? node : null;
};

const PICTURES = [
  [image, ImageNode],
  [frame, FrameNode],
  [mockup, MockupNode],
] as const;

describe("which pictures an element mounts", () => {
  it("mounts the picture of a visible element with any opacity above 0%", () => {
    for (const [element, Node] of PICTURES) {
      expect(content(element)?.type).toBe(Node);
      expect(content({ ...element, opacity: 0.01 })?.type).toBe(Node);
    }
  });

  it("mounts an empty stand-in at 0% opacity, so no photo loads and no export waits on it", () => {
    for (const [element, Node] of PICTURES) {
      const standIn = content({ ...element, opacity: 0 });
      expect(standIn).not.toBeNull();
      expect(standIn?.type).not.toBe(Node);
    }
  });

  // Its group isn't drawn, but the stand-in keeps the box's size, so a
  // hidden element selected from Layers gets handles around it, not a point
  it("mounts the empty stand-in for a hidden element, not its picture", () => {
    for (const [element, Node] of PICTURES) {
      const standIn = content({ ...element, visible: false });
      expect(standIn).not.toBeNull();
      expect(standIn?.type).not.toBe(Node);
    }
  });
});
