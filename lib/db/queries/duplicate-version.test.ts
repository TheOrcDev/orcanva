// duplicateDesignForViewer on a real Postgres (PGlite): the copy's document
// version comes from the rows it copied, not only from the source row read
// before them
import type { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { duplicateDesignForViewer } from "@/lib/db/queries/duplicate";
import {
  createBoxElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { MOCKUPS_VERSION } from "@/lib/document/pages";
import { migratedDatabase } from "@/lib/testing/pglite";

vi.mock("server-only", () => ({}));

let database: PgliteDatabase & {
  batch: (queries: readonly PromiseLike<unknown>[]) => Promise<void>;
};

vi.mock("@/lib/db/client", () => ({ getDb: () => database }));
vi.mock("@/lib/storage/s3", () => ({ copyObject: vi.fn() }));

const SOURCE = "11111111-1111-4111-8111-111111111111";
const VIEWER = "33333333-3333-4333-8333-333333333333";
const PAGE = { height: 800, width: 800 };
const WHITE = '{"type":"solid","color":"#ffffff"}';

let db: PGlite;

const insertElement = async (data: object, id: string) => {
  await db.query(
    `INSERT INTO design_elements (design_id, id, position, data, page_id)
     VALUES ($1::uuid, $2, 'a0', $3, $4)`,
    [SOURCE, id, JSON.stringify(data), SOURCE]
  );
};

const versionOf = async (id: string) => {
  const result = await db.query<{ version: number }>(
    "SELECT version FROM designs WHERE id = $1",
    [id]
  );
  return result.rows[0]?.version;
};

beforeEach(async () => {
  db = await migratedDatabase();
  const orm = drizzle({ client: db });
  // neon-http's batch is one transaction; here the statements run in order
  database = Object.assign(orm, {
    batch: async (queries: readonly PromiseLike<unknown>[]) => {
      for (const query of queries) {
        // oxlint-disable-next-line no-await-in-loop -- in order, as a batch runs
        await query;
      }
    },
  });
  await db.exec(`
    INSERT INTO neon_auth."user" (id, name) VALUES ('${VIEWER}', 'Viewer');
    INSERT INTO designs (id, name, width, height, background, version, visibility)
    VALUES ('${SOURCE}', 'Source', 800, 800, '${WHITE}', 1, 'public');
    INSERT INTO design_pages (design_id, id, position, background)
    VALUES ('${SOURCE}', '${SOURCE}', 'a0', '${WHITE}');
  `);
}, 30_000);

describe("duplicateDesignForViewer", () => {
  it("keeps the source's version when the copy holds no mockup", async () => {
    await insertElement(createBoxElement("rect", PAGE), "rect");
    const { id } = await duplicateDesignForViewer({
      sourceId: SOURCE,
      viewerId: VIEWER,
    });
    expect(await versionOf(id)).toBe(1);
  });

  it("keeps a copy of padded mockups compatible with version 3", async () => {
    await insertElement(
      { ...createMockupElement(PAGE, TEST_PHONE), tightBox: undefined },
      "padded"
    );
    const { id } = await duplicateDesignForViewer({
      sourceId: SOURCE,
      viewerId: VIEWER,
    });
    expect(await versionOf(id)).toBe(3);
  });

  // The source row says 1, as it did when it was read, but a mockup is
  // among the rows the copy gets
  it("gives a copy holding a mockup the mockups version", async () => {
    // Exercise the handler's own version check independently of the
    // database fallback for older deployments.
    await db.exec(
      "ALTER TABLE design_elements DISABLE TRIGGER require_tight_mockup_version"
    );
    await insertElement(createMockupElement(PAGE, TEST_PHONE), "mockup");
    const { id } = await duplicateDesignForViewer({
      sourceId: SOURCE,
      viewerId: VIEWER,
    });
    expect(await versionOf(id)).toBe(MOCKUPS_VERSION);
  });
});
