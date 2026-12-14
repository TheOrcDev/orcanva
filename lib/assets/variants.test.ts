// Regression test for 2b618bb (fix(images)): the one-copy-per-photo index
// must leave erases out, but an index predicate can't cast an enum to text,
// so it names a position in the enum's sort order instead
// ("variant >= 'no-background'"). That only works while every kind that is
// never reused sorts before every kind that is. The order that counts is
// the database's, which the migrations build, so this replays them.
import { readdirSync, readFileSync } from "node:fs";

import { PgDialect, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { ASSET_VARIANTS, isReusableVariant } from "@/lib/assets/variants";
import type { AssetVariant } from "@/lib/assets/variants";
import { assets } from "@/lib/db/schema";

const DRIZZLE = new URL("../../drizzle/", import.meta.url);
const INDEX_NAME = "assets_owner_source_variant_idx";

const ENUM_STATEMENT =
  /CREATE TYPE "public"\."asset_variant" AS ENUM\((?<values>[^)]*)\)|ALTER TYPE "public"\."asset_variant" ADD VALUE '(?<value>[^']+)'(?:\s+(?<position>BEFORE|AFTER)\s+'(?<anchor>[^']+)')?/gu;
const QUOTED = /'(?<text>[^']+)'/gu;
const INDEX_WHERE = new RegExp(
  `CREATE UNIQUE INDEX "${INDEX_NAME}" [^;]* WHERE (?<where>[^;]+?);?(?:--> statement-breakpoint)?$`,
  "gmu"
);

const migrations = () =>
  readdirSync(DRIZZLE)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file) => readFileSync(new URL(file, DRIZZLE), "utf-8"));

/** The enum's values in the order Postgres sorts them, after every migration. */
const databaseOrder = (): string[] => {
  const order: string[] = [];
  for (const text of migrations()) {
    for (const { groups } of text.matchAll(ENUM_STATEMENT)) {
      if (groups?.values) {
        order.push(
          ...[...groups.values.matchAll(QUOTED)].map(
            (match) => match.groups?.text ?? ""
          )
        );
      } else if (groups?.value) {
        const anchor = groups.anchor ? order.indexOf(groups.anchor) : -1;
        const at = groups.position === "AFTER" ? anchor + 1 : anchor;
        order.splice(anchor === -1 ? order.length : at, 0, groups.value);
      }
    }
  }
  return order;
};

const isReusable = (variant: string) =>
  isReusableVariant(variant as AssetVariant);

const schemaPredicate = (): string => {
  const index = getTableConfig(assets).indexes.find(
    (candidate) => candidate.config.name === INDEX_NAME
  );
  const where = index?.config.where;
  return where ? new PgDialect().sqlToQuery(where).sql : "";
};

describe("asset variant sort order", () => {
  it("matches between the code and the database", () => {
    expect(databaseOrder()).toEqual([...ASSET_VARIANTS]);
  });

  it("puts every kind that is never reused before every kind that is", () => {
    const order = databaseOrder();
    const firstReusable = order.findIndex(isReusable);
    expect(firstReusable).toBeGreaterThanOrEqual(0);
    expect(order.slice(0, firstReusable).some(isReusable)).toBe(false);
    expect(order.slice(firstReusable).every(isReusable)).toBe(true);
  });
});

describe("the one-copy-per-photo index", () => {
  it("covers exactly the reused kinds, by sort position and with no cast", () => {
    const firstReusable = databaseOrder().find(isReusable);
    const predicate = schemaPredicate();
    expect(predicate).not.toContain("::");
    expect(predicate).toBe(`"assets"."variant" >= '${firstReusable}'`);
  });

  it("is created in the migrations with the schema's predicate", () => {
    const created = migrations().flatMap((text) =>
      [...text.matchAll(INDEX_WHERE)].map((match) => match.groups?.where)
    );
    expect(created.at(-1)).toBe(schemaPredicate());
  });
});
