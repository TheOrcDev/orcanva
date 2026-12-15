// Metadata removal, read by a reader that shares no code with it (plan 04):
// writes every carrier into real JPEG, PNG and WebP files with exiftool,
// adds C2PA manifest boxes where C2PA 2.2 Annex A.3 puts them, cleans each
// file with lib/metadata-removal, and reads it again with exiftool.
// Judged in lib/quality/metadata-gates.ts; the scorecard goes to stdout and,
// in CI, to the job summary.
//
// Needs exiftool (Debian/Ubuntu: libimage-exiftool-perl); a missing exiftool
// fails the check rather than skipping it.
//
// Run: pnpm metadata:check

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32 } from "node:zlib";

import sharp from "sharp";

import { cleanJpeg } from "@/lib/metadata-removal/jpeg";
import type { Cleaned } from "@/lib/metadata-removal/metadata";
import { cleanPng } from "@/lib/metadata-removal/png";
import { cleanWebp } from "@/lib/metadata-removal/webp";
import { formatScorecard } from "@/lib/quality/format-gates";
import type { FormatCheck } from "@/lib/quality/format-gates";
import { metadataProblems } from "@/lib/quality/metadata-gates";
import type {
  ExiftoolTags,
  MetadataExpectation,
} from "@/lib/quality/metadata-gates";

// Measured with 13.50 (Ubuntu 26.04, CI) and 13.68 (Arch)
const EXIFTOOL_MAJOR = 13;
const WIDTH = 64;
const HEIGHT = 48;
const RGB = 3;
// Rotated 90° clockwise: what a phone held upright writes
const ROTATED = 6;

const log = (text: string) => process.stdout.write(`${text}\n`);

const exiftool = (args: string[]) => {
  const result = spawnSync("exiftool", args, { encoding: "utf-8" });
  if (result.error) {
    throw new Error(`exiftool: not installed (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(
      `exiftool ${args[0]} exited ${result.status}: ${result.stderr}`
    );
  }
  return result.stdout;
};

const readTags = (file: string): ExiftoolTags => {
  const [tags] = JSON.parse(
    exiftool([
      "-j",
      "-a",
      "-G1",
      "-n",
      "-all:all",
      "-validate",
      "-warning",
      file,
    ])
  ) as ExiftoolTags[];
  return tags ?? {};
};

// A colour gradient, so a changed pixel shows
const picture = () => {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * RGB);
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    const x = index % WIDTH;
    const y = Math.floor(index / WIDTH);
    pixels.set([x * 4, y * 5, 255 - x * 2], index * RGB);
  }
  return sharp(pixels, {
    raw: { channels: RGB, height: HEIGHT, width: WIDTH },
  });
};

// What a phone or an AI tool writes, by exiftool
const PHONE_AND_AI = [
  "-Make=Phone",
  "-Model=X1",
  `-Orientation=${ROTATED}`,
  "-GPSLatitude=48.8584",
  "-GPSLatitudeRef=N",
  "-GPSLongitude=2.2945",
  "-GPSLongitudeRef=E",
  "-DateTimeOriginal=2026:12:01 10:00:00",
  "-XMP-iptcExt:DigitalSourceType=http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
  "-XMP-dc:Description=Where and when this was made",
];

const u32 = (value: number, littleEndian = false) => {
  const bytes = Buffer.alloc(4);
  if (littleEndian) {
    bytes.writeUInt32LE(value);
  } else {
    bytes.writeUInt32BE(value);
  }
  return bytes;
};

const box = (type: string, ...data: Buffer[]) => {
  const body = Buffer.concat(data);
  return Buffer.concat([
    u32(8 + body.length),
    Buffer.from(type, "latin1"),
    body,
  ]);
};

// C2PA's manifest store: a JUMBF superbox (ISO 19566-5) labelled "c2pa", of
// type 63327061-0011-0010-8000-00AA00389B71 (C2PA 2.2, 11.1.4.2), holding
// `size` bytes of JSON so a JPEG needs more than one APP11 segment
const manifestStore = (size: number) =>
  box(
    "jumb",
    box(
      "jumd",
      Buffer.from("6332706100110010800000aa00389b71", "hex"),
      // Requestable, with a label
      Buffer.from([0x03]),
      Buffer.from("c2pa\0", "latin1")
    ),
    box("json", Buffer.from(JSON.stringify({ pad: "x".repeat(size) })))
  );

const MAX_SEGMENT = 65_535;
const APP11 = 0xeb;

// C2PA 2.2, A.3.1: the store in contiguous APP11 segments, each "JP", a box
// instance, a sequence number from 1, and (after the first) the box's own
// LBox and TBox again (JPEG XT, ISO/IEC 18477-3)
const withJpegManifest = (jpeg: Buffer, store: Buffer) => {
  const segments: Buffer[] = [];
  const boxHeader = store.subarray(0, 8);
  let offset = 0;
  for (let sequence = 1; offset < store.length; sequence += 1) {
    const head = Buffer.concat([
      Buffer.from("JP", "latin1"),
      Buffer.from([0x00, 0x01]),
      u32(sequence),
      sequence === 1 ? Buffer.alloc(0) : boxHeader,
    ]);
    const room = MAX_SEGMENT - 2 - head.length;
    const start = sequence === 1 ? 0 : Math.max(offset, 8);
    const chunk = store.subarray(start, start + room);
    offset = start + chunk.length;
    const length = Buffer.alloc(2);
    length.writeUInt16BE(2 + head.length + chunk.length);
    segments.push(Buffer.from([0xff, APP11]), length, head, chunk);
  }
  // After SOI, and after a JFIF header, which has to come first
  const at = jpeg[3] === 0xe0 ? 4 + jpeg.readUInt16BE(4) : 2;
  return Buffer.concat([jpeg.subarray(0, at), ...segments, jpeg.subarray(at)]);
};

// The signature and IHDR, which has to come first
const PNG_HEADER_END = 8 + 25;

// C2PA 2.2, A.3.2: a 'caBX' chunk, recommended before IDAT. It goes in a PNG
// of its own: exiftool 13.50 (Ubuntu 26.04) reads only the first of a PNG's
// caBX and eXIf ("IFD0 pointer references previous JUMBFBox directory", or
// the reverse); 13.68 reads both
const withPngManifest = (png: Buffer, store: Buffer) => {
  const type = Buffer.from("caBX", "latin1");
  const chunk = Buffer.concat([
    u32(store.length),
    type,
    store,
    u32(crc32(Buffer.concat([type, store]))),
  ]);
  return Buffer.concat([
    png.subarray(0, PNG_HEADER_END),
    chunk,
    png.subarray(PNG_HEADER_END),
  ]);
};

// C2PA 2.2, A.3.6: a 'C2PA' chunk at the end of the RIFF chunk
const withWebpManifest = (webp: Buffer, store: Buffer) => {
  const padding = Buffer.alloc(store.length % 2);
  const chunk = Buffer.concat([
    Buffer.from("C2PA", "latin1"),
    u32(store.length, true),
    store,
    padding,
  ]);
  const file = Buffer.concat([webp, chunk]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
};

// ECMA TR/98, clause 10: a JFIF 1.02 header, 72 dpi, ending in a 2×2 RGB
// thumbnail, put first (sharp writes no JFIF header)
const withJfifThumbnail = (jpeg: Buffer) => {
  const thumbnail = Buffer.alloc(2 * 2 * RGB, 0xff);
  const data = Buffer.concat([
    Buffer.from("JFIF\0", "latin1"),
    Buffer.from([1, 2, 1, 0, 72, 0, 72, 2, 2]),
    thumbnail,
  ]);
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xff_e0);
  header.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, data, jpeg.subarray(2)]);
};

interface Fixture extends MetadataExpectation {
  bytes: Buffer;
  clean: (bytes: Uint8Array) => Cleaned;
}

const STORE_SIZE = 150_000;

const WRITTEN = [
  "IFD0:Make",
  "IFD0:Orientation",
  "GPS:GPSLatitude",
  "XMP-iptcExt:DigitalSourceType",
  "JUMBF:JUMDLabel",
];
const REPORTED = ["content-credentials", "ai-tag", "location", "camera"];

// What phones and editors leave after the end of the picture (Samsung's
// edit history, Ultra HDR gain maps): no reader shows it, so it's found by
// its bytes
const TRAILER = "ORCANVA-SECRET-AFTER-THE-END";
const DUCKY = "ORCANVA-SECRET-IN-APP12";
// Long enough that exiftool -z compresses it into zTXt
const ZIPPED = "ORCANVA-SECRET-IN-ZTXT ".repeat(20);

const withTrailer = (bytes: Buffer) =>
  Buffer.concat([bytes, Buffer.from(TRAILER, "latin1")]);

const fixtures = async (dir: string): Promise<Fixture[]> => {
  const store = manifestStore(STORE_SIZE);
  // EXIF's IFD1 thumbnail, a second copy of the picture
  const thumbnail = path.join(dir, "thumbnail-source.jpg");
  writeFileSync(thumbnail, await picture().resize(16, 12).jpeg().toBuffer());
  const written = (name: string, bytes: Buffer, extra: string[]) => {
    const file = path.join(dir, name);
    writeFileSync(file, bytes);
    exiftool([
      "-q",
      "-overwrite_original",
      "-n",
      ...PHONE_AND_AI,
      ...extra,
      file,
    ]);
    return readFileSync(file);
  };
  const jpeg = written(
    "phone.jpg",
    await picture().withIccProfile("p3").jpeg().toBuffer(),
    [
      "-IPTC:Caption-Abstract=A caption",
      "-Comment=A comment",
      `-ThumbnailImage<=${thumbnail}`,
      `-Ducky:Comment=${DUCKY}`,
    ]
  );
  const png = written(
    "phone.png",
    await picture().withIccProfile("p3").png().toBuffer(),
    ["-z", `-PNG:Comment=${ZIPPED}`, "-PNG:ModifyDate=2026:12:01 10:00:00"]
  );
  const webp = written(
    "phone.webp",
    await picture().withIccProfile("p3").webp().toBuffer(),
    []
  );
  const plainJpeg = await picture().jpeg().toBuffer();
  return [
    {
      before: [
        ...WRITTEN,
        "IPTC:Caption-Abstract",
        "File:Comment",
        "IFD1:ThumbnailImage",
        "Ducky:Comment",
        "ICC-header:ProfileVersion",
      ],
      bytes: withTrailer(withJpegManifest(jpeg, store)),
      clean: cleanJpeg,
      found: [...REPORTED, "other"],
      name: "phone.jpg",
      orientation: ROTATED,
      secrets: [TRAILER, DUCKY],
    },
    {
      before: [
        "IFD0:Make",
        "IFD0:Orientation",
        "GPS:GPSLatitude",
        "XMP-iptcExt:DigitalSourceType",
        "PNG:Comment",
        "PNG:ModifyDate",
        "ICC-header:ProfileVersion",
      ],
      bytes: withTrailer(png),
      clean: cleanPng,
      found: ["ai-tag", "location", "camera", "other"],
      name: "phone.png",
      // Dropped with the rest of eXIf, though Chromium turns a PNG by it:
      // waiting on the owner (plan 04, slice 2)
      orientation: null,
      secrets: [TRAILER],
    },
    {
      before: ["JUMBF:JUMDLabel"],
      bytes: withPngManifest(await picture().png().toBuffer(), store),
      clean: cleanPng,
      found: ["content-credentials"],
      name: "c2pa.png",
      orientation: null,
      secrets: [],
    },
    {
      before: [...WRITTEN, "ICC-header:ProfileVersion"],
      // After the RIFF chunk, which its size doesn't count
      bytes: withTrailer(withWebpManifest(webp, store)),
      clean: cleanWebp,
      found: [...REPORTED, "other"],
      name: "phone.webp",
      // Chromium doesn't turn a WebP by its EXIF, so dropping it changes
      // nothing on screen
      orientation: null,
      secrets: [TRAILER],
    },
    {
      before: ["JFIF:ThumbnailWidth"],
      bytes: withJfifThumbnail(plainJpeg),
      clean: cleanJpeg,
      found: ["other"],
      name: "thumbnail.jpg",
      orientation: null,
      secrets: [],
    },
  ];
};

// Whether both decode to the same pixels, or why one doesn't decode
const samePixels = async (
  a: Uint8Array,
  b: Uint8Array
): Promise<boolean | string> => {
  try {
    const [before, after] = await Promise.all(
      [a, b].map((bytes) => sharp(bytes).raw().toBuffer())
    );
    return before?.equals(after ?? Buffer.alloc(0)) ?? false;
  } catch (error) {
    return String(error);
  }
};

const check = async (dir: string, fixture: Fixture): Promise<FormatCheck> => {
  const input = path.join(dir, `in-${fixture.name}`);
  const output = path.join(dir, `out-${fixture.name}`);
  writeFileSync(input, fixture.bytes);
  let cleaned: Cleaned;
  try {
    cleaned = fixture.clean(fixture.bytes);
  } catch (error) {
    return {
      name: fixture.name,
      problems: [`lib/metadata-removal couldn't clean it: ${String(error)}`],
    };
  }
  writeFileSync(output, cleaned.bytes);
  return {
    name: fixture.name,
    problems: metadataProblems(fixture, {
      after: readTags(output),
      before: readTags(input),
      cleaned: cleaned.bytes,
      found: cleaned.found,
      samePixels: await samePixels(fixture.bytes, cleaned.bytes),
    }),
  };
};

const main = async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "orcanva-metadata-"));
  try {
    const version = exiftool(["-ver"]).trim();
    log(`exiftool ${version}`);
    // Tag names and -validate warnings change between major versions; a new
    // one gets measured first (see .github/workflows/ci.yml)
    if (Math.trunc(Number(version)) !== EXIFTOOL_MAJOR) {
      throw new Error(
        `exiftool ${version}: this gate was measured with ${EXIFTOOL_MAJOR}.x; check its tags and warnings with the new one, then update EXIFTOOL_MAJOR`
      );
    }
    const made = await fixtures(dir);
    const checks = await Promise.all(
      made.map((fixture) => check(dir, fixture))
    );
    const table = formatScorecard(checks);
    log(table);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `## Metadata removal\n\n${table}\n`
      );
    }
    if (checks.some((result) => result.problems.length > 0)) {
      process.exitCode = 1;
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

await main();
