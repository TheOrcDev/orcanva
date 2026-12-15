import Konva from "konva";
import { describe, expect, it } from "vitest";

import { renderPage } from "@/lib/export/render-page";
import type { RenderOptions } from "@/lib/export/render-page";
import {
  UndrawnMockupError,
  markMockupNode,
  markMockupUndrawn,
} from "@/lib/mockups/undrawn";
import type { MockupProblem } from "@/lib/mockups/undrawn";

const PAGE = { height: 100, width: 100 };

const DOWNLOAD: RenderOptions = {
  failOnUndrawnMockups: true,
  format: "png",
  pixelRatio: 2,
};

const THUMBNAIL: RenderOptions = { format: "jpeg", pixelRatio: 0.5 };

// A page of elements, each in its element group as ElementNode draws them
const pageOf = (...nodes: Konva.Shape[]) => {
  const page = new Konva.Group();
  for (const node of nodes) {
    const element = new Konva.Group();
    element.add(node);
    page.add(element);
  }
  return page;
};

// A mockup's composite image, on `canvas`
const imageOf = (canvas: object) =>
  new Konva.Image({
    height: 50,
    image: canvas as HTMLCanvasElement,
    width: 50,
  });

// The box a mockup draws while its device art loads, or when it failed
const boxMarked = (problem: MockupProblem | null) => {
  const box = new Konva.Rect({ height: 50, width: 50 });
  markMockupNode(box, problem);
  return box;
};

const imageMarked = (problem: MockupProblem | null) => {
  const image = imageOf({});
  markMockupNode(image, problem);
  return image;
};

const refusal = async (page: Konva.Group, options = DOWNLOAD) => {
  try {
    await renderPage(page, PAGE, options);
  } catch (error) {
    return error instanceof UndrawnMockupError ? error : null;
  }
  return null;
};

describe("renderPage with failOnUndrawnMockups", () => {
  it("refuses a page showing a mockup whose picture couldn't be drawn", async () => {
    const canvas = {};
    markMockupUndrawn(canvas, true);
    await expect(
      renderPage(pageOf(imageOf(canvas)), PAGE, DOWNLOAD)
    ).rejects.toBeInstanceOf(UndrawnMockupError);
  });

  it("goes on to draw a page whose mockups drew, or when not asked to check", async () => {
    // Node has no DOM, so drawing stops at the stage; what matters is that
    // it got past the check
    const drawn = {};
    markMockupUndrawn(drawn, false);
    expect(await refusal(pageOf(imageOf(drawn), imageMarked(null)))).toBe(null);

    const undrawn = {};
    markMockupUndrawn(undrawn, true);
    expect(await refusal(pageOf(imageOf(undrawn)), THUMBNAIL)).toBe(null);
  });

  it("refuses a mockup whose device art or picture is still loading", async () => {
    // The device art past the export's wait: the loading box
    const art = await refusal(pageOf(boxMarked("loading")));
    expect(art?.problem).toBe("loading");
    expect(art?.message).toMatch(/still loading/u);
    // The picture: the device with an empty screen, or the picture it
    // replaces
    const picture = await refusal(pageOf(imageMarked("loading")));
    expect(picture?.problem).toBe("loading");
  });

  it("refuses a mockup whose device art or picture failed, naming which", async () => {
    const art = await refusal(pageOf(boxMarked("art-failed")));
    expect(art?.problem).toBe("art-failed");
    expect(art?.message).toMatch(/device couldn't be loaded/u);
    const picture = await refusal(pageOf(imageMarked("picture-failed")));
    expect(picture?.problem).toBe("picture-failed");
    expect(picture?.message).toMatch(/picture couldn't be loaded/u);
  });

  it("names a failure before a mockup that's only loading", async () => {
    const both = await refusal(
      pageOf(boxMarked("loading"), imageMarked("picture-failed"))
    );
    expect(both?.problem).toBe("picture-failed");
  });

  it("keeps an unknown device's grey box and a mockup without a picture", async () => {
    // Neither is marked
    expect(await refusal(pageOf(boxMarked(null), imageMarked(null)))).toBe(
      null
    );
  });

  it("draws a thumbnail of a mockup still loading or failed", async () => {
    expect(
      await refusal(
        pageOf(boxMarked("loading"), imageMarked("picture-failed")),
        THUMBNAIL
      )
    ).toBe(null);
  });
});
