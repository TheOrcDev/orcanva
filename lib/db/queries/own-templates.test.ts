// My templates on a real Postgres (PGlite): who may mark, list and start
// from a template, and what a design started from one shares with it
// (nothing but the uploads its photos point at)
import type { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBoxElement, createImageElement } from "@/lib/document/factories";
import { migratedDatabase } from "@/lib/testing/pglite";

vi.mock("server-only", () => ({}));

let database: PgliteDatabase & {
  batch: (queries: readonly PromiseLike<unknown>[]) => Promise<unknown[]>;
};
let viewer: { id: string } | null = null;

const copyObject = vi.fn<(from: string, to: string) => Promise<void>>();

vi.mock("@/lib/db/client", () => ({ getDb: () => database }));
vi.mock("@/lib/storage/s3", () => ({
  copyObject: (from: string, to: string) => copyObject(from, to),
  deleteObject: () => Promise.resolve(),
}));
vi.mock("@/lib/storage/cdn", () => ({
  purgeStorageCache: () => Promise.resolve(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => null }));
vi.mock("@/lib/auth/server", () => ({
  getViewer: () => Promise.resolve(viewer),
  requireViewer: () =>
    viewer ? Promise.resolve(viewer) : Promise.reject(new Error("Sign in")),
}));

const { createDesignFromMyTemplate, listMyTemplates, setDesignTemplate } =
  await import("@/lib/actions/templates");
const { deleteDesign, duplicateDesign, setDesignVisibility } =
  await import("@/lib/actions/designs");
const { listDesignAssets } = await import("@/lib/db/queries/assets");
const { getDesignContent } = await import("@/lib/db/queries/designs");

const OWNER = "33333333-3333-4333-8333-333333333333";
const FRIEND = "44444444-4444-4444-8444-444444444444";
const STRANGER = "55555555-5555-4555-8555-555555555555";
const TEMPLATE = "11111111-1111-4111-8111-111111111111";
const GUEST_DESIGN = "22222222-2222-4222-8222-222222222222";
const SECOND_PAGE = "page-two";
const PHOTO = "66666666-6666-4666-8666-666666666666";
const WHITE = '{"type":"solid","color":"#ffffff"}';
const BLACK = '{"type":"solid","color":"#000000"}';
const PAGE = { height: 720, width: 1280 };

let db: PGlite;

const as = (id: string | null) => {
  viewer = id ? { id } : null;
};

const insertElement = (data: object, id: string, pageId: string) =>
  db.query(
    `INSERT INTO design_elements (design_id, id, position, data, page_id)
     VALUES ($1::uuid, $2, 'a0', $3, $4)`,
    [TEMPLATE, id, JSON.stringify(data), pageId]
  );

const isMarked = async (id: string) => {
  const { rows } = await db.query<{ is_template: boolean }>(
    "SELECT is_template FROM designs WHERE id = $1",
    [id]
  );
  return rows[0]?.is_template;
};

const countDesigns = async () => {
  const { rows } = await db.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM designs"
  );
  return rows[0]?.total;
};

beforeEach(async () => {
  copyObject.mockReset().mockResolvedValue();
  db = await migratedDatabase();
  // neon-http's batch is one transaction, so here it is too. One connection
  // means one at a time: the tests never run two batches at once.
  database = Object.assign(drizzle({ client: db }), {
    batch: async (queries: readonly PromiseLike<unknown>[]) => {
      const results: unknown[] = [];
      await db.exec("BEGIN");
      try {
        for (const query of queries) {
          // oxlint-disable-next-line no-await-in-loop -- in order, as a batch runs
          results.push(await query);
        }
        await db.exec("COMMIT");
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
      return results;
    },
  });
  // Two pages (the second first made, so order comes from the position),
  // a photo on the first, shared with a friend; and a design a guest made
  await db.exec(`
    INSERT INTO neon_auth."user" (id, name) VALUES
      ('${OWNER}', 'Owner'), ('${FRIEND}', 'Friend'), ('${STRANGER}', 'Stranger');
    INSERT INTO designs (id, name, owner_id, width, height, background, visibility, thumbnail_key)
    VALUES
      ('${TEMPLATE}', 'Surprised face', '${OWNER}', 1280, 720, '${WHITE}', 'private', 'thumbnails/template.jpg'),
      ('${GUEST_DESIGN}', 'By a guest', NULL, 1280, 720, '${WHITE}', 'public', NULL);
    INSERT INTO design_pages (design_id, id, position, background) VALUES
      ('${TEMPLATE}', '${SECOND_PAGE}', 'a1', '${BLACK}'),
      ('${TEMPLATE}', '${TEMPLATE}', 'a0', '${WHITE}');
    INSERT INTO design_shares (design_id, email, token_hash, user_id)
    VALUES ('${TEMPLATE}', 'friend@example.com', 'hash', '${FRIEND}');
    INSERT INTO assets (id, key, mime_type, original_name, owner_id, size_bytes, width, height, status)
    VALUES ('${PHOTO}', 'uploads/face.png', 'image/png', 'face.png', '${OWNER}', 1, 400, 400, 'ready');
  `);
  await insertElement(
    {
      ...createImageElement({ height: 400, id: PHOTO, width: 400 }, PAGE),
      id: "face",
    },
    "face",
    TEMPLATE
  );
  await insertElement(
    { ...createBoxElement("rect", PAGE), id: "box" },
    "box",
    SECOND_PAGE
  );
  as(OWNER);
}, 30_000);

afterEach(() => db.close());

describe("setDesignTemplate", () => {
  it("lets the owner mark and unmark a design", async () => {
    await setDesignTemplate({ id: TEMPLATE, isTemplate: true });
    expect(await isMarked(TEMPLATE)).toBe(true);
    await setDesignTemplate({ id: TEMPLATE, isTemplate: false });
    expect(await isMarked(TEMPLATE)).toBe(false);
  });

  it.each([
    ["someone it's shared with", FRIEND],
    ["a stranger", STRANGER],
    ["a guest", null],
  ])("refuses %s, even on a public design", async (_who, id) => {
    await setDesignVisibility({ id: TEMPLATE, visibility: "public" });
    as(id);
    await expect(
      setDesignTemplate({ id: TEMPLATE, isTemplate: true })
    ).rejects.toThrow();
    expect(await isMarked(TEMPLATE)).toBe(false);
  });

  it.each([
    ["an account", OWNER],
    ["a guest", null],
  ])("refuses %s on a design nobody owns", async (_who, id) => {
    as(id);
    await expect(
      setDesignTemplate({ id: GUEST_DESIGN, isTemplate: true })
    ).rejects.toThrow();
    expect(await isMarked(GUEST_DESIGN)).toBe(false);
  });
});

describe("listMyTemplates", () => {
  it("lists only marked designs, and only to their owner", async () => {
    expect(await listMyTemplates()).toEqual([]);
    await setDesignTemplate({ id: TEMPLATE, isTemplate: true });
    // Public, so everyone can open it: still nobody else's template
    await setDesignVisibility({ id: TEMPLATE, visibility: "public" });
    expect(await listMyTemplates()).toMatchObject([
      { height: 720, id: TEMPLATE, name: "Surprised face", width: 1280 },
    ]);
    for (const id of [FRIEND, STRANGER, null]) {
      as(id);
      // oxlint-disable-next-line no-await-in-loop -- one viewer at a time
      expect(await listMyTemplates()).toEqual([]);
    }
  });
});

describe("createDesignFromMyTemplate", () => {
  beforeEach(() => setDesignTemplate({ id: TEMPLATE, isTemplate: true }));

  it("copies every page, in order, into a private design that is no template", async () => {
    const { id } = await createDesignFromMyTemplate({ templateId: TEMPLATE });
    const copy = await getDesignContent(id);
    const template = await getDesignContent(TEMPLATE);
    expect(copy?.row).toMatchObject({
      height: 720,
      isTemplate: false,
      ownerId: OWNER,
      visibility: "private",
      width: 1280,
    });
    expect(copy?.pages).toHaveLength(2);
    expect(copy?.pages).toEqual(template?.pages);
    expect(
      copy?.pages.map((page) => page.document.elements.map((item) => item.id))
    ).toEqual([["face"], ["box"]]);
    // Its own preview file, since deleting the template deletes the template's
    expect(copy?.row.thumbnailKey).toBeTruthy();
    expect(copy?.row.thumbnailKey).not.toBe("thumbnails/template.jpg");
  });

  it("numbers the designs it makes, and takes a name when given one", async () => {
    const names: (string | undefined)[] = [];
    for (const name of [undefined, undefined, "Episode 12"]) {
      // oxlint-disable-next-line no-await-in-loop -- each looks at the last
      const { id } = await createDesignFromMyTemplate({
        name,
        templateId: TEMPLATE,
      });
      // oxlint-disable-next-line no-await-in-loop -- each looks at the last
      const content = await getDesignContent(id);
      names.push(content?.row.name);
    }
    expect(names).toEqual([
      "Surprised face (1)",
      "Surprised face (2)",
      "Episode 12",
    ]);
  });

  it("is public only when asked, and still no template", async () => {
    const { id } = await createDesignFromMyTemplate({
      templateId: TEMPLATE,
      visibility: "public",
    });
    const copy = await getDesignContent(id);
    expect(copy?.row).toMatchObject({
      isTemplate: false,
      ownerId: OWNER,
      visibility: "public",
    });
  });

  it("leaves the template alone when the new design changes", async () => {
    const before = await getDesignContent(TEMPLATE);
    const { id } = await createDesignFromMyTemplate({ templateId: TEMPLATE });
    await db.query(
      `UPDATE design_elements SET data = jsonb_set(data, '{x}', '999') WHERE design_id = $1`,
      [id]
    );
    await db.query(
      "DELETE FROM design_pages WHERE design_id = $1 AND id = $2",
      [id, SECOND_PAGE]
    );
    expect(await getDesignContent(TEMPLATE)).toEqual(before);
  });

  it("keeps the new design whole, photo too, when the template is changed and deleted", async () => {
    const { id } = await createDesignFromMyTemplate({ templateId: TEMPLATE });
    const before = await getDesignContent(id);
    await db.query("DELETE FROM design_elements WHERE design_id = $1", [
      TEMPLATE,
    ]);
    await deleteDesign(TEMPLATE);
    expect(await getDesignContent(TEMPLATE)).toBeNull();
    expect(await getDesignContent(id)).toEqual(before);
    const photos = await listDesignAssets(id);
    expect(photos.map((photo) => photo.id)).toEqual([PHOTO]);
  });

  it.each([
    ["someone it's shared with", FRIEND],
    ["a stranger", STRANGER],
    ["a guest", null],
  ])("refuses %s, even on a public template", async (_who, id) => {
    await setDesignVisibility({ id: TEMPLATE, visibility: "public" });
    const before = await countDesigns();
    as(id);
    await expect(
      createDesignFromMyTemplate({ templateId: TEMPLATE })
    ).rejects.toThrow();
    expect(await countDesigns()).toBe(before);
  });

  it("refuses the owner's design once it's no longer a template", async () => {
    await setDesignTemplate({ id: TEMPLATE, isTemplate: false });
    await expect(
      createDesignFromMyTemplate({ templateId: TEMPLATE })
    ).rejects.toThrow("Template not found");
  });

  it("isn't carried over by Make a copy", async () => {
    const { id } = await duplicateDesign(TEMPLATE);
    expect(await isMarked(id)).toBe(false);
  });
});
