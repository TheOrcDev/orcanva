import { readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { buildTable, buildText } from "@/lib/agent/specs";
import {
  createBoxElement,
  createDocument,
  createGraphicElement,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { DesignElement, TextElement } from "@/lib/document/schema";
import { pngSize } from "@/lib/export/png-size";
import { elementTransform, renderPagePng } from "@/lib/export/server-png";
import { findBuiltinGraphic } from "@/lib/graphics/builtin";
import { catalogIndexSchema, shardFile } from "@/lib/graphics/catalog-data";
import { CATALOG_VERSION } from "@/lib/graphics/catalog-version";
import { graphicArtSchema } from "@/lib/graphics/entry";
import type { GraphicEntry } from "@/lib/graphics/entry";
import {
  mockupRasterSize,
  readDeviceLayers,
  renderMockupPng,
  UnreadablePictureError,
} from "@/lib/mockups/raster";
import type { DeviceLayers } from "@/lib/mockups/raster";

// sharp, watched for the page's SVG: what renderPagePng rasterizes
const pageSvgs = vi.hoisted((): string[] => []);
vi.mock(import("sharp"), async (importOriginal) => {
  const original = await importOriginal();
  const real = original.default;
  const watched = (...args: Parameters<typeof real>) => {
    const [input] = args;
    if (Buffer.isBuffer(input) && input.subarray(0, 5).toString() === "<svg ") {
      pageSvgs.push(input.toString());
    }
    return real(...args);
  };
  return { default: Object.assign(watched, real) };
});

vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => (id === TEST_PHONE.id ? TEST_PHONE : undefined),
}));

// The device drawing itself is tested in lib/mockups and
// server-png-mockups.test.ts; here it's solid red, and the layers are
// never read
const LAYER = { data: Buffer.alloc(0), height: 1000, width: 600 };
const LAYERS: DeviceLayers = { base: LAYER, mask: LAYER, overlay: LAYER };
vi.mock(import("@/lib/mockups/raster"), async (importOriginal) => ({
  ...(await importOriginal()),
  readDeviceLayers: vi.fn(() => Promise.resolve(LAYERS)),
  renderMockupPng: vi.fn(() =>
    sharp({
      create: {
        background: "#ff0000",
        channels: 4,
        height: 1000,
        width: 600,
      },
    })
      .png()
      .toBuffer()
  ),
  resizeLayers: vi.fn((layers: DeviceLayers) => Promise.resolve(layers)),
}));

const RED = [255, 0, 0];

const ASSET = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

// readDeviceLayers is mocked, so the device files are never read
const readNothing = () => Promise.resolve(new Uint8Array());

// A page with one red 100x20 box at (200, 100), turned by `rotation`
const turnedBox = (rotation: number) => {
  const page = { height: 800, width: 800 };
  const document = createDocument(page);
  document.elements = [
    {
      ...createBoxElement("rect", page),
      fill: "#ff0000",
      height: 20,
      rotation,
      width: 100,
      x: 200,
      y: 100,
    },
  ];
  return document;
};

const pixelAt = async (png: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [data[offset], data[offset + 1], data[offset + 2]];
};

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

  it("draws a mockup with its picture over its box", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const assetId = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    const mockup = createMockupElement(page, TEST_PHONE, assetId);
    document.elements = [mockup];
    const readDeviceFile = vi.fn(() => Promise.resolve(new Uint8Array()));
    const png = await renderPagePng(
      document,
      new Map([[assetId, photo]]),
      readDeviceFile
    );
    expect(readDeviceLayers).toHaveBeenCalledWith(
      TEST_PHONE,
      readDeviceFile,
      mockupRasterSize(TEST_PHONE.size, mockup)
    );
    expect(renderMockupPng).toHaveBeenCalledWith({
      crop: null,
      device: TEST_PHONE,
      layers: LAYERS,
      photo: Buffer.from(photo.bytes),
    });
    expect(await pixelAt(png, 640, 360)).toEqual([255, 0, 0]);
    // Outside the box is the page
    expect(await pixelAt(png, 10, 10)).toEqual([255, 255, 255]);
  });

  it("turns an element about its top-left corner, as the editor does", async () => {
    const flat = await renderPagePng(turnedBox(0));
    expect(await pixelAt(flat, 250, 110)).toEqual(RED);
    const turned = await renderPagePng(turnedBox(90));
    // 90° clockwise about (200, 100): x 180..200, y 100..200
    expect(await pixelAt(turned, 190, 150)).toEqual(RED);
    expect(await pixelAt(turned, 250, 110)).toEqual([255, 255, 255]);
  });

  it("fails, naming the mockup, for a picture it can't decode", async () => {
    vi.mocked(renderMockupPng).mockRejectedValueOnce(
      new UnreadablePictureError(
        new Error("Input buffer contains unsupported image format")
      )
    );
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([60, 104]), mimeType: "image/png" };
    const mockup = createMockupElement(page, TEST_PHONE, ASSET);
    document.elements = [mockup];
    await expect(
      renderPagePng(document, new Map([[ASSET, photo]]), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("${TEST_PHONE.label}"): its picture couldn't be decoded (Input buffer contains unsupported image format)`
    );
  });

  it("fails, naming the mockup, for a picture that wasn't read", async () => {
    vi.mocked(renderMockupPng).mockClear();
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const mockup = {
      ...createMockupElement(page, TEST_PHONE, ASSET),
      name: "Hero phone",
    };
    document.elements = [mockup];
    await expect(
      renderPagePng(document, new Map(), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("Hero phone"): its picture (asset ${ASSET}) couldn't be read`
    );
    expect(renderMockupPng).not.toHaveBeenCalled();
  });

  it("fails, naming the mockup, when the device's files can't be read for its picture", async () => {
    vi.mocked(readDeviceLayers).mockRejectedValueOnce(
      new Error("Couldn't load mockup-files/test/base.webp (404)")
    );
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const mockup = createMockupElement(page, TEST_PHONE, ASSET);
    document.elements = [mockup, { ...mockup, id: "copy", x: 10 }];
    await expect(
      renderPagePng(document, new Map([[ASSET, photo]]), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("${TEST_PHONE.label}") (and 1 more): the ${TEST_PHONE.label} device art couldn't be read (Couldn't load mockup-files/test/base.webp (404))`
    );
  });

  it("draws a grey box when the device's files can't be read for an empty mockup", async () => {
    vi.mocked(readDeviceLayers).mockRejectedValueOnce(new Error("ENOENT"));
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [createMockupElement(page, TEST_PHONE)];
    const png = await renderPagePng(document, new Map(), readNothing);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box for a device it doesn't know, even with a picture it can't read", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [
      { ...createMockupElement(page, TEST_PHONE, ASSET), deviceId: "tablet" },
    ];
    const png = await renderPagePng(document, new Map(), readNothing);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box for a device it doesn't know", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [
      { ...createMockupElement(page, TEST_PHONE), deviceId: "tablet" },
    ];
    const png = await renderPagePng(document);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box when it has no way to read device files", async () => {
    vi.mocked(renderMockupPng).mockClear();
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [createMockupElement(page, TEST_PHONE)];
    const png = await renderPagePng(document);
    expect(renderMockupPng).not.toHaveBeenCalled();
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("puts a picture in the page's SVG once however many images show it", async () => {
    // 20×10: red on the left half, blue on the right
    const photo = await sharp({
      create: { background: "#ff0000", channels: 3, height: 10, width: 20 },
    })
      .composite([
        {
          input: {
            create: {
              background: "#0000ff",
              channels: 3,
              height: 10,
              width: 10,
            },
          },
          left: 10,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    const page = { height: 400, width: 800 };
    const asset = {
      height: 10,
      id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
      width: 20,
    };
    const image = createImageElement(asset, page);
    const document = createDocument(page);
    document.elements = [
      { ...image, height: 50, width: 100, x: 0, y: 0 },
      { ...image, height: 100, id: "big", width: 200, x: 0, y: 100 },
      // The right half, stretched over the box
      {
        ...image,
        crop: { height: 1, width: 0.5, x: 0.5, y: 0 },
        height: 50,
        id: "cropped",
        width: 100,
        x: 300,
        y: 0,
      },
      {
        ...image,
        flipX: true,
        height: 50,
        id: "flipped",
        width: 100,
        x: 500,
        y: 0,
      },
      {
        ...image,
        height: 50,
        id: "turned",
        rotation: 90,
        width: 100,
        x: 700,
        y: 0,
      },
      {
        ...createBoxElement("rect", page),
        fill: "#000000",
        height: 20,
        width: 20,
        x: 300,
        y: 300,
      },
      {
        ...image,
        height: 50,
        id: "faded",
        opacity: 0.5,
        width: 100,
        x: 300,
        y: 280,
      },
    ];
    pageSvgs.length = 0;
    const png = await renderPagePng(
      document,
      new Map([[asset.id, { bytes: photo, mimeType: "image/png" }]])
    );
    const BLUE = [0, 0, 255];
    expect(await pixelAt(png, 25, 25)).toEqual(RED);
    expect(await pixelAt(png, 75, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 90, 150)).toEqual(RED);
    expect(await pixelAt(png, 110, 150)).toEqual(BLUE);
    expect(await pixelAt(png, 305, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 395, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 525, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 575, 25)).toEqual(RED);
    // Turned 90° about its top-left corner: x 650..700, y 0..100
    expect(await pixelAt(png, 675, 25)).toEqual(RED);
    expect(await pixelAt(png, 675, 75)).toEqual(BLUE);
    expect(await pixelAt(png, 725, 25)).toEqual([255, 255, 255]);
    // Half see-through over white, and over the black square
    const faded = await pixelAt(png, 310, 290);
    expect(faded.map((value) => Math.round(value / 8))).toEqual([32, 16, 16]);
    const overBlack = await pixelAt(png, 310, 310);
    expect(overBlack.map((value) => Math.round(value / 8))).toEqual([16, 0, 0]);
    const [svg = ""] = pageSvgs;
    expect(svg.split("data:image/png;base64,")).toHaveLength(2);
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

  // Mockups (their composites in <defs>) and shaped text (glyph paths) meet
  // in one page's SVG
  it("draws shaped text and a mockup on the same page", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.background = { color: "#ffffff", type: "solid" };
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const mockup = createMockupElement(page, TEST_PHONE, ASSET);
    document.elements = [heading("anton"), mockup];
    pageSvgs.length = 0;
    const png = await renderPagePng(
      document,
      new Map([[ASSET, photo]]),
      readNothing
    );
    const [svg] = pageSvgs;
    expect(svg).toContain('fill="#111111"');
    expect(svg).toMatch(/<path d="[^"]+" fill="#111111"/u);
    expect(svg).not.toContain("<text");
    expect(svg).toContain("<image");
    const centre = await pixelAt(
      png,
      Math.round(mockup.x + mockup.width / 2),
      Math.round(mockup.y + mockup.height / 2)
    );
    expect(centre).toEqual(RED);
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
