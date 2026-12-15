import { describe, expect, it } from "vitest";

import { MAX_CANVAS_SIZE, MIN_CANVAS_SIZE } from "@/lib/document/schema";
import { PT_PER_PX, jpegInfo, pdfParts } from "@/lib/export/pdf";

// The start of a JPEG: SOI, an APP0, and a baseline frame header saying
// its size; `tag` makes each one tell apart
const fakeJpeg = (width: number, height: number, tag: number): Uint8Array =>
  new Uint8Array([
    0xff,
    0xd8,
    // APP0, 16 bytes
    0xff,
    0xe0,
    0x00,
    0x10,
    ...Array.from({ length: 14 }, () => tag),
    // SOF0: length 17, precision 8, height, width, 3 components
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    Math.floor(height / 256),
    height % 256,
    Math.floor(width / 256),
    width % 256,
    0x03,
    ...Array.from({ length: 9 }, () => 0),
    0xff,
    0xd9,
  ]);

const HIGH_BYTE = /[\u0080-\u00FF]/gu;

const text = (parts: readonly Uint8Array[]): string => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  // latin1 keeps one character per byte, so offsets are string indexes
  return new TextDecoder("latin1").decode(out);
};

describe("jpegInfo", () => {
  it("reads the size and components from the frame header", () => {
    expect(jpegInfo(fakeJpeg(2160, 2700, 1))).toEqual({
      components: 3,
      height: 2700,
      width: 2160,
    });
  });

  // ITU-T T.81, B.1.1.3 and Table B.1: TEM (FF01) and RST0–7 (FFD0–FFD7)
  // have no length. libjpeg reads such a file; the old parser took the next
  // two bytes as a length and lost its place.
  it("steps over markers that stand alone", () => {
    const jpeg = fakeJpeg(640, 480, 1);
    const withStandalone = new Uint8Array([
      ...jpeg.subarray(0, 2),
      0xff,
      0x01,
      0xff,
      0xd0,
      0xff,
      0xd7,
      ...jpeg.subarray(2),
    ]);
    expect(jpegInfo(withStandalone)).toEqual({
      components: 3,
      height: 480,
      width: 640,
    });
  });

  // T.81, B.2.1: the frame header comes before the first scan (SOS, FFDA),
  // and EOI (FFD9) ends the image; neither has a length to skip, so a frame
  // header after either is not this image's
  it("stops at the end of the image or its first scan", () => {
    const frame = [...fakeJpeg(640, 480, 1).subarray(2)];
    const endOfImage = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 2, ...frame]);
    const scan = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, ...frame]);
    expect(() => jpegInfo(endOfImage)).toThrow("JPEG without a frame header");
    expect(() => jpegInfo(scan)).toThrow("JPEG without a frame header");
  });

  // SOI (FFD8) stands alone too (Table B.1); a repeated one is skipped, not
  // read as a length
  it("steps over a repeated start of image", () => {
    const jpeg = fakeJpeg(640, 480, 1);
    const repeated = new Uint8Array([0xff, 0xd8, ...jpeg]);
    expect(jpegInfo(repeated)).toEqual({
      components: 3,
      height: 480,
      width: 640,
    });
  });

  it("refuses what isn't a JPEG", () => {
    expect(() => jpegInfo(new Uint8Array([0x89, 0x50]))).toThrow("Not a JPEG");
  });
});

describe("pdfParts", () => {
  const pages = [
    { height: 1012.5, jpeg: fakeJpeg(2160, 2700, 1), width: 810 },
    { height: 1012.5, jpeg: fakeJpeg(2160, 2700, 2), width: 810 },
    { height: 540, jpeg: fakeJpeg(1920, 1080, 3), width: 960 },
  ];
  const pdf = text(pdfParts(pages, { title: "Carousel ✨" }));

  it("points every cross-reference entry at its object", () => {
    const startxref = Number(
      /startxref\n(?<offset>\d+)\n%%EOF\n$/u.exec(pdf)?.groups?.offset
    );
    expect(pdf.slice(startxref, startxref + 5)).toBe("xref\n");
    const count = /xref\n0 (?<count>\d+)\n/u.exec(pdf)?.groups?.count;
    expect(Number(count)).toBe(4 + pages.length * 3);
    const entries = pdf
      .slice(startxref)
      .split("\n")
      .filter((line) => line.endsWith(" 00000 n "));
    expect(entries).toHaveLength(Number(count) - 1);
    for (const [index, entry] of entries.entries()) {
      const offset = Number(entry.slice(0, 10));
      expect(pdf.slice(offset, offset + 20)).toMatch(
        new RegExp(`^${index + 1} 0 obj\\n`, "u")
      );
    }
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf).toMatch(/trailer\n<< \/Size 13 \/Root 1 0 R \/Info 3 0 R >>/u);
  });

  it("sizes each page in points and fills it with its image", () => {
    const boxes = [
      ...pdf.matchAll(
        /\/MediaBox \[0 0 (?<width>[\d.]+) (?<height>[\d.]+)\]/gu
      ),
    ];
    expect(boxes.map((box) => [box.groups?.width, box.groups?.height])).toEqual(
      [
        ["810", "1012.5"],
        ["810", "1012.5"],
        ["960", "540"],
      ]
    );
    expect(pdf).toContain("q\n810 0 0 1012.5 0 0 cm\n/Im0 Do\nQ\n");
    expect(pdf).toContain(
      "/Width 2160 /Height 2700 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"
    );
  });

  it("keeps the pages in order, each with its own image", () => {
    expect(pdf).toContain("/Kids [4 0 R 7 0 R 10 0 R] /Count 3");
    for (const [index, page] of pages.entries()) {
      const id = 4 + index * 3;
      expect(pdf).toContain(`/XObject << /Im0 ${id + 2} 0 R >>`);
      const start = pdf.indexOf(`${id + 2} 0 obj\n`);
      const stream = pdf.indexOf("stream\n", start) + "stream\n".length;
      // The JPEG's bytes as they came, tagged with the page's number
      expect(pdf.codePointAt(stream + 6)).toBe(index + 1);
      expect(pdf.slice(stream, stream + page.jpeg.length).length).toBe(
        page.jpeg.length
      );
    }
  });

  // ISO 32000-1, 7.5.2: a comment line of at least four bytes over 127
  // right after the header tells transfer tools the file is binary
  it("marks the file as binary", () => {
    const comment = pdf.slice("%PDF-1.4\n".length, pdf.indexOf("\n", 9));
    expect(comment.startsWith("%")).toBe(true);
    // latin1 decoding: each byte over 127 is one character in U+0080–U+00FF
    const high = comment.match(HIGH_BYTE) ?? [];
    expect(high.length).toBeGreaterThanOrEqual(4);
  });

  // ISO 32000-1, 7.3.8.1: /Length counts the bytes after "stream" and its
  // end-of-line; an end-of-line should follow the data, before "endstream",
  // and isn't counted. The page content streams used to run straight into
  // "endstream" (their last data byte was the newline).
  it("gives every stream the length of its bytes", () => {
    const streams = [...pdf.matchAll(/\/Length (?<length>\d+) >>\nstream\n/gu)];
    expect(streams).toHaveLength(pages.length * 2);
    for (const stream of streams) {
      const start = (stream.index ?? 0) + stream[0].length;
      const length = Number(stream.groups?.length);
      expect(pdf.slice(start + length, start + length + 10)).toBe(
        "\nendstream"
      );
    }
  });

  it("names the document in UTF-16", () => {
    expect(pdf).toMatch(/\/Title <FEFF004300610072006F/u);
    expect(pdf).toContain("2728>");
  });
});

// ISO 32000-1, Annex C.2 (architectural limits): a page is 3 to 14,400 units
// on each side. Orcanva's smallest and largest canvases have to fit, or a
// reader may refuse the page.
describe("page sizes", () => {
  it("keeps every canvas size Orcanva allows inside PDF's page limits", () => {
    expect(MIN_CANVAS_SIZE * PT_PER_PX).toBeGreaterThanOrEqual(3);
    expect(MAX_CANVAS_SIZE * PT_PER_PX).toBeLessThanOrEqual(14_400);
  });
});
