// The save statement on a real Postgres (PGlite) with the app's migrations:
// a design that holds a mockup refuses batches from code that can't read it
import type { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { changesStatement } from "@/lib/db/queries/changes";
import {
  createBoxElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { MOCKUPS_VERSION } from "@/lib/document/pages";
import { migratedDatabase, runSql } from "@/lib/testing/pglite";

vi.mock("server-only", () => ({}));

const DESIGN = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const PAGE = { height: 800, width: 800 };
const LEGACY = 2;
const CURRENT = MOCKUPS_VERSION;

interface Saved {
  found: number;
  outdated: boolean;
}

let db: PGlite;

const statementOf = (
  clientVersion: number
): Parameters<typeof changesStatement>[0] => ({
  clientId: CLIENT,
  clientVersion,
  deletes: [],
  designId: DESIGN,
  firstPageBackground: null,
  name: null,
  pageDeletes: [],
  pages: [],
  size: null,
  viewer: null,
  writes: [],
});

const save = async (
  clientVersion: number,
  changes: Partial<Parameters<typeof changesStatement>[0]>
): Promise<Saved> => {
  const [row] = await runSql<Saved>(
    db,
    changesStatement({ ...statementOf(clientVersion), ...changes })
  );
  if (!row) {
    throw new Error("The statement returned no row");
  }
  return row;
};

const versionOf = async () => {
  const [row] = await runSql<{ version: number }>(
    db,
    sql`SELECT version FROM designs WHERE id = ${DESIGN}::uuid`
  );
  return row?.version;
};

const elementIds = async () => {
  const rows = await runSql<{ id: string }>(
    db,
    sql`SELECT id FROM design_elements ORDER BY id`
  );
  return rows.map((row) => row.id);
};

beforeEach(async () => {
  db = await migratedDatabase();
  // Test the save statement on its own. The fallback for retained servers
  // has separate coverage in mockup-version.test.ts.
  await db.exec(`
    ALTER TABLE design_elements DISABLE TRIGGER require_tight_mockup_version;
    INSERT INTO designs (id, name, width, height, background, version, visibility)
    VALUES ('${DESIGN}', 'Design', 800, 800, '{"type":"solid","color":"#ffffff"}', 1, 'public');
    INSERT INTO design_pages (design_id, id, position, background)
    VALUES ('${DESIGN}', '${DESIGN}', 'a0', '{"type":"solid","color":"#ffffff"}');
  `);
}, 30_000);

describe("changesStatement and document versions", () => {
  const rect = { ...createBoxElement("rect", PAGE), id: "rect" };
  const mockup = { ...createMockupElement(PAGE, TEST_PHONE), id: "mockup" };
  const write = (data: typeof rect | typeof mockup, position: string) => ({
    data,
    mode: "create" as const,
    pageId: null,
    position,
  });

  it("keeps a design without mockups editable by older code", async () => {
    expect(await save(LEGACY, { writes: [write(rect, "a0")] })).toMatchObject({
      found: 1,
      outdated: false,
    });
    expect(await versionOf()).toBe(1);
  });

  it("raises a design to the mockups version when a mockup is written", async () => {
    await save(CURRENT, { writes: [write(mockup, "a0")] });
    expect(await versionOf()).toBe(MOCKUPS_VERSION);
  });

  it("keeps padded writes editable by version 3 until tight geometry arrives", async () => {
    const padded = { ...mockup, tightBox: undefined };
    const writes = [write(padded, "a0")];
    expect(await save(3, { writes })).toMatchObject({
      found: 1,
      outdated: false,
    });
    expect(await versionOf()).toBe(3);
    expect(await save(3, { writes })).toMatchObject({
      found: 1,
      outdated: false,
    });
    expect(await save(2, { writes })).toMatchObject({
      found: 0,
      outdated: true,
    });
    await save(CURRENT, {
      writes: [write(padded, "a0"), write({ ...mockup, id: "tight" }, "a1")],
    });
    expect(await versionOf()).toBe(CURRENT);
    expect(await save(3, { writes })).toMatchObject({
      found: 0,
      outdated: true,
    });
  });

  it("ignores missing rows and missing pages when choosing the minimum editor version", async () => {
    const padded = { ...mockup, tightBox: undefined };
    await save(3, { writes: [write(padded, "a0")] });
    const stale = {
      ...write({ ...mockup, id: "gone" }, "a1"),
      mode: "update" as const,
    };
    const orphan = {
      ...write({ ...mockup, id: "orphan" }, "a2"),
      pageId: "deleted-page",
    };
    await save(CURRENT, { writes: [stale, orphan] });
    expect(await elementIds()).toEqual([mockup.id]);
    expect(await versionOf()).toBe(3);
    expect(await save(3, { writes: [write(padded, "a0")] })).toMatchObject({
      found: 1,
      outdated: false,
    });
    await save(CURRENT, {
      writes: [{ ...write(mockup, "a0"), mode: "update" }],
    });
    expect(await versionOf()).toBe(CURRENT);
  });

  it("rejects both creates and updates from a stale writer", async () => {
    await save(CURRENT, { writes: [write(mockup, "a0")] });
    expect(
      await save(3, {
        writes: [
          {
            ...write({ ...mockup, tightBox: undefined }, "a0"),
            mode: "update",
          },
          write(rect, "a1"),
        ],
      })
    ).toMatchObject({ found: 0, outdated: true });
    expect(await elementIds()).toEqual([mockup.id]);
    const row = await db.query<{ tight: boolean }>(
      "SELECT (data->>'tightBox')::boolean AS tight FROM design_elements"
    );
    expect(row.rows[0]?.tight).toBe(true);
  });

  it("allows a mockup on a page created in the same batch", async () => {
    const page = {
      background: { color: "#ffffff", type: "solid" as const },
      id: "new-page",
      mode: "create" as const,
      position: "a1",
    };
    await save(CURRENT, {
      pages: [page],
      writes: [{ ...write(mockup, "a0"), pageId: page.id }],
    });
    expect(await elementIds()).toEqual([mockup.id]);
    expect(await versionOf()).toBe(CURRENT);
  });

  it("refuses a version 3 editor after tight geometry is saved", async () => {
    await save(CURRENT, { writes: [write(mockup, "a0")] });
    expect(await save(3, { deletes: [mockup.id] })).toMatchObject({
      found: 0,
      outdated: true,
    });
    expect(await elementIds()).toEqual([mockup.id]);
  });

  it("refuses a batch from older code once the design holds a mockup", async () => {
    await save(LEGACY, { writes: [write(rect, "a0")] });
    await save(CURRENT, { writes: [write(mockup, "a1")] });
    // A delete an older tab had queued before the mockup arrived
    expect(await save(LEGACY, { deletes: ["rect"] })).toMatchObject({
      found: 0,
      outdated: true,
    });
    expect(await save(LEGACY, { pageDeletes: [DESIGN] })).toMatchObject({
      found: 0,
      outdated: true,
    });
    expect(await elementIds()).toEqual(["mockup", "rect"]);
    expect(await save(CURRENT, { deletes: ["rect"] })).toMatchObject({
      found: 1,
      outdated: false,
    });
    expect(await elementIds()).toEqual(["mockup"]);
  });

  it("says a design is gone, not outdated, to a viewer who can't see it", async () => {
    await save(CURRENT, { writes: [write(mockup, "a0")] });
    await db.exec(`UPDATE designs SET visibility = 'private'`);
    expect(await save(LEGACY, { deletes: ["mockup"] })).toMatchObject({
      found: 0,
      outdated: false,
    });
  });
});

// PGlite is one connection, so two batches can't race here. What makes the
// race safe is the statement's shape: under READ COMMITTED a plain read of
// `designs` keeps the statement's snapshot, while SELECT FOR UPDATE returns
// the row as a write it waited behind left it. Both the update and the
// `outdated` flag must come from that locked row, or a batch from older
// code that waited behind the first mockup's batch reads "gone" (404).
describe("changesStatement under concurrent writes", () => {
  const text = new PgDialect().sqlToQuery(
    changesStatement(statementOf(LEGACY))
  ).sql;
  const finalSelect = text.slice(text.lastIndexOf("SELECT pg_current_xact_id"));

  it("locks the design row it checks access on", () => {
    expect(text).toMatch(
      /locked AS \(\s*SELECT id, version FROM designs\s+WHERE[^)]*"designs"\."visibility"[\s\S]*?FOR UPDATE\s*\)/u
    );
  });

  it("updates the design only through the locked row", () => {
    expect(text).toMatch(
      /writable AS \(\s*SELECT id FROM locked WHERE version <= \$\d+\s*\)/u
    );
    expect(text).toMatch(
      /WHERE id IN \(SELECT id FROM writable\)\s+RETURNING/u
    );
    expect(text.match(/FROM placed, writable AS design/gu)).toHaveLength(2);
  });

  it("says outdated from the locked row, not the statement's snapshot", () => {
    expect(finalSelect).toMatch(
      /EXISTS \(SELECT 1 FROM locked WHERE version > \$\d+\) AS outdated/u
    );
    expect(finalSelect).not.toMatch(/FROM designs/u);
  });
});
