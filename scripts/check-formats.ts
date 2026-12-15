// Conformance of the PDF and ZIP downloads (plan 04, study the real thing).
//
//   pnpm formats:check   writes real PDFs and ZIPs with lib/export/pdf.ts
//                        and lib/export/zip.ts, reads them back with tools
//                        that share no code with them, and exits 1 when any
//                        tool disagrees with what was written
//
// Needs qpdf, poppler (pdfinfo, pdfimages, pdftoppm), Info-ZIP unzip,
// python3 and bsdtar; a missing tool fails the check rather than skipping
// it. CI installs them (.github/workflows/ci.yml, "Format conformance").
// The JPEGs come from libjpeg through sharp, so they're real encoder output,
// not hand-made bytes. The judging lives in lib/quality/format-gates.ts.
//
// Plain Node runs this, so it imports by relative path with .ts.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import sharp from "sharp";

import { PT_PER_PX, pdfParts } from "../lib/export/pdf.ts";
import { zipParts } from "../lib/export/zip.ts";
import {
  formatScorecard,
  pdfProblems,
  pixelProblems,
  qpdfProblems,
  zipProblems,
} from "../lib/quality/format-gates.ts";
import type {
  FormatCheck,
  PdfExpectation,
  ToolResult,
  ZipEntryExpectation,
} from "../lib/quality/format-gates.ts";

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

// Readers decode names into the current locale: with none set (a bare
// Ubuntu 24.04 container), bsdtar 3.7.2 skips a UTF-8 name it can't convert
// and exits 1. C.UTF-8 is built into glibc 2.35 and later.
const READER_ENV = { ...process.env, LC_ALL: "C.UTF-8" };

const run = (command: string, args: string[]): ToolResult => {
  const result = spawnSync(command, args, {
    encoding: "utf-8",
    env: READER_ENV,
  });
  const label = [command, ...args.map((arg) => path.basename(arg))].join(" ");
  if (result.error) {
    return { code: null, command: label, output: result.error.message };
  }
  return {
    code: result.status,
    command: label,
    output: `${result.stdout}${result.stderr}`,
  };
};

const join = (parts: readonly Uint8Array[]): Buffer =>
  Buffer.concat(parts.map((part) => Buffer.from(part)));

// The page's centre pixel as RGB
const centre = async (input: Buffer | string): Promise<number[]> => {
  const { data, info } = await sharp(input)
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at =
    (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) *
    info.channels;
  return [...data.subarray(at, at + 3)];
};

// Odd sizes on purpose: nothing lines up on 8 or 16
const WIDTH = 301;
const HEIGHT = 157;
const TITLE = "Résumé — 日本語 🎨";

const makeJpegs = async (): Promise<Record<string, Buffer>> => {
  const base = sharp({
    create: {
      background: "#3366cc",
      channels: 3,
      height: HEIGHT,
      width: WIDTH,
    },
  });
  const baseline = await base.clone().jpeg({ quality: 80 }).toBuffer();
  return {
    baseline,
    // A large APP1 before the frame header
    exif: await base
      .clone()
      .withMetadata({ exif: { IFD0: { Copyright: "x".repeat(4000) } } })
      .jpeg()
      .toBuffer(),
    grey: await base.clone().toColourspace("b-w").jpeg().toBuffer(),
    progressive: await base.clone().jpeg({ progressive: true }).toBuffer(),
    // TEM, a marker with no length (T.81, B.1.1.3), right after SOI
    standalone: Buffer.concat([
      baseline.subarray(0, 2),
      Buffer.from([0xff, 0x01]),
      baseline.subarray(2),
    ]),
  };
};

// What libjpeg (not lib/export/pdf.ts's own parser) says the JPEG is
const imageOf = async (jpeg: Buffer) => {
  const meta = await sharp(jpeg).metadata();
  return { components: meta.channels, height: meta.height, width: meta.width };
};

interface PdfFixture {
  name: string;
  pages: { jpeg: Buffer; width: number; height: number }[];
  title: string | null;
  // Compare the rendered page with the JPEG (not for CMYK: poppler and
  // libjpeg convert CMYK to RGB differently)
  pixels: boolean;
}

const checkPdfs = async (
  dir: string,
  jpegs: Record<string, Buffer>
): Promise<FormatCheck[]> => {
  const page = { height: HEIGHT * PT_PER_PX, width: WIDTH * PT_PER_PX };
  const fixtures: PdfFixture[] = Object.entries(jpegs).map(([name, jpeg]) => ({
    name,
    pages: [{ jpeg, ...page }],
    pixels: true,
    title: TITLE,
  }));
  // Every kind in one file, on the smallest and largest pages Orcanva makes
  // (16 and 4096 px, schema.ts), plus a CMYK image (pdf.ts inverts it)
  const cmyk = await sharp(jpegs.baseline)
    .toColourspace("cmyk")
    .jpeg()
    .toBuffer();
  fixtures.push({
    name: "multi",
    pages: [...Object.values(jpegs), cmyk].map((jpeg, index) => ({
      height: index % 2 === 0 ? 16 * PT_PER_PX : 4096 * PT_PER_PX,
      jpeg,
      width: index % 2 === 0 ? 4096 * PT_PER_PX : 16 * PT_PER_PX,
    })),
    pixels: false,
    title: null,
  });

  const files: { name: string; expected: PdfExpectation; pixels: boolean }[] =
    [];
  const unwritten: FormatCheck[] = [];
  const images = await Promise.all(
    fixtures.map((fixture) =>
      Promise.all(fixture.pages.map((item) => imageOf(item.jpeg)))
    )
  );
  for (const [index, fixture] of fixtures.entries()) {
    try {
      writeFileSync(
        path.join(dir, `${fixture.name}.pdf`),
        join(
          pdfParts(fixture.pages, fixture.title ? { title: fixture.title } : {})
        )
      );
    } catch (error) {
      unwritten.push({
        name: `${fixture.name}.pdf`,
        problems: [`lib/export/pdf.ts couldn't write it: ${String(error)}`],
      });
      continue;
    }
    files.push({
      expected: {
        images: (images[index] ?? []).map((image) => ({
          components: image.components,
          height: image.height ?? 0,
          width: image.width ?? 0,
        })),
        name: fixture.name,
        pages: fixture.pages.map(({ height, width }) => ({ height, width })),
        title: fixture.title,
      },
      name: fixture.name,
      pixels: fixture.pixels,
    });
  }

  const checkOne = async ({
    expected,
    name,
    pixels,
  }: (typeof files)[number]): Promise<FormatCheck> => {
    const file = path.join(dir, `${name}.pdf`);
    const problems = [
      ...qpdfProblems(run("qpdf", ["--check", file])),
      ...pdfProblems(
        expected,
        // pdfinfo prints text as UTF-8 unless told otherwise
        run("pdfinfo", ["-f", "1", "-l", String(expected.pages.length), file]),
        run("pdfimages", ["-list", file])
      ),
    ];
    if (pixels) {
      const prefix = path.join(dir, `render-${name}`);
      const render = run("pdftoppm", [
        "-r",
        "96",
        "-png",
        "-singlefile",
        file,
        prefix,
      ]);
      problems.push(
        ...(render.code === 0
          ? pixelProblems(
              name,
              await centre(jpegs[name] ?? Buffer.alloc(0)),
              await centre(`${prefix}.png`)
            )
          : [`pdftoppm exited ${render.code}: ${render.output.trim()}`])
      );
    }
    return { name: `${name}.pdf`, problems };
  };
  return [...unwritten, ...(await Promise.all(files.map(checkOne)))];
};

// What zipfile reports: names, sizes, dates, flags, and testzip's verdict
const PYTHON_ZIP = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    print(json.dumps({
        "badCrc": archive.testzip(),
        "entries": [
            {"name": i.filename, "size": i.file_size,
             "dateTime": list(i.date_time), "flagBits": i.flag_bits}
            for i in archive.infolist()
        ],
    }))
`;

// A local date and time, as the editor's downloads have
const local = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
) => new Date(year, month - 1, day, hour, minute, second);

const checkZip = (dir: string, jpeg: Buffer): FormatCheck => {
  // Names as the editor makes them (slug-WxH-NN.ext), more than 100 of
  // them, an empty file, a UTF-8 name, and the edges of MS-DOS time
  const files = [
    {
      data: Buffer.alloc(0),
      modified: local(1980, 1, 1, 0, 0, 0),
      name: "empty.png",
    },
    {
      data: Buffer.from("x"),
      modified: local(2107, 12, 31, 23, 59, 58),
      name: "café-日本.png",
    },
    {
      data: jpeg,
      modified: local(2026, 12, 15, 13, 45, 59),
      name: "odd-second.jpg",
    },
    ...Array.from({ length: 120 }, (_, index) => ({
      data: jpeg,
      modified: local(2026, 1, 2, 3, 4, 6),
      name: `design-1080x1080-${String(index + 1).padStart(2, "0")}.jpg`,
    })),
  ];
  const expected: ZipEntryExpectation[] = files.map((file) => ({
    dateTime: [
      file.modified.getFullYear(),
      file.modified.getMonth() + 1,
      file.modified.getDate(),
      file.modified.getHours(),
      file.modified.getMinutes(),
      // Two-second steps (APPNOTE 4.4.6)
      file.modified.getSeconds() - (file.modified.getSeconds() % 2),
    ],
    name: file.name,
    size: file.data.length,
  }));
  const file = path.join(dir, "pages.zip");
  writeFileSync(file, join(zipParts(files)));
  return {
    name: "pages.zip",
    problems: zipProblems(expected, {
      bsdtar: run("bsdtar", ["-tf", file]),
      python: run("python3", ["-I", "-c", PYTHON_ZIP, file]),
      unzip: run("unzip", ["-tq", file]),
    }),
  };
};

const main = async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "orcanva-formats-"));
  try {
    const jpegs = await makeJpegs();
    const checks = [
      ...(await checkPdfs(dir, jpegs)),
      checkZip(dir, jpegs.baseline ?? Buffer.alloc(0)),
    ];
    const table = formatScorecard(checks);
    log(table);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `## Format conformance\n\n${table}\n`
      );
    }
    if (checks.some((check) => check.problems.length > 0)) {
      process.exitCode = 1;
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

await main();
