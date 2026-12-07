import { describe, expect, it } from "vitest";

import { createBoxElement, createDocument } from "@/lib/document/factories";
import { pngSize } from "@/lib/export/png-size";
import { renderPagePng } from "@/lib/export/server-png";

describe("renderPagePng", () => {
  it("renders a page at its exact pixel size", async () => {
    const document = createDocument({ height: 720, width: 1280 });
    document.elements = [
      createBoxElement("rect", { height: 720, width: 1280 }),
    ];
    const png = await renderPagePng(document);
    expect(pngSize(png)).toEqual({ height: 720, width: 1280 });
  });

  it("keeps a custom size", async () => {
    const document = createDocument({ height: 1080, width: 1920 });
    const png = await renderPagePng(document);
    expect(pngSize(png)).toEqual({ height: 1080, width: 1920 });
  });
});
