import { crc32 as zlibCrc32 } from "node:zlib";

import { describe, expect, it } from "vitest";

import { slugify } from "@/lib/document/geometry";
import { crc32, zipParts } from "@/lib/export/zip";

const bytes = (text: string) => new TextEncoder().encode(text);

const join = (parts: readonly Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const MODIFIED = new Date(2026, 10, 4, 13, 37, 42);

// The textbook CRC-32, a byte at a time (as crc32 was before slicing by 8),
// to time crc32 against
const BYTE_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    // oxlint-disable-next-line no-bitwise -- CRC-32 is bit arithmetic
    value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
  }
  return value;
});
const byteAtATime = (data: Uint8Array): number => {
  let crc = 0xff_ff_ff_ff;
  for (const byte of data) {
    // oxlint-disable-next-line no-bitwise -- CRC-32 is bit arithmetic
    crc = (BYTE_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  // oxlint-disable-next-line no-bitwise -- CRC-32 is bit arithmetic
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

// Bytes that look random, the same every run
const noise = (length: number): Uint8Array => {
  const out = new Uint8Array(length);
  let state = 12_345;
  for (let at = 0; at < length; at += 1) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    out[at] = Math.floor(state / 8_388_608);
  }
  return out;
};

const timed = (work: () => unknown): number => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

const SPEED_BYTES = 4 * 1024 * 1024;
const SPEED_ROUNDS = 3;
// Here crc32 is 8.4 times as quick as byteAtATime (13 under coverage);
// main's, a byte at a time, was 2.0 to 2.3 times
const LEAST_SPEEDUP = 4;

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(bytes("123456789")).toString(16)).toBe("cbf43926");
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("agrees with zlib at every length up to 64, from any offset", () => {
    const data = noise(80);
    for (let offset = 0; offset < 8; offset += 1) {
      for (let length = 0; length <= 64; length += 1) {
        const part = data.subarray(offset, offset + length);
        expect(crc32(part), `${length} bytes from ${offset}`).toBe(
          zlibCrc32(part)
        );
      }
    }
    const large = noise(1024 * 1024 + 5);
    expect(crc32(large)).toBe(zlibCrc32(large));
  });

  it("is at least 4 times as quick as a byte at a time", () => {
    const data = noise(SPEED_BYTES);
    expect(crc32(data)).toBe(byteAtATime(data));
    // Taking turns, and keeping each one's quickest run, so a pause hits one
    // run, and a slow machine or coverage slows both alike
    let quickest = Number.POSITIVE_INFINITY;
    let quickestByByte = Number.POSITIVE_INFINITY;
    for (let round = 0; round < SPEED_ROUNDS; round += 1) {
      quickest = Math.min(
        quickest,
        timed(() => crc32(data))
      );
      quickestByByte = Math.min(
        quickestByByte,
        timed(() => byteAtATime(data))
      );
    }
    expect(quickestByByte / quickest).toBeGreaterThan(LEAST_SPEEDUP);
  });
});

describe("zipParts", () => {
  const files = [
    { data: bytes("first page"), modified: MODIFIED, name: "carousel-01.png" },
    { data: bytes("second"), modified: MODIFIED, name: "carousel-02.png" },
  ];
  const zip = join(zipParts(files));
  const view = new DataView(zip.buffer);
  const end = zip.length - 22;

  it("ends with a directory record pointing at the central directory", () => {
    expect(view.getUint32(end, true)).toBe(0x06_05_4b_50);
    expect(view.getUint16(end + 8, true)).toBe(2);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const size = view.getUint32(end + 12, true);
    const offset = view.getUint32(end + 16, true);
    expect(offset + size).toBe(end);
    expect(view.getUint32(offset, true)).toBe(0x02_01_4b_50);
  });

  it("points each directory entry at its file's local header", () => {
    const offset = view.getUint32(end + 16, true);
    let at = offset;
    const decoder = new TextDecoder();
    for (const file of files) {
      expect(view.getUint32(at, true)).toBe(0x02_01_4b_50);
      // Stored, UTF-8 names
      expect(view.getUint16(at + 8, true)).toBe(0x08_00);
      expect(view.getUint16(at + 10, true)).toBe(0);
      expect(view.getUint32(at + 16, true)).toBe(crc32(file.data));
      expect(view.getUint32(at + 20, true)).toBe(file.data.length);
      const nameLength = view.getUint16(at + 28, true);
      expect(decoder.decode(zip.subarray(at + 46, at + 46 + nameLength))).toBe(
        file.name
      );
      const local = view.getUint32(at + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04_03_4b_50);
      expect(view.getUint32(local + 14, true)).toBe(crc32(file.data));
      const localName = view.getUint16(local + 26, true);
      const start = local + 30 + localName;
      expect(
        decoder.decode(zip.subarray(start, start + file.data.length))
      ).toBe(decoder.decode(file.data));
      at += 46 + nameLength;
    }
    expect(at).toBe(end);
  });

  it("stores the time in MS-DOS form", () => {
    // 13:37:42 → hours 13, minutes 37, seconds 42 / 2
    expect(view.getUint16(10, true)).toBe(13 * 2048 + 37 * 32 + 21);
    // 2026-11-04 → years since 1980, month, day
    expect(view.getUint16(12, true)).toBe((2026 - 1980) * 512 + 11 * 32 + 4);
  });

  it("writes an empty archive as just the directory record", () => {
    const empty = join(zipParts([]));
    expect(empty).toHaveLength(22);
    expect(new DataView(empty.buffer).getUint32(0, true)).toBe(0x06_05_4b_50);
  });
});

// PKWARE APPNOTE 6.3.10, 4.4.17.1: a file name is a relative path with
// forward slashes, no drive letter and no leading slash. Export names are a
// slug of the design's name plus "-WxH-NN.ext"; keeping the slug to ASCII
// letters, digits and dashes also keeps names readable in tools that ignore
// the UTF-8 flag for archives made on MS-DOS hosts (Info-ZIP unzip on Arch
// shows "café" as "caf├й").
describe("export file names", () => {
  it("are plain relative names, ASCII only", () => {
    const names = [
      "Café menu",
      "日本語 デザイン",
      "../../etc/passwd",
      "C:\\Windows\\win.ini",
      "/leading slash",
      "  dots... and . spaces  ",
      "🎨🎨🎨",
      "x".repeat(200),
    ];
    for (const name of names) {
      const slug = slugify(name);
      expect(slug, name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
      expect(slug.length, name).toBeLessThanOrEqual(60);
    }
  });
});
