// Plan 07 (find every hidden rule): pages are ordered in SQL, elements in
// JS with comparePositioned, which compares code units. The two agree only
// if every SQL sort on position, and on the id that breaks its ties, uses
// byte order (COLLATE "C"); a database default collation such as en_US
// sorts "B" after "a" and would show editors a different stacking order.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..", "..");
// Every directory with code that can send SQL, and the migrations
const SOURCE_DIRECTORIES = [
  "app",
  "components",
  "drizzle",
  "hooks",
  "lib",
  "mcp",
  "scripts",
];
const SOURCE_FILE = /\.(?:ts|tsx|mjs|sql)$/u;
const TEST_FILE = /\.test\.tsx?$/u;

// ORDER BY in any case, over line breaks, up to what ends the clause
const RAW_ORDER =
  /ORDER\s+BY\s+(?<clause>[^);`]*?)\s*(?=\)|;|`|\bLIMIT\b|\bOFFSET\b|$)/giu;
const BUILDER_ORDER = /\.orderBy\(/gu;
const PAGE_ORDER = /PAGE_ORDER = sql\.raw\(`(?<clause>[^`]*)`\)/u;
const WRAPPERS = /sql`|`|\$\{|\}|"/gu;
const TABLE_PREFIX = /\b\w+\./gu;
const SPACES = /\s+/gu;

// The one sort on position the browser agrees with: position, then id,
// both by bytes, ascending
const BYTE_ORDER = "POSITION COLLATE C, ID COLLATE C";

const sources = (): { file: string; text: string }[] =>
  SOURCE_DIRECTORIES.flatMap((directory) =>
    readdirSync(path.join(ROOT, directory), { recursive: true })
      .map(String)
      .filter((name) => SOURCE_FILE.test(name) && !TEST_FILE.test(name))
      .map((name) => path.join(directory, name))
  ).map((file) => ({
    file,
    text: readFileSync(path.join(ROOT, file), "utf-8"),
  }));

// The argument list of a query-builder .orderBy( call, to its closing paren
const builderClause = (text: string, start: number): string => {
  let depth = 1;
  let end = start;
  while (depth > 0 && end < text.length) {
    if (text[end] === "(") {
      depth += 1;
    } else if (text[end] === ")") {
      depth -= 1;
    }
    end += 1;
  }
  return text.slice(start, end - 1);
};

const orderClauses = (text: string): string[] => [
  ...[...text.matchAll(RAW_ORDER)].map((match) => match.groups?.clause ?? ""),
  ...[...text.matchAll(BUILDER_ORDER)].map((match) =>
    builderClause(text, match.index + match[0].length)
  ),
];

/** A clause without quotes, table names, sql`` wrappers or case. */
const normalize = (clause: string): string =>
  clause
    .replaceAll(WRAPPERS, "")
    .replaceAll(TABLE_PREFIX, "")
    .replaceAll(SPACES, " ")
    .trim()
    .toUpperCase();

const sortsOnPosition = (clause: string): boolean =>
  normalize(clause).includes("POSITION");

const isByteOrdered = (clause: string): boolean =>
  normalize(clause) === BYTE_ORDER;

describe("SQL sorts on position", () => {
  it('PAGE_ORDER sorts position, then id, both COLLATE "C"', () => {
    const pages = readFileSync(
      path.join(ROOT, "lib", "db", "queries", "pages.ts"),
      "utf-8"
    );
    expect(pages.match(PAGE_ORDER)?.groups?.clause).toBe(
      'position COLLATE "C", id COLLATE "C"'
    );
  });

  it('every other sort on position is position, then id, both COLLATE "C"', () => {
    const checked: string[] = [];
    for (const { file, text } of sources()) {
      for (const clause of orderClauses(text)) {
        if (sortsOnPosition(clause)) {
          expect(isByteOrdered(clause), `${file}: ${clause}`).toBe(true);
          checked.push(file);
        }
      }
    }
    // getFirstPageId, both page backfills in migration 0016 and the
    // template export script; a parser that stops finding them would
    // otherwise pass without checking anything
    expect(checked.toSorted()).toEqual([
      "drizzle/0016_multi_page_contract.sql",
      "drizzle/0016_multi_page_contract.sql",
      "lib/db/queries/designs.ts",
      "scripts/export-template.ts",
    ]);
  });

  it("finds sorts written over several lines or in lower case", () => {
    expect(
      orderClauses('SELECT 1\n  ORDER BY\n    p."position",\n    p."id"\n)')
    ).toEqual(['p."position",\n    p."id"']);
    expect(orderClauses("select 1 order by position, id limit 1")).toEqual([
      "position, id",
    ]);
    expect(orderClauses("ORDER BY POSITION, ID;")).toEqual(["POSITION, ID"]);
  });

  it("refuses a sort that is missing a collation, reversed or descending", () => {
    for (const clause of [
      'p."position", p."id"',
      'p."position" COLLATE "C"',
      'p."position" COLLATE "C", p."id"',
      "POSITION, ID",
      'p."id" COLLATE "C", p."position" COLLATE "C"',
      'p."position" COLLATE "C" DESC, p."id" COLLATE "C" DESC',
      `sql\`\${designPages.position} COLLATE "C"\`, sql\`\${designPages.id}\``,
    ]) {
      expect(sortsOnPosition(clause), clause).toBe(true);
      expect(isByteOrdered(clause), clause).toBe(false);
    }
    expect(
      isByteOrdered(
        `sql\`\${designPages.position} COLLATE "C"\`, sql\`\${designPages.id} COLLATE "C"\``
      )
    ).toBe(true);
  });
});
