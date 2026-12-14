// Regression test for 2b618bb (fix(images)): the one-copy-per-photo index
// must leave erases out, but an index predicate can't cast an enum to text,
// so it names a position in the enum's sort order instead
// ("variant >= 'no-background'"). That only works while every kind that is
// never reused sorts before every kind that is. The order that counts is
// the database's, which the migrations build, so this replays them in the
// order drizzle runs them (drizzle/meta/_journal.json).
import { readFileSync } from "node:fs";

import { PgDialect, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { ASSET_VARIANTS, isReusableVariant } from "@/lib/assets/variants";
import type { AssetVariant } from "@/lib/assets/variants";
import { assets } from "@/lib/db/schema";

const DRIZZLE = new URL("../../drizzle/", import.meta.url);
const INDEX_NAME = "assets_owner_source_variant_idx";
const BREAKPOINT = "--> statement-breakpoint";

const CREATE_ENUM =
  /^CREATE TYPE "public"\."asset_variant" AS ENUM\((?<values>[^)]*)\)$/u;
const ADD_VALUE =
  /^ALTER TYPE "public"\."asset_variant" ADD VALUE (?<ifNotExists>IF NOT EXISTS )?'(?<value>[^']+)'(?:\s+(?<position>BEFORE|AFTER)\s+'(?<anchor>[^']+)')?$/u;
const QUOTED = /'(?<text>[^']+)'/gu;
const CREATE_INDEX = new RegExp(
  `^CREATE UNIQUE INDEX (?:IF NOT EXISTS )?"${INDEX_NAME}" .*?(?: WHERE (?<where>.+))?$`,
  "su"
);
const DROP_INDEX = new RegExp(
  `^DROP INDEX (?:IF EXISTS )?(?:"public"\\.)?"${INDEX_NAME}"`,
  "u"
);
const TRAILING_SEMICOLON = /;\s*$/u;

interface Migration {
  /** Position in drizzle's journal, which is the order it runs them */
  idx: number;
  statements: string[];
}

interface EnumValue {
  value: string;
  /** Created with the type itself, not by ADD VALUE */
  fromCreate: boolean;
  idx: number;
}

interface IndexState {
  where: string | undefined;
  idx: number;
}

const migrations = (): Migration[] => {
  const journal = JSON.parse(
    readFileSync(new URL("meta/_journal.json", DRIZZLE), "utf-8")
  ) as { entries: { idx: number; tag: string }[] };
  return journal.entries
    .toSorted((a, b) => a.idx - b.idx)
    .map(({ idx, tag }) => ({
      idx,
      statements: readFileSync(new URL(`${tag}.sql`, DRIZZLE), "utf-8")
        .split(BREAKPOINT)
        .map((statement) => statement.trim().replace(TRAILING_SEMICOLON, ""))
        .filter(Boolean),
    }));
};

const addValue = (
  order: EnumValue[],
  groups: Record<string, string | undefined>,
  idx: number
) => {
  const value = groups.value ?? "";
  if (groups.ifNotExists && order.some((entry) => entry.value === value)) {
    return;
  }
  const anchor = order.findIndex((entry) => entry.value === groups.anchor);
  const entry = { fromCreate: false, idx, value };
  if (anchor === -1) {
    order.push(entry);
  } else {
    order.splice(groups.position === "AFTER" ? anchor + 1 : anchor, 0, entry);
  }
};

/** The enum as Postgres sorts it, and the index as the last migration left it. */
const replay = (): { order: EnumValue[]; index: IndexState | undefined } => {
  const order: EnumValue[] = [];
  let index: IndexState | undefined;
  for (const { idx, statements } of migrations()) {
    for (const statement of statements) {
      const created = CREATE_ENUM.exec(statement)?.groups?.values;
      const added = ADD_VALUE.exec(statement)?.groups;
      const createdIndex = CREATE_INDEX.exec(statement)?.groups;
      if (created) {
        for (const match of created.matchAll(QUOTED)) {
          order.push({
            fromCreate: true,
            idx,
            value: match.groups?.text ?? "",
          });
        }
      } else if (added) {
        addValue(order, added, idx);
      } else if (createdIndex) {
        index = { idx, where: createdIndex.where?.trim() };
      } else if (DROP_INDEX.test(statement)) {
        index = undefined;
      }
    }
  }
  return { index, order };
};

const isReusable = ({ value }: EnumValue) =>
  isReusableVariant(value as AssetVariant);

const schemaPredicate = (): string => {
  const index = getTableConfig(assets).indexes.find(
    (candidate) => candidate.config.name === INDEX_NAME
  );
  const where = index?.config.where;
  return where ? new PgDialect().sqlToQuery(where).sql : "";
};

describe("asset variant sort order", () => {
  it("matches between the code and the database", () => {
    expect(replay().order.map(({ value }) => value)).toEqual([
      ...ASSET_VARIANTS,
    ]);
  });

  it("puts every kind that is never reused before every kind that is", () => {
    const { order } = replay();
    const firstReusable = order.findIndex(isReusable);
    expect(firstReusable).toBeGreaterThanOrEqual(0);
    expect(order.slice(0, firstReusable).some(isReusable)).toBe(false);
    expect(order.slice(firstReusable).every(isReusable)).toBe(true);
  });
});

describe("the one-copy-per-photo index", () => {
  it("covers exactly the reused kinds, by sort position and with no cast", () => {
    const firstReusable = replay().order.find(isReusable);
    const predicate = schemaPredicate();
    expect(predicate).not.toContain("::");
    expect(predicate).toBe(`"assets"."variant" >= '${firstReusable?.value}'`);
  });

  it("is last created in the migrations with the schema's predicate", () => {
    const { index } = replay();
    expect(index).toBeDefined();
    expect(index?.where).toBe(schemaPredicate());
  });

  // Postgres can't use an enum value in the transaction that added it, and
  // drizzle runs every pending migration in one transaction. So the value
  // the predicate names must come with the type itself, in an earlier
  // migration, not from a later ADD VALUE.
  it("names a kind that exists before the migration that uses it", () => {
    const { index, order } = replay();
    const firstReusable = order.find(isReusable);
    expect(firstReusable?.fromCreate).toBe(true);
    expect(firstReusable?.idx).toBeLessThan(index?.idx ?? -1);
  });
});
