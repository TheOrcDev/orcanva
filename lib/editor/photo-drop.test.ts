import { describe, expect, it } from "vitest";

import {
  createDocument,
  createFrameElement,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { DesignDocument, DesignElement } from "@/lib/document/schema";
import { removeElements, updateElement } from "@/lib/editor/document-ops";
import {
  fillTargetAtDrop,
  isFillTarget,
  hoveredFrame,
} from "@/lib/editor/photo-drop";

const PAGE = { height: 720, width: 1280 };
const PHOTO = {
  height: 600,
  id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  width: 1200,
};

const image = createImageElement(PHOTO, PAGE);
const frame = createFrameElement(PAGE);
const mockup = createMockupElement(PAGE, TEST_PHONE);

const pageWith = (...elements: DesignElement[]): DesignDocument => ({
  ...createDocument(PAGE),
  elements,
});

const targets = [
  ["frame", frame],
  ["mockup", mockup],
] as const;

it("a visible mockup blocks the frame below it during image drag", () => {
  for (const locked of [false, true]) {
    expect(
      hoveredFrame(
        pageWith(frame, { ...mockup, locked }, image),
        image.id,
        () => true
      )
    ).toBeNull();
  }
  expect(
    hoveredFrame(
      pageWith(frame, { ...mockup, visible: false }, image),
      image.id,
      () => true
    )
  ).toBe(frame.id);
  expect(
    hoveredFrame(pageWith(mockup, frame, image), image.id, () => true)
  ).toBe(frame.id);
  expect(
    hoveredFrame(
      pageWith(frame, mockup, image),
      image.id,
      (element) => element === frame
    )
  ).toBe(frame.id);
});

describe("fillTargetAtDrop", () => {
  for (const [kind, target] of targets) {
    it(`only allows frames as drop targets (over ${kind})`, () => {
      const doc = pageWith(target, image);
      expect(fillTargetAtDrop(doc, target.id, image.id)).toBe(
        kind === "frame" ? frame : undefined
      );
    });

    it(`moves the image instead when the ${kind} was locked during the drag`, () => {
      const doc = updateElement(pageWith(target, image), target.id, {
        locked: true,
      });
      expect(fillTargetAtDrop(doc, target.id, image.id)).toBeUndefined();
    });

    it(`moves the image instead when the ${kind} was hidden during the drag`, () => {
      const doc = updateElement(pageWith(target, image), target.id, {
        visible: false,
      });
      expect(fillTargetAtDrop(doc, target.id, image.id)).toBeUndefined();
    });

    it(`moves the image instead when the ${kind} was deleted or left the page`, () => {
      const doc = removeElements(pageWith(target, image), [target.id]);
      expect(fillTargetAtDrop(doc, target.id, image.id)).toBeUndefined();
    });
  }

  it("ignores a mockup even if the device is unknown", () => {
    const unknown = { ...mockup, deviceId: "gone-phone" };
    const doc = pageWith(unknown, image);
    expect(fillTargetAtDrop(doc, unknown.id, image.id)).toBeUndefined();
  });

  it("has nothing to fill without a hovered target", () => {
    expect(fillTargetAtDrop(pageWith(frame, image), null, image.id)).toBe(
      undefined
    );
  });

  it("never fills the dragged image itself or another kind of element", () => {
    const other = createImageElement(PHOTO, PAGE);
    const doc = pageWith(image, other);
    expect(fillTargetAtDrop(doc, image.id, image.id)).toBeUndefined();
    expect(fillTargetAtDrop(doc, other.id, image.id)).toBeUndefined();
  });
});

describe("isFillTarget", () => {
  it("only highlights visible, unlocked frames", () => {
    expect(isFillTarget(frame, image.id)).toBe(true);
    expect(isFillTarget(mockup, image.id)).toBe(false);
    expect(isFillTarget({ ...frame, locked: true }, image.id)).toBe(false);
    expect(isFillTarget({ ...mockup, visible: false }, image.id)).toBe(false);
    expect(isFillTarget(image, "someone-else")).toBe(false);
    expect(isFillTarget(frame, frame.id)).toBe(false);
  });
});

describe("isFillTarget for a picture sent from a panel", () => {
  it("takes a hidden frame or mockup the panel was opened for", () => {
    expect(isFillTarget({ ...mockup, visible: false }, image.id, "panel")).toBe(
      true
    );
    expect(isFillTarget({ ...frame, visible: false }, image.id, "panel")).toBe(
      true
    );
  });

  it("still refuses a locked one, another kind of element, or the image itself", () => {
    expect(isFillTarget({ ...mockup, locked: true }, image.id, "panel")).toBe(
      false
    );
    expect(isFillTarget(image, "someone-else", "panel")).toBe(false);
    expect(isFillTarget(frame, frame.id, "panel")).toBe(false);
  });

  it("leaves a drop on the canvas needing the target visible", () => {
    expect(
      isFillTarget({ ...mockup, visible: false }, image.id, "canvas")
    ).toBe(false);
  });
});
