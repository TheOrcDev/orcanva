import { describe, expect, it } from "vitest";

import {
  leftoverTags,
  metadataProblems,
  validateProblems,
  webpFlagProblems,
} from "@/lib/quality/metadata-gates";
import type {
  MetadataExpectation,
  MetadataReport,
} from "@/lib/quality/metadata-gates";

// A cleaned, rotated JPEG as exiftool -j -a -G1 -n reads it
const CLEAN_JPEG = {
  "Composite:ImageSize": "64 48",
  "ExifTool:ExifToolVersion": 13.68,
  "ExifTool:Validate": "0 0 0",
  "File:FileName": "out.jpg",
  "File:ImageWidth": 64,
  "ICC-header:ProfileVersion": 1024,
  "IFD0:Orientation": 6,
  "IFD0:YCbCrPositioning": 1,
  "JFIF:JFIFVersion": "1 2",
  SourceFile: "out.jpg",
};

const EXPECTED: MetadataExpectation = {
  before: ["IFD0:Make", "GPS:GPSLatitude"],
  found: ["location", "camera"],
  name: "phone.jpg",
  orientation: 6,
  secrets: ["AFTER-THE-END"],
};

const REPORT: MetadataReport = {
  after: CLEAN_JPEG,
  before: { "GPS:GPSLatitude": 48.8, "IFD0:Make": "Phone" },
  cleaned: new TextEncoder().encode("JPEG bytes"),
  found: ["location", "camera", "other"],
  samePixels: true,
};

describe("leftoverTags", () => {
  it("passes the picture's own tags, the colour profile and exiftool's notes", () => {
    expect(leftoverTags(CLEAN_JPEG)).toEqual([]);
  });

  // Chunks and segments the cleaners keep on purpose: iCCP's profile name,
  // APP14's colour transform, WebP's alpha and animation
  it("passes the tags of what the cleaners keep", () => {
    expect(
      leftoverTags({
        "Adobe:ColorTransform": 2,
        "Adobe:DCTEncodeVersion": 100,
        "PNG:ProfileName": "ICC profile",
        "RIFF:AlphaCompression": 1,
        "RIFF:AnimationLoopCount": 3,
        "RIFF:Duration": 0.3,
      })
    ).toEqual([]);
  });

  it("lists metadata, a JFIF thumbnail and a JPEG comment", () => {
    expect(
      leftoverTags({
        ...CLEAN_JPEG,
        "File:Comment": "A comment",
        "GPS:GPSLatitude": 48.8,
        "IFD0:Make": "Phone",
        "JFIF:ThumbnailWidth": 2,
        "JUMBF:JUMDLabel": "c2pa",
        "PNG:Comment": "A comment",
      })
    ).toEqual([
      "File:Comment",
      "GPS:GPSLatitude",
      "IFD0:Make",
      "JFIF:ThumbnailWidth",
      "JUMBF:JUMDLabel",
      "PNG:Comment",
    ]);
  });
});

describe("validateProblems", () => {
  it("passes OK, in words or in counts", () => {
    expect(validateProblems({ "ExifTool:Validate": "OK" })).toEqual([]);
    expect(validateProblems({ "ExifTool:Validate": "0 0 0" })).toEqual([]);
  });

  it("fails with exiftool's warnings", () => {
    expect(
      validateProblems({
        "ExifTool:Validate": "0 1 0",
        "ExifTool:Warning": "Missing required JPEG IFD0 tag 0x0213",
      })
    ).toEqual([
      "exiftool -validate: 0 1 0",
      "Missing required JPEG IFD0 tag 0x0213",
    ]);
  });
});

describe("webpFlagProblems", () => {
  it("passes flags for the picture alone", () => {
    // ICC (32) and alpha (16)
    expect(webpFlagProblems({ "RIFF:WebP_Flags": 48 })).toEqual([]);
    expect(webpFlagProblems({})).toEqual([]);
  });

  it("fails EXIF and XMP bits left set", () => {
    expect(webpFlagProblems({ "RIFF:WebP_Flags": 12 })).toEqual([
      "VP8X still says the file has EXIF",
      "VP8X still says the file has XMP",
    ]);
  });
});

describe("metadataProblems", () => {
  it("passes a file cleaned as it should be", () => {
    expect(metadataProblems(EXPECTED, REPORT)).toEqual([]);
  });

  // A fixture exiftool didn't write proves nothing
  it("fails a fixture that lacks its metadata before cleaning", () => {
    expect(
      metadataProblems(EXPECTED, {
        ...REPORT,
        before: { "IFD0:Make": "Phone" },
      })
    ).toEqual(["fixture lacks GPS:GPSLatitude before cleaning"]);
  });

  it("fails what the cleaner didn't report, left behind or turned", () => {
    expect(
      metadataProblems(EXPECTED, {
        ...REPORT,
        after: {
          ...CLEAN_JPEG,
          "ExifTool:Validate": "0 1 0",
          "ExifTool:Warning": "Bad",
          "IFD0:Make": "Phone",
          "IFD0:Orientation": undefined,
        },
        found: ["camera"],
      })
    ).toEqual([
      "cleaner didn't report location",
      "still there after cleaning: IFD0:Make",
      "exiftool -validate: 0 1 0",
      "Bad",
      "orientation null after cleaning, not 6",
    ]);
  });

  it("fails a dropped colour profile", () => {
    const { "ICC-header:ProfileVersion": _, ...withoutProfile } = CLEAN_JPEG;
    expect(
      metadataProblems(EXPECTED, {
        ...REPORT,
        after: withoutProfile,
        before: { ...REPORT.before, "ICC-header:ProfileVersion": 1024 },
      })
    ).toEqual(["colour profile dropped"]);
  });

  // What exiftool can't see, such as bytes after the end of the file
  it("fails planted text left in the cleaned bytes", () => {
    expect(
      metadataProblems(EXPECTED, {
        ...REPORT,
        cleaned: new TextEncoder().encode("JPEG bytes AFTER-THE-END"),
      })
    ).toEqual(["still in the cleaned bytes: AFTER-THE-END"]);
  });

  it("fails different pixels, or a file that won't decode", () => {
    expect(
      metadataProblems(EXPECTED, { ...REPORT, samePixels: false })
    ).toEqual(["decodes to different pixels after cleaning"]);
    expect(
      metadataProblems(EXPECTED, { ...REPORT, samePixels: "corrupt header" })
    ).toEqual(["doesn't decode after cleaning: corrupt header"]);
  });
});
