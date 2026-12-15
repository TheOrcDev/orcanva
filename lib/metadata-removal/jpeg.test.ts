import { describe, expect, it } from "vitest";

import { orientationOnlyExif, readExif } from "@/lib/metadata-removal/exif";
import { cleanJpeg } from "@/lib/metadata-removal/jpeg";
import {
  AI_XMP,
  JPEG,
  PLAIN_XMP,
  ascii,
  file,
  jpegSegment,
  tiff,
} from "@/lib/metadata-removal/test-images";

const PICTURE = [JPEG.tables, JPEG.huffman, JPEG.scan];

describe("cleanJpeg", () => {
  it("keeps what the picture needs and drops the rest", () => {
    const { bytes, found } = cleanJpeg(
      file(
        JPEG.start,
        JPEG.jfif,
        JPEG.exif(tiff({ location: true })),
        JPEG.xmp(AI_XMP),
        JPEG.c2pa,
        JPEG.photoshop,
        JPEG.icc,
        JPEG.mpf,
        JPEG.comment,
        JPEG.adobe,
        ...PICTURE,
        JPEG.end,
        // Samsung's trailer
        ascii("SEFHtrailer")
      )
    );
    expect(bytes).toEqual(
      file(JPEG.start, JPEG.jfif, JPEG.icc, JPEG.adobe, ...PICTURE, JPEG.end)
    );
    expect(found).toEqual([
      "content-credentials",
      "ai-tag",
      "location",
      "camera",
      "other",
    ]);
  });

  it.each([false, true])(
    "keeps a rotated photo the right way up (little-endian EXIF: %s)",
    (littleEndian) => {
      const { bytes, found } = cleanJpeg(
        file(
          JPEG.start,
          JPEG.jfif,
          JPEG.exif(tiff({ littleEndian, orientation: 6 })),
          ...PICTURE,
          JPEG.end
        )
      );
      expect(found).toEqual(["camera"]);
      const afterJfif = 2 + JPEG.jfif.length;
      expect(bytes.subarray(0, afterJfif)).toEqual(file(JPEG.start, JPEG.jfif));
      // FF E1, the length, "Exif\0\0", then the directory
      const exif = bytes.subarray(afterJfif);
      expect([...exif.subarray(0, 2)]).toEqual([0xff, 0xe1]);
      expect(readExif(exif.subarray(10))).toEqual({
        hasLocation: false,
        orientation: 6,
        orientationOnly: true,
      });
      // The EXIF it wrote isn't metadata to remove
      expect(cleanJpeg(bytes)).toEqual({ bytes, found: [] });
    }
  );

  // Exif 2.32, Table 17: YCbCrPositioning is Mandatory in a JPEG's 0th IFD;
  // without it, exiftool -validate says "Missing required JPEG IFD0 tag
  // 0x0213 YCbCrPositioning". 1, centred, is the default readers assume.
  it("writes the chroma position Exif requires next to the orientation", () => {
    const written = orientationOnlyExif(6);
    const view = new DataView(written.buffer);
    const entries = Array.from({ length: view.getUint16(8) }, (_, index) => [
      view.getUint16(10 + index * 12),
      view.getUint16(18 + index * 12),
    ]);
    expect(entries).toEqual([
      [0x01_12, 6],
      [0x02_13, 1],
    ]);
    expect(readExif(written)).toEqual({
      hasLocation: false,
      orientation: 6,
      orientationOnly: true,
    });
  });

  // Files cleaned before the chroma position was written hold the
  // orientation alone; they stay clean
  it("still reads the orientation-only EXIF it used to write", () => {
    const old = new Uint8Array(26);
    const view = new DataView(old.buffer);
    view.setUint32(0, 0x4d_4d_00_2a);
    view.setUint32(4, 8);
    view.setUint16(8, 1);
    view.setUint16(10, 0x01_12);
    view.setUint16(12, 3);
    view.setUint32(14, 1);
    view.setUint16(18, 8);
    expect(readExif(old)).toEqual({
      hasLocation: false,
      orientation: 8,
      orientationOnly: true,
    });
  });

  it("puts the orientation first when there's no JFIF header", () => {
    const { bytes } = cleanJpeg(
      file(
        JPEG.start,
        JPEG.exif(tiff({ orientation: 8 })),
        ...PICTURE,
        JPEG.end
      )
    );
    expect([...bytes.subarray(2, 4)]).toEqual([0xff, 0xe1]);
  });

  // ECMA TR/98 (JFIF 1.02), clause 10: the JFIF header may end in a 24-bit
  // RGB thumbnail, a second copy of the picture that the old cleaner kept
  // whole and didn't report
  it("drops the thumbnail inside the JFIF header, keeping the header", () => {
    const fields = [...ascii("JFIF\0"), 1, 2, 0, 0, 1, 0, 1];
    // 2×2 red pixels
    const thumbnail = Array.from({ length: 4 }, () => [255, 0, 0]).flat();
    const withThumbnail = jpegSegment(0xe0, fields, [2, 2], thumbnail);
    const { bytes, found } = cleanJpeg(
      file(JPEG.start, withThumbnail, ...PICTURE, JPEG.end)
    );
    expect(found).toEqual(["other"]);
    expect([...bytes.subarray(2, 20)]).toEqual([
      0xff,
      0xe0,
      0,
      16,
      ...fields,
      0,
      0,
    ]);
    expect(cleanJpeg(bytes)).toEqual({ bytes, found: [] });
  });

  it("leaves a clean file as it was", () => {
    const clean = file(JPEG.start, JPEG.jfif, JPEG.icc, ...PICTURE, JPEG.end);
    expect(cleanJpeg(clean)).toEqual({ bytes: clean, found: [] });
  });

  it("follows a progressive JPEG's scans to the end", () => {
    const { bytes, found } = cleanJpeg(
      file(
        JPEG.start,
        ...PICTURE,
        JPEG.comment,
        JPEG.huffman,
        JPEG.scan,
        JPEG.xmp(PLAIN_XMP),
        JPEG.scan,
        JPEG.end
      )
    );
    expect(bytes).toEqual(
      file(JPEG.start, ...PICTURE, JPEG.huffman, JPEG.scan, JPEG.scan, JPEG.end)
    );
    expect(found).toEqual(["other"]);
  });

  it("reads markers after fill bytes", () => {
    const { bytes } = cleanJpeg(
      file(JPEG.start, [0xff, 0xff], JPEG.jfif, ...PICTURE, JPEG.end)
    );
    expect(bytes).toEqual(file(JPEG.start, JPEG.jfif, ...PICTURE, JPEG.end));
  });

  it("finishes a file that stops in the middle of its scan", () => {
    const { bytes } = cleanJpeg(file(JPEG.start, ...PICTURE));
    expect(bytes).toEqual(file(JPEG.start, ...PICTURE, JPEG.end));
  });

  it("rejects files it can't follow", () => {
    expect(() => cleanJpeg(file(ascii("not a jpeg")))).toThrow("Not a JPEG");
    expect(() => cleanJpeg(file(JPEG.start, JPEG.jfif.slice(0, 8)))).toThrow(
      "ends early"
    );
    expect(() =>
      cleanJpeg(file(JPEG.start, JPEG.jfif, [0x00, 0x01], ...PICTURE))
    ).toThrow("damaged");
  });
});
