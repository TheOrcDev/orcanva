import { describe, expect, it } from "vitest";

import {
  formatScorecard,
  parsePdfimages,
  parsePdfinfo,
  pdfProblems,
  pixelProblems,
  qpdfProblems,
  zipProblems,
} from "@/lib/quality/format-gates";
import type {
  PdfExpectation,
  ToolResult,
  ZipEntryExpectation,
} from "@/lib/quality/format-gates";

const ok = (command: string, output: string): ToolResult => ({
  code: 0,
  command,
  output,
});

const QPDF_CLEAN = `checking a.pdf
PDF Version: 1.4
File is not encrypted
File is not linearized
No syntax or stream encoding errors found; the file may still contain
errors that qpdf cannot detect
`;

const PDFINFO = `Title:           Résumé — 日本語 🎨
Producer:        Orcanva
Pages:           2
Page    1 size:  225.75 x 117.75 pts
Page    2 size:  12 x 3072 pts
PDF version:     1.4
`;

const PDFIMAGES = `page   num  type   width height color comp bpc  enc interp  object ID x-ppi y-ppi size ratio
--------------------------------------------------------------------------------------------
   1     0 image     301   157  rgb     3   8  jpeg   no         6  0    96    96  554B 0.4%
   2     1 image     301   157  gray    1   8  jpeg   no         9  0    69     4  332B 0.7%
`;

const PDF: PdfExpectation = {
  images: [
    { components: 3, height: 157, width: 301 },
    { components: 1, height: 157, width: 301 },
  ],
  name: "a",
  pages: [
    { height: 117.75, width: 225.75 },
    { height: 3072, width: 12 },
  ],
  title: "Résumé — 日本語 🎨",
};

const ZIP: ZipEntryExpectation[] = [
  { dateTime: [2026, 12, 15, 13, 45, 58], name: "café.png", size: 1 },
];

const pythonReport = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    badCrc: null,
    entries: [
      {
        dateTime: [2026, 12, 15, 13, 45, 58],
        flagBits: 0x8_00,
        name: "café.png",
        size: 1,
        ...overrides,
      },
    ],
  });

const zipTools = (python: string, unzipCode = 0) => ({
  bsdtar: ok("bsdtar -tf", "café.png\n"),
  python: ok("python3", python),
  unzip: { code: unzipCode, command: "unzip -tq", output: "" },
});

describe("qpdfProblems", () => {
  it("passes a clean check", () => {
    expect(qpdfProblems(ok("qpdf --check", QPDF_CLEAN))).toEqual([]);
  });

  // qpdf says "errors" in its clean line too; only WARNING lines and a
  // non-zero exit count
  it("fails a warning, even when the exit code says otherwise", () => {
    expect(
      qpdfProblems(
        ok("qpdf --check", `WARNING: a.pdf: file is damaged\n${QPDF_CLEAN}`)
      )
    ).toEqual(["qpdf: WARNING: a.pdf: file is damaged"]);
    expect(
      qpdfProblems({ code: 3, command: "qpdf --check", output: QPDF_CLEAN })
    ).toEqual(["qpdf exited 3"]);
  });

  it("fails when qpdf isn't installed, rather than skipping", () => {
    expect(
      qpdfProblems({ code: null, command: "qpdf --check", output: "ENOENT" })
    ).toEqual(["qpdf --check: not installed"]);
  });
});

describe("parsing poppler's output", () => {
  it("reads pdfinfo's title, page count and page sizes", () => {
    expect(parsePdfinfo(PDFINFO)).toEqual({
      pageCount: 2,
      pages: PDF.pages,
      title: "Résumé — 日本語 🎨",
    });
  });

  it("reads pdfimages rows", () => {
    expect(parsePdfimages(PDFIMAGES)).toEqual([
      {
        color: "rgb",
        components: 3,
        encoding: "jpeg",
        height: 157,
        page: 1,
        width: 301,
      },
      {
        color: "gray",
        components: 1,
        encoding: "jpeg",
        height: 157,
        page: 2,
        width: 301,
      },
    ]);
  });
});

describe("pdfProblems", () => {
  const info = ok("pdfinfo", PDFINFO);
  const images = ok("pdfimages -list", PDFIMAGES);

  it("passes a file read back as it was written", () => {
    expect(pdfProblems(PDF, info, images)).toEqual([]);
  });

  it("fails a title, page size or image that reads back differently", () => {
    expect(
      pdfProblems(
        {
          images: [
            { components: 3, height: 157, width: 301 },
            { components: 3, height: 157, width: 301 },
          ],
          name: "a",
          pages: [
            { height: 117.75, width: 225.75 },
            { height: 3072, width: 16 },
          ],
          title: "Other",
        },
        info,
        images
      )
    ).toEqual([
      'pdfinfo title "Résumé — 日本語 🎨", not "Other"',
      "page 2: 12 x 3072 pts, not 16 x 3072",
      "image 2: read 301x157, 1 components, jpeg, page 2; wrote 301x157, 3 components, jpeg",
    ]);
  });

  it("fails a page or an image that's missing", () => {
    const onePage = `Title: ${PDF.title}\nPages: 1\nPage    1 size:  225.75 x 117.75 pts\n`;
    const oneImage = PDFIMAGES.split("\n").slice(0, 3).join("\n");
    expect(
      pdfProblems(PDF, ok("pdfinfo", onePage), ok("pdfimages", oneImage))
    ).toEqual([
      "pdfinfo: 1 pages, not 2",
      "page 2: no size pts, not 12 x 3072",
      "pdfimages: 1 images, not 2",
    ]);
  });

  it("fails when poppler isn't installed", () => {
    expect(
      pdfProblems(PDF, info, { code: null, command: "pdfimages", output: "" })
    ).toEqual(["pdfimages: not installed"]);
  });

  it("fails a file pdfinfo can't open", () => {
    expect(
      pdfProblems(
        PDF,
        { code: 1, command: "pdfinfo", output: "Syntax Error" },
        images
      )
    ).toEqual(["pdfinfo exited 1: Syntax Error"]);
  });
});

describe("pixelProblems", () => {
  it("allows rounding, not a different picture", () => {
    expect(pixelProblems("a", [50, 102, 204], [51, 100, 204])).toEqual([]);
    expect(pixelProblems("a", [106, 106, 106], [255, 255, 255])).toEqual([
      "a: rendered centre pixel 255,255,255, the JPEG's is 106,106,106",
    ]);
  });
});

describe("zipProblems", () => {
  it("passes an archive every reader agrees with", () => {
    expect(zipProblems(ZIP, zipTools(pythonReport()))).toEqual([]);
  });

  it("fails a bad CRC, a wrong date, a cleared UTF-8 flag and unzip's error", () => {
    const bad = JSON.stringify({
      badCrc: "café.png",
      entries: [
        {
          dateTime: [2026, 12, 15, 13, 46, 54],
          flagBits: 0,
          name: "café.png",
          size: 1,
        },
      ],
    });
    expect(zipProblems(ZIP, zipTools(bad, 2))).toEqual([
      "unzip -t exited 2: ",
      "python zipfile: bad CRC-32 in café.png",
      "café.png: dated 2026-12-15-13-46-54, not 2026-12-15-13-45-58",
      "café.png: UTF-8 name flag (bit 11) not set",
    ]);
  });

  it("fails a name or size that reads back differently", () => {
    expect(
      zipProblems(ZIP, zipTools(pythonReport({ name: "caf├⌐.png", size: 2 })))
    ).toEqual([
      'entry 1: name "caf├⌐.png", not "café.png"',
      "café.png: 2 bytes, not 1",
    ]);
  });

  it("fails an entry a reader doesn't list", () => {
    expect(
      zipProblems(ZIP, {
        ...zipTools(JSON.stringify({ badCrc: null, entries: [] })),
        bsdtar: ok("bsdtar -tf", ""),
      })
    ).toEqual([
      "bsdtar: 0 entries (exit 0), not 1",
      "python zipfile: 0 entries, not 1",
    ]);
  });

  it("fails when Python can't read the archive at all", () => {
    expect(zipProblems(ZIP, zipTools("Traceback: BadZipFile")).at(-1)).toBe(
      "python zipfile: Traceback: BadZipFile"
    );
  });

  // A clean-looking report doesn't outvote the exit code: Python can print
  // its JSON and still fail after it
  it("fails when Python exits non-zero, whatever it printed", () => {
    expect(
      zipProblems(ZIP, {
        ...zipTools(pythonReport()),
        python: {
          code: 1,
          command: "python3",
          output: `${pythonReport()}\nTraceback (most recent call last):\nOSError: [Errno 5] Input/output error\n`,
        },
      })
    ).toEqual([
      "python zipfile exited 1: OSError: [Errno 5] Input/output error",
    ]);
  });

  it("fails when a reader isn't installed", () => {
    expect(
      zipProblems(ZIP, {
        ...zipTools(pythonReport()),
        bsdtar: { code: null, command: "bsdtar -tf", output: "" },
      })
    ).toEqual(["bsdtar -tf: not installed"]);
  });
});

describe("formatScorecard", () => {
  it("lists each file, then every problem", () => {
    expect(
      formatScorecard([
        { name: "a.pdf", problems: [] },
        { name: "b.zip", problems: ["bad CRC"] },
      ])
    ).toBe(
      "| File | Result |\n| --- | --- |\n| a.pdf | pass |\n| b.zip | FAIL (1) |\n\nFailing:\n- b.zip: bad CRC"
    );
  });
});
