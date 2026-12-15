// CRC-32 and ZIP assembly, cold and warmed (plan 01, slice 2). A browser
// tab that exports once runs crc32 cold. V8's optimizing compiler takes
// over a hot loop at a point that varies from run to run: the old
// byte-at-a-time loop went from about 6.0 to 2.6 ms per MB after 66 MB in
// one run, and not within 120 MB in another. Run each mode in a fresh
// process:
//
//   node --import tsx scripts/bench-crc-warmup.ts cold-crc   first 20 MB
//   node --import tsx scripts/bench-crc-warmup.ts cold-zip   first 30-page ZIP
//   node --import tsx scripts/bench-crc-warmup.ts curve      12 calls of 20 MB
//   node --import tsx scripts/bench-crc-warmup.ts curve-3mb  40 calls of 3 MB,
//                                                   then one of 20 MB
//   node --import tsx scripts/bench-crc-warmup.ts warm       after 200 MB

import { crc32, zipParts } from "@/lib/export/zip";

const MB = 1024 * 1024;
const PAGES = 30;
const WARM_UP_CALLS = 10;
const RUNS = 10;
const CURVE_CALLS = 12;

const log = (text: string) => process.stdout.write(`${text}\n`);

const entry = new Uint8Array(20 * MB).map((_, at) => (at * 31) % 251);
const pages = Array.from({ length: PAGES }, (_, page) => ({
  data: new Uint8Array(3 * MB).map((__, at) => (at * 7 + page) % 253),
  modified: new Date(2026, 11, 15),
  name: `design-${page + 1}.png`,
}));

const timed = (work: () => unknown): number => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

const median = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

const mode = process.argv[2] ?? "warm";
if (mode === "cold-crc") {
  log(`cold crc32, 20 MB: ${timed(() => crc32(entry)).toFixed(1)} ms`);
} else if (mode === "cold-zip") {
  log(
    `cold zipParts, 30 × 3 MB: ${timed(() => zipParts(pages)).toFixed(1)} ms`
  );
} else if (mode === "curve") {
  const times = Array.from({ length: CURVE_CALLS }, () =>
    timed(() => crc32(entry)).toFixed(1)
  );
  log(`crc32 20 MB, call by call: ${times.join(" ")} ms`);
} else if (mode === "curve-3mb") {
  const page = pages[0]?.data ?? entry;
  const perMb = Array.from({ length: 40 }, () =>
    (timed(() => crc32(page)) / 3).toFixed(2)
  );
  log(`crc32 3 MB, ms per MB call by call: ${perMb.join(" ")}`);
  log(`then crc32, 20 MB: ${timed(() => crc32(entry)).toFixed(1)} ms`);
} else {
  for (let call = 0; call < WARM_UP_CALLS; call += 1) {
    crc32(entry);
  }
  const crcTimes = Array.from({ length: RUNS }, () =>
    timed(() => crc32(entry))
  );
  const zipTimes = Array.from({ length: RUNS }, () =>
    timed(() => zipParts(pages))
  );
  log(`warm crc32, 20 MB: ${median(crcTimes).toFixed(1)} ms`);
  log(`warm zipParts, 30 × 3 MB: ${median(zipTimes).toFixed(1)} ms`);
}
