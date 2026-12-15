import Konva from "konva";
import { describe, expect, it } from "vitest";

import { renderPage } from "@/lib/export/render-page";
import { markMockupUndrawn, UndrawnMockupError } from "@/lib/mockups/undrawn";

const PAGE = { height: 100, width: 100 };

// A page with one mockup whose composite is `canvas`
const pageWith = (canvas: object) => {
  const page = new Konva.Group();
  const element = new Konva.Group();
  element.add(
    new Konva.Image({
      height: 50,
      image: canvas as HTMLCanvasElement,
      width: 50,
    })
  );
  page.add(element);
  return page;
};

describe("renderPage with failOnUndrawnMockups", () => {
  it("refuses a page showing a mockup whose picture couldn't be drawn", async () => {
    const canvas = {};
    markMockupUndrawn(canvas, true);
    await expect(
      renderPage(pageWith(canvas), PAGE, {
        failOnUndrawnMockups: true,
        format: "png",
        pixelRatio: 2,
      })
    ).rejects.toBeInstanceOf(UndrawnMockupError);
  });

  it("goes on to draw a page whose mockups drew, or when not asked to check", async () => {
    // Node has no DOM, so drawing stops at the stage; what matters is that
    // it got past the check
    const drawn = {};
    markMockupUndrawn(drawn, false);
    const fine = renderPage(pageWith(drawn), PAGE, {
      failOnUndrawnMockups: true,
      format: "png",
      pixelRatio: 2,
    });
    await expect(fine).rejects.not.toBeInstanceOf(UndrawnMockupError);

    const undrawn = {};
    markMockupUndrawn(undrawn, true);
    const unchecked = renderPage(pageWith(undrawn), PAGE, {
      format: "jpeg",
      pixelRatio: 0.5,
    });
    await expect(unchecked).rejects.not.toBeInstanceOf(UndrawnMockupError);
  });
});
