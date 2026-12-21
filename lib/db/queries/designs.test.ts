import { drizzle } from "drizzle-orm/pglite";
import { expect, it, vi } from "vitest";

import { getDesignContent } from "@/lib/db/queries/designs";
import { createMockupElement } from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { migratedDatabase } from "@/lib/testing/pglite";

vi.mock("server-only", () => ({}));
const getDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/client", () => ({ getDb }));

it("reads the document version, pages and elements in one repeatable snapshot", async () => {
  const db = await migratedDatabase();
  try {
    const id = "11111111-1111-4111-8111-111111111111";
    const mockup = createMockupElement({ height: 800, width: 800 }, TEST_PHONE);
    await db.exec(`
      INSERT INTO designs (id, name, width, height, version)
      VALUES ('${id}', 'Design', 800, 800, 3);
      INSERT INTO design_pages (design_id, id, position, background)
      VALUES ('${id}', 'page', 'a0', '{"type":"solid","color":"#ffffff"}');
    `);
    await db.query(
      "INSERT INTO design_elements (design_id, page_id, id, position, data) VALUES ($1, 'page', $2, 'a0', $3)",
      [id, mockup.id, JSON.stringify(mockup)]
    );
    // Run the batch as one transaction, as neon-http does. PGlite has
    // one connection, so check the database's actual isolation level.
    const isolation: string[] = [];
    const batch = async (queries: readonly PromiseLike<unknown>[]) => {
      const results = [];
      await db.exec("BEGIN");
      for (const query of queries) {
        // oxlint-disable-next-line no-await-in-loop -- the batch runs in order
        results.push(await query);
      }
      const level = await db.query<{ transaction_isolation: string }>(
        "SHOW transaction_isolation"
      );
      isolation.push(...level.rows.map((row) => row.transaction_isolation));
      await db.exec("COMMIT");
      return results;
    };
    getDb.mockReturnValue(Object.assign(drizzle({ client: db }), { batch }));
    const content = await getDesignContent(id);
    expect(isolation).toEqual(["repeatable read"]);
    expect(content?.row.version).toBe(4);
    expect(content?.pages[0]?.id).toBe("page");
    expect(content?.pages[0]?.document.elements[0]).toMatchObject({
      id: mockup.id,
      tightBox: true,
    });
  } finally {
    await db.close();
  }
}, 30_000);
