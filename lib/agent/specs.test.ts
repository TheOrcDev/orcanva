import { describe, expect, it } from "vitest";

import {
  buildBox,
  buildGraphic,
  buildImage,
  buildLine,
  buildTable,
  buildText,
  elementSpec,
  patchElement,
  placeBox,
  summarizeElement,
  toBackground,
} from "@/lib/agent/specs";
import type { TableSpec, TextSpec } from "@/lib/agent/specs";
import { findBuiltinGraphic } from "@/lib/graphics/builtin";

const PAGE = { height: 720, width: 1280 };
const ASSET = {
  height: 500,
  id: "6f1c1b7a-3f6a-4f3e-9a51-0e9f2d2b8c11",
  width: 1000,
};

const text = (spec: Omit<TextSpec, "type">) =>
  buildText(elementSpec.parse({ ...spec, type: "text" }) as TextSpec, PAGE);

const shadowOf = (shadow: TextSpec["shadow"]) =>
  text({ fontSize: 100, shadow, text: "HI" });

describe("buildText", () => {
  it("applies the friendly style fields", () => {
    const element = text({
      color: "#ffffff",
      font: "bebas-neue",
      fontSize: 120,
      outline: { color: "#000000" },
      shadow: {},
      text: "Big title",
      uppercase: true,
    });
    expect(element).toMatchObject({
      fill: "#ffffff",
      fontId: "bebas-neue",
      fontSize: 120,
      stroke: { color: "#000000", widthEm: 0.05 },
      text: "Big title",
      type: "text",
      uppercase: true,
    });
    expect(element.type === "text" && element.shadow).toMatchObject({
      blurEm: 0.08,
      offsetXEm: 0,
      offsetYEm: 0.06,
    });
  });

  it("accepts blurEm on add and px blur converted by fontSize", () => {
    const named = text({
      fontSize: 100,
      shadow: { blurEm: 0.2, offsetXEm: 0.05, offsetYEm: 0.1 },
      text: "Hi",
    });
    expect(named).toMatchObject({
      shadow: { blurEm: 0.2, offsetXEm: 0.05, offsetYEm: 0.1 },
    });
    const friendly = text({
      fontSize: 80,
      shadow: { blur: 0.2, offsetX: 0.1, offsetY: 0.3 },
      text: "Hi",
    });
    expect(friendly).toMatchObject({
      shadow: { blurEm: 0.2, offsetXEm: 0.1, offsetYEm: 0.3 },
    });
    const fromPx = text({
      fontSize: 50,
      shadow: { blur: 10, offsetX: 20, offsetY: 15 },
      text: "Hi",
    });
    expect(fromPx).toMatchObject({
      shadow: { blurEm: 0.2, offsetXEm: 0.4, offsetYEm: 0.3 },
    });
    const fromAdvanced = text({
      advanced: { fontSize: 100 },
      fontSize: 50,
      shadow: { blur: 10, offsetX: 20, offsetY: 15 },
      text: "Hi",
    });
    expect(fromAdvanced).toMatchObject({
      fontSize: 100,
      shadow: { blurEm: 0.1, offsetXEm: 0.2, offsetYEm: 0.15 },
    });
  });

  it("reads a whole shadow in one unit, so small px offsets stay px", () => {
    // One field past the editor's range makes all three px (PR #8 review,
    // F2: these were a 10 px blur with a 4 em, 400 px offset)
    expect(
      shadowOf({ blur: 10, color: "#000000", offsetX: 4, offsetY: 6 })
    ).toMatchObject({
      shadow: { blurEm: 0.1, offsetXEm: 0.04, offsetYEm: 0.06 },
    });
    expect(
      shadowOf({ blur: 0, color: "#000000", offsetX: 4, offsetY: 4 })
    ).toMatchObject({
      shadow: { blurEm: 0, offsetXEm: 0.04, offsetYEm: 0.04 },
    });
    // At the editor's limits it is still em
    expect(
      shadowOf({ blur: 1, color: "#000000", offsetX: -0.5, offsetY: 0.5 })
    ).toMatchObject({
      shadow: { blurEm: 1, offsetXEm: -0.5, offsetYEm: 0.5 },
    });
    // Named em fields are never converted, even beside px ones
    expect(
      shadowOf({ blur: 10, color: "#000000", offsetYEm: 0.2 })
    ).toMatchObject({
      shadow: { blurEm: 0.1, offsetYEm: 0.2 },
    });
  });

  it("centres by default and honours explicit x/y", () => {
    const centred = text({ text: "Hi" });
    if (centred.type !== "text") {
      throw new Error("expected text");
    }
    expect(centred.autoWidth).toBe(true);
    expect(centred.x).toBeCloseTo((PAGE.width - centred.width) / 2);
    expect(centred.width).toBeLessThan(PAGE.width * 0.8);
    const placed = text({ text: "Hi", x: 10, y: 20 });
    expect(placed).toMatchObject({ x: 10, y: 20 });
  });

  it("uses an explicit wrap width when the spec sets one", () => {
    const element = text({ text: "Hi", width: 500 });
    expect(element).toMatchObject({ autoWidth: false, width: 500 });
  });

  it("rejects unknown fonts and unknown advanced fields", () => {
    expect(() => text({ font: "comic-sans", text: "Hi" })).toThrow(
      /Unknown font/u
    );
    expect(() => text({ advanced: { colour: "#fff" }, text: "Hi" })).toThrow(
      /Unknown field/u
    );
  });

  it("passes known advanced fields through", () => {
    const element = text({ advanced: { curve: 40 }, text: "Hi" });
    expect(element.type === "text" && element.curve).toBe(40);
  });
});

describe("placement", () => {
  it("puts boxes in the corners with a margin", () => {
    const size = { height: 100, width: 200 };
    expect(placeBox("top-left", size, PAGE)).toEqual({ x: 36, y: 36 });
    expect(placeBox("bottom-right", size, PAGE)).toEqual({
      x: 1280 - 200 - 36,
      y: 720 - 100 - 36,
    });
  });

  it("places a box by keyword", () => {
    const box = buildBox(
      { height: 100, place: "top-right", type: "rect", width: 200 },
      PAGE
    );
    expect(box).toMatchObject({ x: 1280 - 200 - 36, y: 36 });
  });
});

describe("shapes, lines, graphics and images", () => {
  it("builds a line from two points", () => {
    const line = buildLine(
      { type: "arrow", x1: 100, x2: 400, y1: 50, y2: 150 },
      PAGE
    );
    expect(line).toMatchObject({
      points: [0, 0, 300, 100],
      type: "arrow",
      x: 100,
      y: 50,
    });
  });

  it("sizes a graphic by its longer side and recolours it", () => {
    const entry = findBuiltinGraphic("sticker:arrow-bold");
    if (!entry) {
      throw new Error("missing builtin");
    }
    const graphic = buildGraphic(
      { colors: ["#00ff00"], graphic: entry.id, size: 300, type: "graphic" },
      entry,
      PAGE
    );
    if (graphic.type !== "graphic") {
      throw new Error("not a graphic");
    }
    expect(Math.max(graphic.width, graphic.height)).toBeCloseTo(300);
    expect(graphic.palette[0]).toBe("#00ff00");
    expect(summarizeElement(graphic).layers).toMatch(/vector layers/u);
  });

  it("keeps an image's aspect when given one side", () => {
    const image = buildImage(
      { source: "/tmp/x.png", type: "image", width: 400 },
      ASSET,
      PAGE
    );
    expect(image).toMatchObject({ assetId: ASSET.id, height: 200, width: 400 });
  });

  it("paints a box and can leave it with no fill", () => {
    const filled = buildBox(
      { fill: "#00ff00", stroke: "#000000", strokeWidth: 6, type: "rect" },
      PAGE
    );
    expect(filled).toMatchObject({
      fill: "#00ff00",
      stroke: "#000000",
      strokeWidth: 6,
      type: "rect",
    });
    const hollow = buildBox({ fill: null, type: "ellipse" }, PAGE);
    expect(hollow).toMatchObject({ fill: null, type: "ellipse" });
  });
});

const table = (spec: Omit<TableSpec, "type">) =>
  buildTable(elementSpec.parse({ ...spec, type: "table" }) as TableSpec, PAGE);

describe("tables", () => {
  it("builds a table from rows of text, padding short rows", () => {
    const element = table({
      columnWidths: [2, 1],
      rows: [["Plan", "Price"], ["Pro"], ["Team", "$20", "extra"]],
      stripeFill: "#eeeeee",
    });
    if (element.type !== "table") {
      throw new Error("Expected a table");
    }
    expect(element.cells.map((row) => row.map((cell) => cell.text))).toEqual([
      ["Plan", "Price", ""],
      ["Pro", "", ""],
      ["Team", "$20", "extra"],
    ]);
    expect(element.columns).toEqual([2, 1, 1]);
    expect(element.stripeFill).toBe("#eeeeee");
    expect(element.header).toBe(true);
  });

  it("places, styles and checks a table like other elements", () => {
    const element = table({
      borders: "horizontal",
      fill: null,
      place: "top-left",
      rows: [["A"]],
      width: 400,
    });
    expect(element).toMatchObject({
      borders: "horizontal",
      fill: null,
      width: 400,
      x: 36,
      y: 36,
    });
    expect(() => table({ font: "nope", rows: [["A"]] })).toThrow(/font/u);
    expect(() => table({ advanced: { cellz: [] }, rows: [["A"]] })).toThrow(
      /Unknown field/u
    );
  });
});

describe("patchElement", () => {
  it("accepts shadow blur/offset aliases and px, converting to em", () => {
    const element = text({ fontSize: 80, shadow: {}, text: "Hi" });
    const friendly = patchElement(element, {
      shadow: { blur: 0.2, color: "#000000", offsetX: 0.1, offsetY: 0.3 },
    });
    expect(friendly).toMatchObject({
      shadow: { blurEm: 0.2, offsetXEm: 0.1, offsetYEm: 0.3 },
    });
    const canonical = patchElement(element, {
      shadow: {
        blurEm: 0.15,
        color: "#111111",
        offsetXEm: 0.02,
        offsetYEm: 0.04,
      },
    });
    expect(canonical).toMatchObject({
      shadow: { blurEm: 0.15, offsetXEm: 0.02, offsetYEm: 0.04 },
    });
    const fromPx = patchElement(element, {
      shadow: { blur: 8, color: "#000000", offsetX: 16, offsetY: 24 },
    });
    expect(fromPx).toMatchObject({
      shadow: { blurEm: 0.1, offsetXEm: 0.2, offsetYEm: 0.3 },
    });
  });

  it("takes outline width and highlight padding in em, or px by font size", () => {
    const element = text({ fontSize: 80, text: "Hi" });
    expect(
      patchElement(element, {
        highlight: { color: "#ffd60a", padding: 0.3, radiusEm: 0.1 },
        stroke: { color: "#000000", width: 0.08 },
      })
    ).toMatchObject({
      highlight: { paddingEm: 0.3 },
      stroke: { widthEm: 0.08 },
    });
    const fromPx = patchElement(element, {
      highlight: { color: "#ffd60a", padding: 16, radiusEm: 0.1 },
      stroke: { color: "#000000", width: 8 },
    });
    expect(fromPx).toMatchObject({
      highlight: { paddingEm: 0.2 },
      stroke: { widthEm: 0.1 },
    });
    expect(fromPx).not.toHaveProperty("stroke.width");
    expect(fromPx).not.toHaveProperty("highlight.padding");
    // The em name wins when both are given
    expect(
      patchElement(element, {
        stroke: { color: "#000000", width: 8, widthEm: 0.02 },
      })
    ).toMatchObject({ stroke: { widthEm: 0.02 } });
  });

  it("reads a patched shadow in one unit", () => {
    const element = text({ fontSize: 100, text: "HI" });
    expect(
      patchElement(element, {
        shadow: { blur: 8, color: "#000000", offsetX: 0, offsetY: 4 },
      })
    ).toMatchObject({
      shadow: { blurEm: 0.08, offsetXEm: 0, offsetYEm: 0.04 },
    });
  });

  it("converts px by the font size the same patch sets", () => {
    const element = text({ fontSize: 80, text: "Hi" });
    expect(
      patchElement(element, {
        fontSize: 160,
        shadow: { blur: 16, color: "#000000", offsetX: 0, offsetY: 32 },
      })
    ).toMatchObject({
      fontSize: 160,
      shadow: { blurEm: 0.1, offsetXEm: 0, offsetYEm: 0.2 },
    });
  });

  it("clears text effects with null", () => {
    const element = patchElement(text({ fontSize: 80, text: "Hi" }), {
      shadow: { blurEm: 0.1, color: "#000000", offsetXEm: 0, offsetYEm: 0.1 },
      stroke: { color: "#000000", widthEm: 0.05 },
    });
    expect(
      patchElement(element, { highlight: null, shadow: null, stroke: null })
    ).toMatchObject({ highlight: null, shadow: null, stroke: null });
  });

  it("keeps image and frame shadows in pixels", () => {
    const image = buildImage(
      { source: "https://example.com/x.png", type: "image", width: 400 },
      ASSET,
      PAGE
    );
    expect(
      patchElement(image, {
        shadow: { blur: 8, color: "#000000", offsetX: 16, offsetY: 24 },
      })
    ).toMatchObject({
      shadow: { blur: 8, offsetX: 16, offsetY: 24 },
    });
  });

  it("changes fields and refuses id/type changes and bad values", () => {
    const box = buildBox({ type: "rect" }, PAGE);
    expect(patchElement(box, { fill: "#123456" })).toMatchObject({
      fill: "#123456",
      id: box.id,
    });
    expect(patchElement(box, { fill: null })).toMatchObject({ fill: null });
    expect(() => patchElement(box, { type: "ellipse" })).toThrow(/type/u);
    expect(() => patchElement(box, { opacity: 5 })).toThrow();
    expect(() => patchElement(box, { fontSize: 5 })).toThrow(/Unknown field/u);
  });

  it("refuses an id or type in a new element's advanced fields", () => {
    const box = buildBox({ type: "rect" }, PAGE);
    expect(() =>
      buildBox({ advanced: { id: box.id }, type: "rect" }, PAGE)
    ).toThrow(/Can't set id/u);
    expect(() =>
      buildText({ advanced: { type: "rect" }, text: "Hi", type: "text" }, PAGE)
    ).toThrow(/Can't set type/u);
  });
});

describe("toBackground", () => {
  it("spreads gradient stops evenly", () => {
    expect(
      toBackground({ gradient: { colors: ["#000", "#888", "#fff"] } })
    ).toEqual({
      angle: 90,
      stops: [
        { color: "#000", offset: 0 },
        { color: "#888", offset: 0.5 },
        { color: "#fff", offset: 1 },
      ],
      type: "linear",
    });
  });
});
