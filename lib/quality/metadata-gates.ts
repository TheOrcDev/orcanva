// Metadata removal against an independent reader (plan 04, study the real
// thing): scripts/check-metadata.ts writes every carrier into real JPEG, PNG
// and WebP files with exiftool, cleans them with lib/metadata-removal, and
// reads them again with exiftool; this module judges what it reports.
//
// Sources:
// - Exif 2.32 (CIPA DC-008-2019),
//   https://www.cipa.jp/std/documents/e/DC-X008-Translation-2019-E.pdf
// - JFIF 1.02 (ECMA TR/98),
//   https://www.ecma-international.org/wp-content/uploads/ECMA_TR-98_1st_edition_june_2009.pdf
// - PNG 3rd edition, https://www.w3.org/TR/png-3/
// - WebP container (RFC 9649), https://www.rfc-editor.org/rfc/rfc9649
// - C2PA 2.2, Annex A.3, https://spec.c2pa.org/specifications/specifications/2.2/specs/C2PA_Specification.html

// One file as `exiftool -j -a -G1 -n -all:all -validate -warning` prints it:
// "Group:Tag"
// to value
export type ExiftoolTags = Record<string, unknown>;

// What exiftool says about the file, not what's in it
const ABOUT_THE_FILE = new Set(["SourceFile", "ExifTool", "File", "System"]);
// Except a JPEG's COM segment, which exiftool files under File
const FILE_METADATA = new Set(["File:Comment"]);
// Worked out from other tags; judged through those
const DERIVED = "Composite";
// The colour profile is kept on purpose: without it the colours change
const KEPT_GROUPS = /^ICC[-_]/u;

// Tags of the picture itself, which a cleaned file still has
const PICTURE_TAGS: Record<string, ReadonlySet<string>> = {
  // Kept by lib/metadata-removal/jpeg.ts so a rotated photo stays upright,
  // with the chroma position Exif 2.32 Table 17 requires
  // APP14, kept: CMYK and YCCK JPEGs need its colour transform
  Adobe: new Set([
    "DCTEncodeVersion",
    "APP14Flags0",
    "APP14Flags1",
    "ColorTransform",
  ]),
  IFD0: new Set(["Orientation", "YCbCrPositioning"]),
  // JFIF's header, its thumbnail gone (ECMA TR/98, clause 10)
  JFIF: new Set([
    "JFIFVersion",
    "ResolutionUnit",
    "XResolution",
    "YResolution",
  ]),
  // IHDR and the colour and density chunks png.ts keeps
  PNG: new Set([
    "ImageWidth",
    "ImageHeight",
    "BitDepth",
    "ColorType",
    "Compression",
    "Filter",
    "Interlace",
    "WhitePointX",
    "WhitePointY",
    "RedX",
    "RedY",
    "GreenX",
    "GreenY",
    "BlueX",
    "BlueY",
    "Gamma",
    "SRGBRendering",
    "BackgroundColor",
    "Palette",
    "Transparency",
    "SignificantBits",
    // iCCP's name for the profile it holds
    "ProfileName",
  ]),
  "PNG-pHYs": new Set(["PixelsPerUnitX", "PixelsPerUnitY", "PixelUnits"]),
  // The VP8 or VP8L bitstream's header, and VP8X's flags
  RIFF: new Set([
    "WebP_Flags",
    "ImageWidth",
    "ImageHeight",
    "VP8Version",
    "HorizontalScale",
    "VerticalScale",
    "AlphaIsUsed",
    // ALPH, kept: the alpha channel of a lossy WebP
    "AlphaPreprocessing",
    "AlphaFiltering",
    "AlphaCompression",
    // ANIM and ANMF, kept: an animation's background, loops and length
    "BackgroundColor",
    "AnimationLoopCount",
    "Duration",
  ]),
};

const groupOf = (key: string) => key.slice(0, Math.max(key.indexOf(":"), 0));
const CLEAN_COUNTS = "0 0 0";

const tagOf = (key: string) => key.slice(key.indexOf(":") + 1);

/** Every tag exiftool still finds that isn't part of the picture. */
export const leftoverTags = (tags: ExiftoolTags): string[] =>
  Object.keys(tags).filter((key) => {
    const group = groupOf(key);
    if (FILE_METADATA.has(key)) {
      return true;
    }
    if (
      key === "SourceFile" ||
      ABOUT_THE_FILE.has(group) ||
      group === DERIVED ||
      KEPT_GROUPS.test(group)
    ) {
      return false;
    }
    return !PICTURE_TAGS[group]?.has(tagOf(key));
  });

/** exiftool's own structure check (-validate), with each warning. */
export const validateProblems = (tags: ExiftoolTags): string[] => {
  // "OK", or with -n, counts of errors, warnings and minor warnings
  const verdict = tags["ExifTool:Validate"];
  if (verdict === "OK" || verdict === CLEAN_COUNTS) {
    return [];
  }
  const warnings = Object.entries(tags)
    .filter(([key]) => tagOf(key).startsWith("Warning"))
    .map(([, value]) => String(value));
  return [`exiftool -validate: ${String(verdict)}`, ...warnings];
};

// VP8X's EXIF (E) and XMP (X) bits (RFC 9649, 2.7: "Set if the file
// contains Exif metadata", "... XMP metadata"); exiftool doesn't check them
const WEBP_EXIF_FLAG = 8;
const WEBP_XMP_FLAG = 4;

/** VP8X flags that still promise EXIF or XMP once they're gone. */
export const webpFlagProblems = (tags: ExiftoolTags): string[] => {
  const flags = tags["RIFF:WebP_Flags"];
  if (typeof flags !== "number") {
    return [];
  }
  const promised = [
    [WEBP_EXIF_FLAG, "EXIF"],
    [WEBP_XMP_FLAG, "XMP"],
  ] as const;
  return promised
    .filter(([bit]) => Math.floor(flags / bit) % 2 === 1)
    .map(([, name]) => `VP8X still says the file has ${name}`);
};

export interface MetadataExpectation {
  name: string;
  // Tags exiftool must find in the file before it's cleaned, so a fixture
  // that didn't get its metadata can't pass
  before: string[];
  // Kinds the cleaner must report (lib/metadata-removal/metadata.ts)
  found: string[];
  // Orientation the cleaned file must still have, or null for none
  orientation: number | null;
  // Text planted in carriers exiftool can't see or can't write (bytes after
  // the end of the file, say), which must not be in the cleaned bytes
  secrets: string[];
}

export interface MetadataReport {
  before: ExiftoolTags;
  after: ExiftoolTags;
  found: string[];
  // The cleaned file's bytes
  cleaned: Uint8Array;
  // Whether the cleaned file decodes to the same pixels, or why it couldn't
  // be decoded
  samePixels: boolean | string;
}

/** One fixture, before and after cleaning, against what it should be. */
export const metadataProblems = (
  expected: MetadataExpectation,
  report: MetadataReport
): string[] => {
  const problems: string[] = [];
  const unwritten = expected.before.filter((key) => !(key in report.before));
  if (unwritten.length > 0) {
    problems.push(`fixture lacks ${unwritten.join(", ")} before cleaning`);
  }
  const unreported = expected.found.filter(
    (kind) => !report.found.includes(kind)
  );
  if (unreported.length > 0) {
    problems.push(`cleaner didn't report ${unreported.join(", ")}`);
  }
  const left = leftoverTags(report.after);
  if (left.length > 0) {
    problems.push(`still there after cleaning: ${left.join(", ")}`);
  }
  problems.push(
    ...validateProblems(report.after),
    ...webpFlagProblems(report.after)
  );
  const orientation = report.after["IFD0:Orientation"] ?? null;
  if (orientation !== expected.orientation) {
    problems.push(
      `orientation ${String(orientation)} after cleaning, not ${String(expected.orientation)}`
    );
  }
  const hadProfile = Object.keys(report.before).some((key) =>
    KEPT_GROUPS.test(groupOf(key))
  );
  const hasProfile = Object.keys(report.after).some((key) =>
    KEPT_GROUPS.test(groupOf(key))
  );
  if (hadProfile && !hasProfile) {
    problems.push("colour profile dropped");
  }
  const text = Buffer.from(report.cleaned).toString("latin1");
  const leaked = expected.secrets.filter((secret) => text.includes(secret));
  if (leaked.length > 0) {
    problems.push(`still in the cleaned bytes: ${leaked.join(", ")}`);
  }
  if (typeof report.samePixels === "string") {
    problems.push(`doesn't decode after cleaning: ${report.samePixels}`);
  } else if (!report.samePixels) {
    problems.push("decodes to different pixels after cleaning");
  }
  return problems;
};
