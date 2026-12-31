import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { PhotoEffectsNode } from "@/components/editor/canvas/photo-effects-node";
import {
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";

vi.mock("react-konva", () => ({
  Shape: ({ visible }: { visible: boolean }) =>
    visible ? "visible" : "hidden",
}));
vi.mock("@/components/editor/editor-store-context", () => ({
  useEditor: (select: (state: { cropTargetId: string }) => boolean) =>
    select({ cropTargetId: "adjusting" }),
}));
vi.mock("@/hooks/use-photo-effects", () => ({
  PHOTO_EFFECTS_ATTR: "photoEffects",
  usePhotoEffects: () => null,
}));

it("keeps device effects visible when only the picture inside is being cropped", () => {
  const page = { height: 720, width: 1280 };
  const mockup = createMockupElement(page, TEST_PHONE, "photo", page);
  const image = createImageElement({ ...page, id: "photo" }, page);
  const render = (element: typeof mockup | typeof image) =>
    renderToStaticMarkup(
      createElement(PhotoEffectsNode, {
        element: { ...element, id: "adjusting" },
      })
    );
  expect(render(image)).toBe("hidden");
  expect(render(mockup)).toBe("visible");
});
