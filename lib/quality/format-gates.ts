// Conformance of the PDF and ZIP downloads (plan 04, study the real thing):
// Orcanva writes both formats by hand (lib/export/pdf.ts, lib/export/zip.ts),
// so scripts/check-formats.ts runs real files through readers that share no
// code with them (qpdf and poppler for PDF; Info-ZIP unzip, Python's zipfile
// and libarchive's bsdtar for ZIP) and this module judges what they report.
//
// Sources:
// - PDF: ISO 32000-1:2008 (PDF 1.7, which PDF 1.4 files must satisfy too),
//   https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf
// - JPEG: ITU-T T.81 (1992), https://www.w3.org/Graphics/JPEG/itu-t81.pdf
// - ZIP: PKWARE APPNOTE.TXT 6.3.10,
//   https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT

export interface ToolResult {
  // What ran, for the report
  command: string;
  // Exit code; null when the tool isn't installed
  code: number | null;
  output: string;
}

export interface Size {
  width: number;
  height: number;
}

export interface PdfExpectation {
  name: string;
  title: string | null;
  // Each page's size in points, in order
  pages: Size[];
  // Each page's image: its pixel size and colour components (1, 3 or 4)
  images: (Size & { components: number })[];
}

export interface PdfImageRow extends Size {
  page: number;
  color: string;
  components: number;
  encoding: string;
}

export interface PdfInfo {
  title: string | null;
  pageCount: number;
  pages: Size[];
}

export interface ZipEntryExpectation {
  name: string;
  size: number;
  // [year, month, day, hour, minute, second] as MS-DOS stores it: years
  // 1980–2107, seconds in steps of two (APPNOTE 4.4.6)
  dateTime: number[];
}

export interface ZipEntryReport {
  name: string;
  size: number;
  dateTime: number[];
  flagBits: number;
}

// Python's zipfile, run by the script: every entry, and the first entry
// whose CRC-32 doesn't match its bytes (testzip; null when all match)
export interface PythonZipReport {
  entries: ZipEntryReport[];
  badCrc: string | null;
}

// APPNOTE 4.4.4: bit 11 says the name is UTF-8
const UTF8_FLAG = 0x8_00;
const QPDF_CLEAN = "No syntax or stream encoding errors found";
// Warnings are "WARNING: ..." lines; errors also exit non-zero (2)
const QPDF_WARNING = /^WARNING/mu;
const PDFINFO_FIELD = /^(?<key>[^:]+):\s*(?<value>.*)$/u;
const PDFINFO_PAGE_SIZE =
  /^Page\s+(?<page>\d+)\s+size:\s+(?<width>[\d.]+) x (?<height>[\d.]+) pts/u;
const PDFIMAGES_ROW =
  /^\s*(?<page>\d+)\s+\d+\s+image\s+(?<width>\d+)\s+(?<height>\d+)\s+(?<color>\S+)\s+(?<components>\d+)\s+\d+\s+(?<encoding>\S+)/u;

const missing = (result: ToolResult): string | null =>
  result.code === null ? `${result.command}: not installed` : null;

// qpdf --check exits 0 only when it found nothing, 3 on warnings; a warning
// counts as a failure here, since the file is ours and should be clean
export const qpdfProblems = (result: ToolResult): string[] => {
  const absent = missing(result);
  if (absent) {
    return [absent];
  }
  const problems: string[] = [];
  if (result.code !== 0) {
    problems.push(`qpdf exited ${result.code}`);
  }
  if (!result.output.includes(QPDF_CLEAN) || QPDF_WARNING.test(result.output)) {
    const line =
      result.output.split("\n").find((text) => QPDF_WARNING.test(text)) ??
      "no clean result";
    problems.push(`qpdf: ${line.trim()}`);
  }
  return problems;
};

/** `pdfinfo -f 1 -l N` output: title, page count, page sizes. */
export const parsePdfinfo = (output: string): PdfInfo => {
  let title: string | null = null;
  let pageCount = 0;
  const pages: Size[] = [];
  for (const line of output.split("\n")) {
    const size = PDFINFO_PAGE_SIZE.exec(line)?.groups;
    if (size) {
      pages[Number(size.page) - 1] = {
        height: Number(size.height),
        width: Number(size.width),
      };
      continue;
    }
    const field = PDFINFO_FIELD.exec(line)?.groups;
    if (field?.key === "Title") {
      title = field.value;
    } else if (field?.key === "Pages") {
      pageCount = Number(field.value);
    }
  }
  return { pageCount, pages, title };
};

/** `pdfimages -list` output: one row per image. */
export const parsePdfimages = (output: string): PdfImageRow[] => {
  const rows: PdfImageRow[] = [];
  for (const line of output.split("\n")) {
    const row = PDFIMAGES_ROW.exec(line)?.groups;
    if (row) {
      rows.push({
        color: row.color ?? "",
        components: Number(row.components),
        encoding: row.encoding ?? "",
        height: Number(row.height),
        page: Number(row.page),
        width: Number(row.width),
      });
    }
  }
  return rows;
};

// Page sizes are written to two decimals (lib/export/pdf.ts)
const POINT_TOLERANCE = 0.01;

const sameSize = (a: Size, b: Size) =>
  Math.abs(a.width - b.width) <= POINT_TOLERANCE &&
  Math.abs(a.height - b.height) <= POINT_TOLERANCE;

/** What pdfinfo and pdfimages read, against what was written. */
export const pdfProblems = (
  expected: PdfExpectation,
  info: ToolResult,
  images: ToolResult
): string[] => {
  const absent = [missing(info), missing(images)].filter(
    (problem): problem is string => problem !== null
  );
  if (absent.length > 0) {
    return absent;
  }
  if (info.code !== 0) {
    return [`pdfinfo exited ${info.code}: ${info.output.trim()}`];
  }
  const facts = parsePdfinfo(info.output);
  const problems: string[] = [];
  if (expected.title !== null && facts.title !== expected.title) {
    problems.push(
      `pdfinfo title ${JSON.stringify(facts.title)}, not ${JSON.stringify(expected.title)}`
    );
  }
  if (facts.pageCount !== expected.pages.length) {
    problems.push(
      `pdfinfo: ${facts.pageCount} pages, not ${expected.pages.length}`
    );
  }
  for (const [index, size] of expected.pages.entries()) {
    const read = facts.pages[index];
    if (!read || !sameSize(read, size)) {
      problems.push(
        `page ${index + 1}: ${read ? `${read.width} x ${read.height}` : "no size"} pts, not ${size.width} x ${size.height}`
      );
    }
  }
  const rows = parsePdfimages(images.output);
  if (images.code !== 0 || rows.length !== expected.images.length) {
    problems.push(
      `pdfimages: ${rows.length} images, not ${expected.images.length}`
    );
    return problems;
  }
  for (const [index, image] of expected.images.entries()) {
    const row = rows[index];
    if (
      !row ||
      row.page !== index + 1 ||
      row.width !== image.width ||
      row.height !== image.height ||
      row.components !== image.components ||
      row.encoding !== "jpeg"
    ) {
      problems.push(
        `image ${index + 1}: read ${row ? `${row.width}x${row.height}, ${row.components} components, ${row.encoding}, page ${row.page}` : "nothing"}; wrote ${image.width}x${image.height}, ${image.components} components, jpeg`
      );
    }
  }
  return problems;
};

// Rendering is a resample of a decoded JPEG; a step or two either way is
// rounding, more is a different picture
const PIXEL_TOLERANCE = 2;

/** A rendered page's centre pixel against the JPEG's own, both as RGB. */
export const pixelProblems = (
  name: string,
  jpeg: readonly number[],
  rendered: readonly number[]
): string[] =>
  jpeg.length === 3 &&
  rendered.length === 3 &&
  jpeg.every(
    (value, index) =>
      Math.abs(value - (rendered[index] ?? -999)) <= PIXEL_TOLERANCE
  )
    ? []
    : [
        `${name}: rendered centre pixel ${rendered.join(",")}, the JPEG's is ${jpeg.join(",")}`,
      ];

const sameDateTime = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** What unzip, Python's zipfile and bsdtar read, against what was written. */
export const zipProblems = (
  expected: readonly ZipEntryExpectation[],
  {
    bsdtar,
    python,
    unzip,
  }: { unzip: ToolResult; python: ToolResult; bsdtar: ToolResult }
): string[] => {
  const absent = [missing(unzip), missing(python), missing(bsdtar)].filter(
    (problem): problem is string => problem !== null
  );
  if (absent.length > 0) {
    return absent;
  }
  const problems: string[] = [];
  if (unzip.code !== 0) {
    problems.push(`unzip -t exited ${unzip.code}: ${unzip.output.trim()}`);
  }
  const listed = bsdtar.output.split("\n").filter((line) => line !== "");
  if (bsdtar.code !== 0 || listed.length !== expected.length) {
    problems.push(
      `bsdtar: ${listed.length} entries (exit ${bsdtar.code}), not ${expected.length}`
    );
  }
  // Judged on its exit code first: a report printed before a failure is not
  // a clean read. A traceback's last line names the error.
  if (python.code !== 0) {
    const last = python.output.trim().split("\n").at(-1);
    return [
      ...problems,
      `python zipfile exited ${python.code}${last ? `: ${last}` : ""}`,
    ];
  }
  let report: PythonZipReport;
  try {
    report = JSON.parse(python.output) as PythonZipReport;
  } catch {
    return [...problems, `python zipfile: ${python.output.trim()}`];
  }
  if (report.badCrc !== null) {
    problems.push(`python zipfile: bad CRC-32 in ${report.badCrc}`);
  }
  if (report.entries.length !== expected.length) {
    problems.push(
      `python zipfile: ${report.entries.length} entries, not ${expected.length}`
    );
  }
  for (const [index, entry] of expected.entries()) {
    const read = report.entries[index];
    if (!read) {
      continue;
    }
    if (read.name !== entry.name) {
      problems.push(
        `entry ${index + 1}: name ${JSON.stringify(read.name)}, not ${JSON.stringify(entry.name)}`
      );
    }
    if (read.size !== entry.size) {
      problems.push(`${entry.name}: ${read.size} bytes, not ${entry.size}`);
    }
    if (!sameDateTime(read.dateTime, entry.dateTime)) {
      problems.push(
        `${entry.name}: dated ${read.dateTime.join("-")}, not ${entry.dateTime.join("-")}`
      );
    }
    // oxlint-disable-next-line no-bitwise -- a flag bit
    if ((read.flagBits & UTF8_FLAG) === 0) {
      problems.push(`${entry.name}: UTF-8 name flag (bit 11) not set`);
    }
  }
  return problems;
};

export interface FormatCheck {
  name: string;
  problems: string[];
}

/** The scorecard: one row per file, then every problem. */
export const formatScorecard = (checks: readonly FormatCheck[]): string => {
  const rows = checks.map(
    (check) =>
      `| ${check.name} | ${check.problems.length === 0 ? "pass" : `FAIL (${check.problems.length})`} |`
  );
  const failures = checks.flatMap((check) =>
    check.problems.map((problem) => `- ${check.name}: ${problem}`)
  );
  return [
    "| File | Result |",
    "| --- | --- |",
    ...rows,
    ...(failures.length > 0 ? ["", "Failing:", ...failures] : []),
  ].join("\n");
};
