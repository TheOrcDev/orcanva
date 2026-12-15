import { describe, expect, it } from "vitest";

import { crc32 } from "@/lib/export/zip";

// How quick crc32 is, in a file of its own: vitest gives each file fresh
// modules, so crc32 and the loop it's timed against both start cold here.
// In lib/export/zip.test.ts the ZIP tests would warm crc32 up first, and the
// old byte-at-a-time crc32 then measured about 2.1 times its cold twin.

// The textbook CRC-32, a byte at a time with a Uint32Array table, as crc32
// was before slicing by 8: what crc32 is timed against
const BYTE_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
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
// Here crc32 is 11.1 to 12.6 times as quick as byteAtATime (11.1 to 11.6
// under coverage); main's, the same loop with the same kind of table, is
// 0.99 to 1.03
const LEAST_SPEEDUP = 3;

describe("crc32", () => {
  it("is at least 3 times as quick as a byte at a time", () => {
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
