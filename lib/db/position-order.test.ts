// Plan 07 (find every hidden rule): pages are ordered in SQL, elements in
// JS with comparePositioned, which compares code units. The two agree only
// if every SQL sort on position, and on the id that breaks its ties, uses
// byte order (COLLATE "C"); a database default collation such as en_US
// sorts "B" after "a" and would show editors a different stacking order.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..", "..");
const QUERIES = path.join("lib", "db", "queries");

const RAW_ORDER = /ORDER BY (?<clause>[^\n)]*)/giu;
const BUILDER_ORDER = /\.orderBy\(/gu;
const PAGE_ORDER = /PAGE_ORDER = sql\.raw\(`(?<clause>[^`]*)`\)/u;
const POSITION = /position/gu;
const POSITION_COLLATED = /position"?\}?\s+COLLATE "C"/gu;
const TIE = /\bid"?\}?(?=\s|,|`|$)/gu;
const TIE_COLLATED = /\bid"?\}?\s+COLLATE "C"/gu;

const sources = (): { file: string; text: string }[] => {
  const queries = readdirSync(path.join(ROOT, QUERIES))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => path.join(QUERIES, name));
  const migrations = readdirSync(path.join(ROOT, "drizzle"))
    .filter((name) => name.endsWith(".sql"))
    .map((name) => path.join("drizzle", name));
  return [...queries, ...migrations].map((file) => ({
    file,
    text: readFileSync(path.join(ROOT, file), "utf-8"),
  }));
};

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

const count = (text: string, pattern: RegExp): number =>
  text.match(pattern)?.length ?? 0;

/** Every position, and every id beside it, sorted by bytes. */
const isByteOrdered = (clause: string): boolean =>
  count(clause, POSITION) === count(clause, POSITION_COLLATED) &&
  count(clause, TIE) === count(clause, TIE_COLLATED) &&
  count(clause, TIE) > 0;

describe("SQL sorts on position", () => {
  it('PAGE_ORDER sorts position, then id, both COLLATE "C"', () => {
    const pages = readFileSync(path.join(ROOT, QUERIES, "pages.ts"), "utf-8");
    expect(pages.match(PAGE_ORDER)?.groups?.clause).toBe(
      'position COLLATE "C", id COLLATE "C"'
    );
  });

  it('every other sort on position uses COLLATE "C" for position and id', () => {
    const checked: string[] = [];
    for (const { file, text } of sources()) {
      for (const clause of orderClauses(text)) {
        if (clause.includes("position")) {
          expect(isByteOrdered(clause), `${file}: ${clause}`).toBe(true);
          checked.push(file);
        }
      }
    }
    // getFirstPageId and both page backfills in migration 0016; a parser
    // that stops finding them would otherwise pass without checking
    expect(checked.toSorted()).toEqual([
      "drizzle/0016_multi_page_contract.sql",
      "drizzle/0016_multi_page_contract.sql",
      "lib/db/queries/designs.ts",
    ]);
  });

  it("finds a sort that is missing its collation", () => {
    expect(isByteOrdered('p."position", p."id"')).toBe(false);
    expect(isByteOrdered('p."position" COLLATE "C"')).toBe(false);
    expect(isByteOrdered('p."position" COLLATE "C", p."id"')).toBe(false);
    expect(
      isByteOrdered(
        `sql\`\${designPages.position} COLLATE "C"\`, sql\`\${designPages.id}\``
      )
    ).toBe(false);
  });
});
