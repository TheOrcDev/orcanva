// restoreVersion on a real Postgres (PGlite) with the app's migrations: a
// tab whose code is older than the design can't put back a version from
// before the design's first mockup, and the check is made on the locked row
import type { PGlite } from "@electric-sql/pglite";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { restoreVersion, saveNamedVersion } from "@/lib/db/queries/versions";
import {
  createBoxElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { MOCKUPS_VERSION } from "@/lib/document/pages";
import { DOCUMENT_VERSION } from "@/lib/document/schema";
import { migratedDatabase } from "@/lib/testing/pglite";

vi.mock("server-only", () => ({}));

let database: PgliteDatabase;
const executed: string[] = [];

vi.mock("@/lib/db/client", () => ({ getDb: () => database }));
vi.mock("@/lib/storage/s3", () => ({
  copyObject: vi.fn(),
  deleteObject: vi.fn(),
}));

const DESIGN = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const OWNER = { id: "33333333-3333-4333-8333-333333333333", name: "Owner" };
const STRANGER = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Stranger",
};
const PAGE = { height: 800, width: 800 };
const WHITE = '{"type":"solid","color":"#ffffff"}';
const LEGACY = 2;

let db: PGlite;

const insertElement = async (data: object, id: string, position: string) => {
  await db.query(
    `INSERT INTO design_elements (design_id, id, position, data, page_id)
     VALUES ($1::uuid, $2, $3, $4, $1::text)`,
    [DESIGN, id, position, JSON.stringify(data)]
  );
};

const elementIds = async () => {
  const result = await db.query<{ id: string }>(
    "SELECT id FROM design_elements ORDER BY id"
  );
  return result.rows.map((row) => row.id);
};

const restoreSeq = async () => {
  const result = await db.query<{ restore_seq: number }>(
    "SELECT restore_seq FROM designs WHERE id = $1",
    [DESIGN]
  );
  return result.rows[0]?.restore_seq;
};

// A version from before the design's first mockup, then the mockup a
// collaborator adds, which raises the design to MOCKUPS_VERSION
const versionFromBeforeMockups = async (): Promise<string> => {
  await insertElement(createBoxElement("rect", PAGE), "rect", "a0");
  const saved = await saveNamedVersion({
    designId: DESIGN,
    name: "Before mockups",
    viewer: OWNER,
  });
  if (!saved?.id) {
    throw new Error("No version was saved");
  }
  await insertElement(createMockupElement(PAGE, TEST_PHONE), "mockup", "a1");
  await db.query("UPDATE designs SET version = $1 WHERE id = $2", [
    MOCKUPS_VERSION,
    DESIGN,
  ]);
  return saved.id;
};

beforeEach(async () => {
  db = await migratedDatabase();
  executed.length = 0;
  const orm = drizzle({ client: db });
  const execute = orm.execute.bind(orm);
  const dialect = new PgDialect();
  // Records the SQL each statement runs, for the shape checks below
  database = Object.assign(orm, {
    execute: (query: Parameters<typeof orm.execute>[0]) => {
      if (typeof query !== "string" && "getSQL" in query) {
        executed.push(dialect.sqlToQuery(query.getSQL()).sql);
      }
      return execute(query);
    },
  });
  await db.exec(`
    INSERT INTO neon_auth."user" (id, name) VALUES
      ('${OWNER.id}', '${OWNER.name}'), ('${STRANGER.id}', '${STRANGER.name}');
    INSERT INTO designs (id, name, width, height, background, version, visibility, owner_id)
    VALUES ('${DESIGN}', 'Design', 800, 800, '${WHITE}', 1, 'private', '${OWNER.id}');
    INSERT INTO design_pages (design_id, id, position, background)
    VALUES ('${DESIGN}', '${DESIGN}', 'a0', '${WHITE}');
  `);
}, 30_000);

describe("restoreVersion and document versions", () => {
  it("refuses a tab older than the design, keeping the mockup", async () => {
    const versionId = await versionFromBeforeMockups();
    const outcome = await restoreVersion({
      clientId: CLIENT,
      clientVersion: LEGACY,
      designId: DESIGN,
      versionId,
      viewer: OWNER,
    });
    expect(outcome).toEqual({ status: "outdated" });
    expect(await elementIds()).toEqual(["mockup", "rect"]);
    expect(await restoreSeq()).toBe(0);
  });

  it("restores for a tab that reads the design", async () => {
    const versionId = await versionFromBeforeMockups();
    const outcome = await restoreVersion({
      clientId: CLIENT,
      clientVersion: DOCUMENT_VERSION,
      designId: DESIGN,
      versionId,
      viewer: OWNER,
    });
    expect(outcome.status).toBe("restored");
    expect(await elementIds()).toEqual(["rect"]);
    expect(await restoreSeq()).toBe(1);
  });

  it("keeps restores from older code working on designs without mockups", async () => {
    await insertElement(createBoxElement("rect", PAGE), "rect", "a0");
    const saved = await saveNamedVersion({
      designId: DESIGN,
      name: "One",
      viewer: OWNER,
    });
    await db.query("DELETE FROM design_elements");
    const outcome = await restoreVersion({
      clientId: CLIENT,
      clientVersion: LEGACY,
      designId: DESIGN,
      versionId: saved?.id ?? "",
      viewer: OWNER,
    });
    expect(outcome.status).toBe("restored");
    expect(await elementIds()).toEqual(["rect"]);
  });

  it("says not found, not outdated, to a viewer without access", async () => {
    const versionId = await versionFromBeforeMockups();
    const outcome = await restoreVersion({
      clientId: CLIENT,
      clientVersion: LEGACY,
      designId: DESIGN,
      versionId,
      viewer: STRANGER,
    });
    expect(outcome).toEqual({ status: "not-found" });
    expect(await elementIds()).toEqual(["mockup", "rect"]);
  });

  it("says a version newer than this code can read is unreadable", async () => {
    const versionId = await versionFromBeforeMockups();
    await db.query("UPDATE design_versions SET doc_version = $1", [
      DOCUMENT_VERSION + 1,
    ]);
    await db.query("UPDATE designs SET version = $1", [DOCUMENT_VERSION + 1]);
    const outcome = await restoreVersion({
      clientId: CLIENT,
      clientVersion: DOCUMENT_VERSION + 1,
      designId: DESIGN,
      versionId,
      viewer: OWNER,
    });
    expect(outcome).toEqual({ status: "unreadable" });
  });
});

// PGlite is one connection, so a restore can't race a save here. Under
// READ COMMITTED a plain read of `designs` keeps the statement's snapshot,
// while SELECT FOR UPDATE returns the row as a write it waited behind left
// it, so access, the outdated flag and the update all come from the locked
// row.
describe("restoreVersion under concurrent writes", () => {
  it("decides on the locked design row", async () => {
    const versionId = await versionFromBeforeMockups();
    await restoreVersion({
      clientId: CLIENT,
      clientVersion: LEGACY,
      designId: DESIGN,
      versionId,
      viewer: OWNER,
    });
    const text = executed.at(-1) ?? "";
    const finalSelect = text.slice(
      text.lastIndexOf("SELECT pg_current_xact_id")
    );
    expect(text).toMatch(
      /locked AS \(\s*SELECT id, version FROM designs[\s\S]*?FOR UPDATE\s*\)/u
    );
    expect(text).toMatch(/AND locked\.version <= \$\d+/u);
    expect(text).toMatch(/version\.doc_version <= locked\.version/u);
    expect(finalSelect).toMatch(
      /EXISTS \(SELECT 1 FROM locked WHERE locked\.version > \$\d+\) AS outdated/u
    );
    expect(finalSelect).not.toMatch(/FROM designs/u);
  });
});
