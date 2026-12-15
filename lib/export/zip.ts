// A small ZIP writer for downloading every page at once. Files are stored as
// they are (method 0, no compression): PNG, JPEG and WebP are compressed
// already, so deflating them again would only cost time. Loaded only when a
// download needs it.
//
// The format (PKWARE's APPNOTE): each file is a local header, its name and
// its bytes; then a central directory with a header per file pointing back
// at its local header; then the end-of-central-directory record pointing at
// the directory. All numbers are little-endian. This writes ZIP32, so the
// archive stays under 4 GiB and 65,535 files.
//
// Source: PKWARE APPNOTE.TXT 6.3.10, sections 4.3.6 (layout), 4.4.4 (bit 11,
// UTF-8 names), 4.4.6 (MS-DOS date and time), 4.4.17.1 (relative names with
// forward slashes, which the editor's slugs are),
// https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT.
// scripts/check-formats.ts reads the output back with Info-ZIP unzip,
// Python's zipfile and bsdtar.

export interface ZipFile {
  name: string;
  data: Uint8Array;
  // Defaults to now
  modified?: Date;
}

const LOCAL_HEADER = 0x04_03_4b_50;
const CENTRAL_HEADER = 0x02_01_4b_50;
const END_OF_DIRECTORY = 0x06_05_4b_50;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_SIZE = 22;
// 2.0: what's needed to read a stored file in a directory-less archive
const VERSION = 20;
// General purpose flag bit 11: names are UTF-8
const UTF8_NAMES = 0x08_00;
const STORED = 0;
const MAX_ZIP32 = 0xff_ff_ff_ff;
const MAX_FILES = 0xff_ff;

/* oxlint-disable no-bitwise -- CRC-32 is bit arithmetic */

// CRC-32 tables for slicing by 8 (Intel's "slicing-by-8", Kounavis and
// Berry, 2005): table 0 is the usual byte-at-a-time one, and table k holds
// what a byte does to the CRC when k more zero bytes follow it. Eight
// lookups then take a whole 8-byte step at once: here about 5 to 10 times
// quicker than a byte at a time on a first export, and 4 to 5 times once V8
// has optimized the byte loop (scripts/bench-crc-warmup.ts).
const SLICES = 8;
const CRC_TABLES = (() => {
  const tables = new Uint32Array(256 * SLICES);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
    }
    // A Uint32Array keeps it unsigned
    tables[index] = value;
  }
  for (let slice = 1; slice < SLICES; slice += 1) {
    for (let index = 0; index < 256; index += 1) {
      const previous = tables[(slice - 1) * 256 + index] ?? 0;
      tables[slice * 256 + index] =
        (previous >>> 8) ^ (tables[previous & 0xff] ?? 0);
    }
  }
  return tables;
})();

// CRC-32 (the ZIP and PNG one: reflected, polynomial 0xEDB88320)
export const crc32 = (data: Uint8Array): number => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let crc = 0xff_ff_ff_ff;
  let at = 0;
  for (const end = data.length - SLICES; at <= end; at += SLICES) {
    // Eight bytes as two little-endian words, the first folded into the CRC
    const low = crc ^ view.getUint32(at, true);
    const high = view.getUint32(at + 4, true);
    crc =
      (CRC_TABLES[1792 + (low & 0xff)] ?? 0) ^
      (CRC_TABLES[1536 + ((low >>> 8) & 0xff)] ?? 0) ^
      (CRC_TABLES[1280 + ((low >>> 16) & 0xff)] ?? 0) ^
      (CRC_TABLES[1024 + (low >>> 24)] ?? 0) ^
      (CRC_TABLES[768 + (high & 0xff)] ?? 0) ^
      (CRC_TABLES[512 + ((high >>> 8) & 0xff)] ?? 0) ^
      (CRC_TABLES[256 + ((high >>> 16) & 0xff)] ?? 0) ^
      (CRC_TABLES[high >>> 24] ?? 0);
  }
  // The last few bytes, one at a time
  for (; at < data.length; at += 1) {
    crc = (CRC_TABLES[(crc ^ (data[at] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

/* oxlint-enable no-bitwise */

// MS-DOS date and time, in local time, as ZIP stores them (two-second
// steps, years from 1980)
const dosTime = (date: Date): { time: number; day: number } => {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    day: (year - 1980) * 512 + (date.getMonth() + 1) * 32 + date.getDate(),
    time:
      date.getHours() * 2048 +
      date.getMinutes() * 32 +
      Math.floor(date.getSeconds() / 2),
  };
};

interface Prepared {
  name: Uint8Array;
  data: Uint8Array;
  crc: number;
  time: number;
  day: number;
  offset: number;
}

const localHeader = (file: Prepared): Uint8Array => {
  const bytes = new Uint8Array(LOCAL_HEADER_SIZE + file.name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, LOCAL_HEADER, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, UTF8_NAMES, true);
  view.setUint16(8, STORED, true);
  view.setUint16(10, file.time, true);
  view.setUint16(12, file.day, true);
  view.setUint32(14, file.crc, true);
  view.setUint32(18, file.data.length, true);
  view.setUint32(22, file.data.length, true);
  view.setUint16(26, file.name.length, true);
  view.setUint16(28, 0, true);
  bytes.set(file.name, LOCAL_HEADER_SIZE);
  return bytes;
};

const centralHeader = (file: Prepared): Uint8Array => {
  const bytes = new Uint8Array(CENTRAL_HEADER_SIZE + file.name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, CENTRAL_HEADER, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, VERSION, true);
  view.setUint16(8, UTF8_NAMES, true);
  view.setUint16(10, STORED, true);
  view.setUint16(12, file.time, true);
  view.setUint16(14, file.day, true);
  view.setUint32(16, file.crc, true);
  view.setUint32(20, file.data.length, true);
  view.setUint32(24, file.data.length, true);
  view.setUint16(28, file.name.length, true);
  // Extra field, comment, disk number, internal and external attributes
  // are all zero
  view.setUint32(42, file.offset, true);
  bytes.set(file.name, CENTRAL_HEADER_SIZE);
  return bytes;
};

const endOfDirectory = (
  count: number,
  size: number,
  offset: number
): Uint8Array => {
  const bytes = new Uint8Array(END_SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, END_OF_DIRECTORY, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return bytes;
};

// The archive as parts in order (no copy of the files' bytes); a Blob of
// them is the .zip
export const zipParts = (files: readonly ZipFile[]): Uint8Array[] => {
  if (files.length > MAX_FILES) {
    throw new RangeError("Too many files for one ZIP");
  }
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const prepared: Prepared[] = [];
  let offset = 0;
  for (const file of files) {
    const { day, time } = dosTime(file.modified ?? new Date());
    const entry = {
      crc: crc32(file.data),
      data: file.data,
      day,
      name: encoder.encode(file.name),
      offset,
      time,
    };
    const header = localHeader(entry);
    parts.push(header, file.data);
    prepared.push(entry);
    offset += header.length + file.data.length;
  }
  const directoryOffset = offset;
  for (const entry of prepared) {
    const header = centralHeader(entry);
    parts.push(header);
    offset += header.length;
  }
  if (offset > MAX_ZIP32) {
    throw new RangeError("The ZIP would be over 4 GB");
  }
  parts.push(
    endOfDirectory(prepared.length, offset - directoryOffset, directoryOffset)
  );
  return parts;
};

export const zipBlob = (files: readonly ZipFile[]): Blob =>
  new Blob(zipParts(files) as BlobPart[], { type: "application/zip" });
