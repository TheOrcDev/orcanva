import { readdirSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { buildText } from "@/lib/agent/specs";
import { createDocument } from "@/lib/document/factories";
import {
  BUNDLED_FONT_FILES,
  linePathData,
  loadDocumentFonts,
} from "@/lib/export/server-fonts";
import type { LoadedFont } from "@/lib/export/server-fonts";

const PAGE = { height: 200, width: 900 };

const faceFor = async (font: string): Promise<LoadedFont> => {
  const document = createDocument(PAGE);
  document.elements = [buildText({ font, text: "x", type: "text" }, PAGE)];
  const fonts = await loadDocumentFonts(document);
  const [face] = fonts.values();
  if (!face) {
    throw new Error(`no face for ${font}`);
  }
  return face;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("bundled faces", () => {
  it("lists exactly the fonts in public/catalog-fonts", () => {
    const files = readdirSync(
      path.join(process.cwd(), "public", "catalog-fonts")
    ).filter((name) => name.endsWith(".ttf"));
    expect([...BUNDLED_FONT_FILES].toSorted()).toEqual(files.toSorted());
  });

  it("asks the site's /catalog-fonts only for a bundled face", async () => {
    // Bangers isn't bundled: asking the site first was a sure 404, or a 15 s
    // wait offline, before Google Fonts (PR #8 review, F3)
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 404 }));
    const document = createDocument(PAGE);
    document.elements = [
      buildText({ font: "bangers", text: "x", type: "text" }, PAGE),
    ];
    await loadDocumentFonts(document);
    const urls = fetchSpy.mock.calls.map(([input]) => String(input));
    expect(urls.filter((url) => url.includes("/catalog-fonts/"))).toEqual([]);
  });
});

const LINE = "Hello Alice, AVATAR ffi 42";
const PATH_DATA = /^[MLQCZ\d. -]+$/u;
const isPathData = (d: string) => PATH_DATA.test(d);

describe("linePathData", () => {
  // opentype.js's toPathData wrote NaN for a coordinate whose fraction is
  // tiny ("5.7e-14" + "e+2"), and librsvg dropped the rest of the line:
  // Oswald lost everything after the R of "AVATAR" here
  it("writes plain numbers where opentype.js wrote NaN", async () => {
    const face = await faceFor("oswald");
    expect(isPathData(linePathData(face, LINE, 20, 70, 56))).toBe(true);
  });

  // With opentype.js's writer, 821 of these 4,000 Oswald lines had a NaN
  it.each(["anton", "oswald", "inter"])(
    "writes only numbers for %s, at any x",
    async (font) => {
      const face = await faceFor(font);
      const bad: number[] = [];
      for (let step = 0; step < 4000; step += 1) {
        const x = step * 0.01;
        if (!isPathData(linePathData(face, LINE, x, 70, 56))) {
          bad.push(x);
        }
      }
      expect(bad).toEqual([]);
    }
  );
});
