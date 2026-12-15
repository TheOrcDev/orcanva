import { readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { buildTable, buildText } from "@/lib/agent/specs";
import {
  createBoxElement,
  createDocument,
  createGraphicElement,
  createImageElement,
} from "@/lib/document/factories";
import type { DesignElement, TextElement } from "@/lib/document/schema";
import { pngSize } from "@/lib/export/png-size";
import { elementTransform, renderPagePng } from "@/lib/export/server-png";
import { findBuiltinGraphic } from "@/lib/graphics/builtin";
import { catalogIndexSchema, shardFile } from "@/lib/graphics/catalog-data";
import { CATALOG_VERSION } from "@/lib/graphics/catalog-version";
import { graphicArtSchema } from "@/lib/graphics/entry";
import type { GraphicEntry } from "@/lib/graphics/entry";

const PAGE = { height: 720, width: 1280 };

const inkPixels = async (png: Uint8Array): Promise<number> => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let ink = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0) < 250 * 3) {
      ink += 1;
    }
  }
  return ink;
};

const renderInk = async (elements: DesignElement[]): Promise<number> => {
  const document = createDocument(PAGE);
  document.elements = elements;
  return inkPixels(await renderPagePng(document));
};

interface Point {
  x: number;
  y: number;
}

// The mean position of the inked pixels, or null when there are none
const inkCentroid = async (png: Uint8Array): Promise<Point | null> => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0) < 250 * 3) {
      const pixel = i / info.channels;
      sumX += pixel % info.width;
      sumY += Math.floor(pixel / info.width);
      count += 1;
    }
  }
  return count === 0 ? null : { x: sumX / count, y: sumY / count };
};

// Where Konva puts a point of a group turned `degrees` about its top-left
const turnedAbout = (point: Point, pivot: Point, degrees: number): Point => {
  const angle = (degrees * Math.PI) / 180;
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return {
    x: pivot.x + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: pivot.y + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
};

// Rotation turns the ink about the element's top-left, as in the editor.
// Counting ink alone can't see a wrong pivot: rotating about the page
// position (the old bug) moves a centred element without leaving the page.
const expectTurnedAboutTopLeft = async (
  element: DesignElement,
  render: (elements: DesignElement[]) => Promise<Uint8Array>
): Promise<void> => {
  const upright = await inkCentroid(await render([element]));
  const turned = await inkCentroid(
    await render([{ ...element, rotation: 32 }])
  );
  expect(upright).not.toBeNull();
  expect(turned).not.toBeNull();
  if (!(upright && turned)) {
    return;
  }
  const expected = turnedAbout(upright, element, 32);
  // Antialiasing moves the centroid by a fraction of a pixel; the old pivot
  // moved these elements by hundreds
  expect(Math.hypot(turned.x - expected.x, turned.y - expected.y)).toBeLessThan(
    3
  );
};

const renderPng = (
  elements: DesignElement[],
  images?: ReadonlyMap<string, { bytes: Uint8Array; mimeType: string }>
): Promise<Uint8Array> => {
  const document = createDocument(PAGE);
  document.elements = elements;
  return renderPagePng(document, images);
};

const catalogDir = path.join(
  process.cwd(),
  "public",
  "graphics",
  CATALOG_VERSION
);

const catalogGraphic = (id: string): GraphicEntry => {
  const index = catalogIndexSchema.parse(
    JSON.parse(readFileSync(path.join(catalogDir, "index.json"), "utf-8"))
  );
  const row = index.rows.find((entry) => entry[0] === id);
  if (!row) {
    throw new Error(`missing catalog graphic ${id}`);
  }
  const [, kind, name, , shard] = row;
  const art = graphicArtSchema.parse(
    (
      JSON.parse(
        readFileSync(path.join(catalogDir, shardFile(shard)), "utf-8")
      ) as Record<string, unknown>
    )[id]
  );
  return { ...art, id, kind, name };
};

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

describe("elementTransform", () => {
  it("rotates around the element's top-left after translate, like the editor", () => {
    expect(elementTransform({ rotation: 0, x: 100, y: 50 })).toBe(
      "translate(100 50)"
    );
    expect(elementTransform({ rotation: 32, x: 100, y: 50 })).toBe(
      "translate(100 50) rotate(32)"
    );
  });
});

const heading = (font: string): TextElement => {
  const element = buildText(
    {
      color: "#111111",
      font,
      fontSize: 120,
      text: "HELLO",
      type: "text",
      x: 24,
      y: 24,
    },
    { height: 200, width: 640 }
  );
  if (element.type !== "text") {
    throw new Error("expected text");
  }
  return element;
};

const renderText = (font: string): Promise<Uint8Array> => {
  const document = createDocument({ height: 200, width: 640 });
  document.background = { color: "#ffffff", type: "solid" };
  document.elements = [heading(font)];
  return renderPagePng(document);
};

describe("export_png text", () => {
  // Missing-glyph tofu on a serverless box is ~180 dark pixels for this
  // string; a real Anton "HELLO" is an order of magnitude more. A machine
  // with system fonts draws a fallback face instead of tofu, so there the
  // family test below is the one that fails when the catalog faces don't
  // load.
  const TOFU_MAX = 400;

  it("draws real glyphs, not tofu boxes", async () => {
    const png = await renderText("anton");
    const ink = await inkPixels(png);
    expect(ink).toBeGreaterThan(TOFU_MAX);
  });

  it("uses the requested family so Anton and JetBrains Mono differ", async () => {
    const anton = await renderText("anton");
    const mono = await renderText("jetbrains-mono");
    const antonInk = await inkPixels(anton);
    const monoInk = await inkPixels(mono);
    expect(antonInk).toBeGreaterThan(TOFU_MAX);
    expect(monoInk).toBeGreaterThan(TOFU_MAX);
    expect(Math.abs(antonInk - monoInk)).toBeGreaterThan(500);
  });

  it("paints outline and highlight", async () => {
    const document = createDocument({ height: 200, width: 640 });
    document.background = { color: "#ffffff", type: "solid" };
    const plain = heading("anton");
    const outlined: TextElement = {
      ...plain,
      highlight: { color: "#ffd60a", paddingEm: 0.2, radiusEm: 0.1 },
      stroke: { color: "#ff0000", widthEm: 0.08 },
    };
    document.elements = [plain];
    const plainInk = await inkPixels(await renderPagePng(document));
    document.elements = [outlined];
    const effectInk = await inkPixels(await renderPagePng(document));
    expect(effectInk).toBeGreaterThan(plainInk);
  });
});

// The height of the band of rows that have ink, in px
const inkHeight = async (png: Uint8Array): Promise<number> => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let top = -1;
  let bottom = -1;
  for (let i = 0; i < data.length; i += info.channels) {
    if ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0) < 250 * 3) {
      const row = Math.floor(i / info.channels / info.width);
      top = top === -1 ? row : top;
      bottom = row;
    }
  }
  return top === -1 ? 0 : bottom - top + 1;
};

// Every face in public/catalog-fonts, by catalog id and weight
const BUNDLED_FACES = [
  ["anton", 400],
  ["bebas-neue", 400],
  ["inter", 400],
  ["inter", 700],
  ["jetbrains-mono", 400],
  ["oswald", 400],
  ["roboto", 400],
  ["roboto", 700],
] as const;

describe("export_png with every bundled face", () => {
  // opentype.js 2.0 throws while shaping Inter, Oswald and Roboto (an
  // unsupported ccmp lookup), which took the whole export down (PR #8
  // review, F1). They're laid out glyph by glyph instead.
  it.each(BUNDLED_FACES)(
    "draws multi-letter text in %s %i",
    async (fontId, weight) => {
      const document = createDocument({ height: 200, width: 900 });
      document.background = { color: "#ffffff", type: "solid" };
      document.elements = [
        { ...heading(fontId), text: "Hello Alice, ffi 42", weight },
      ];
      const ink = await inkPixels(await renderPagePng(document));
      expect(ink).toBeGreaterThan(400);
    }
  );

  it("draws a default table, whose font is Inter", async () => {
    const table = buildTable(
      {
        rows: [
          ["Name", "Score"],
          ["Alice", "42"],
        ],
        type: "table",
      },
      PAGE
    );
    const document = createDocument(PAGE);
    document.background = { color: "#ffffff", type: "solid" };
    document.elements = [table];
    const ink = await inkPixels(await renderPagePng(document));
    expect(ink).toBeGreaterThan(200);
  });
});

describe("export_png auto-width text", () => {
  // Without a width, text is auto-width and its width is an estimate at
  // 0.5 em a letter. JetBrains Mono is 0.6 em, so the estimate is short,
  // and the export wrapped "HELLO WORLD" onto two lines (PR #8 review, F4).
  it("keeps auto-width text on one line, as the editor does", async () => {
    const element = buildText(
      {
        color: "#111111",
        font: "jetbrains-mono",
        fontSize: 100,
        text: "HELLO WORLD",
        type: "text",
        x: 20,
        y: 20,
      },
      PAGE
    );
    expect(element).toMatchObject({ autoWidth: true });
    const document = createDocument(PAGE);
    document.background = { color: "#ffffff", type: "solid" };
    document.elements = [element];
    const height = await inkHeight(await renderPagePng(document));
    expect(height).toBeGreaterThan(40);
    expect(height).toBeLessThan(100);
  });
});

describe("export_png rotation", () => {
  it("keeps a rotated graphic on the page (tabler:bug-filled at 32°)", async () => {
    const entry = catalogGraphic("tabler:bug-filled");
    const upright = createGraphicElement(entry, PAGE);
    const rotated: DesignElement = { ...upright, rotation: 32 };
    const atRest = await renderInk([upright]);
    const turned = await renderInk([rotated]);
    expect(atRest).toBeGreaterThan(200);
    expect(turned).toBeGreaterThan(200);
    expect(turned).toBeGreaterThan(atRest * 0.4);
    await expectTurnedAboutTopLeft(upright, renderPng);
  });

  it("rotates shapes, text and stickers around the same origin", async () => {
    const sticker = findBuiltinGraphic("sticker:arrow-bold");
    if (!sticker) {
      throw new Error("missing builtin");
    }
    const box = createBoxElement("rect", PAGE);
    const graphic = createGraphicElement(sticker, PAGE);
    const text = buildText(
      { color: "#111111", font: "anton", text: "Hi", type: "text" },
      PAGE
    );
    const results = await Promise.all(
      [box, graphic, text].map(async (element) => ({
        turned: await renderInk([{ ...element, rotation: 32 }]),
        upright: await renderInk([element]),
      }))
    );
    for (const { turned, upright } of results) {
      expect(upright).toBeGreaterThan(200);
      expect(turned).toBeGreaterThan(200);
    }
    await Promise.all(
      [box, graphic, text].map((element) =>
        expectTurnedAboutTopLeft(element, renderPng)
      )
    );
  });

  it("keeps a rotated image on the page", async () => {
    const assetId = "6f1c1b7a-3f6a-4f3e-9a51-0e9f2d2b8c11";
    const bytes = await sharp({
      create: {
        background: { alpha: 1, b: 0, g: 0, r: 200 },
        channels: 4,
        height: 120,
        width: 80,
      },
    })
      .png()
      .toBuffer();
    const image = createImageElement(
      { height: 120, id: assetId, width: 80 },
      PAGE
    );
    const images = new Map([
      [assetId, { bytes: new Uint8Array(bytes), mimeType: "image/png" }],
    ]);
    const document = createDocument(PAGE);
    document.elements = [image];
    const atRest = await inkPixels(await renderPagePng(document, images));
    document.elements = [{ ...image, rotation: 32 }];
    const turned = await inkPixels(await renderPagePng(document, images));
    expect(atRest).toBeGreaterThan(200);
    expect(turned).toBeGreaterThan(200);
    await expectTurnedAboutTopLeft(image, (elements) =>
      renderPng(elements, images)
    );
  });
});
