import { drizzle } from "drizzle-orm/pg-proxy";
import { beforeEach, describe, expect, it, vi } from "vitest";

// delete_design removes data for good, so these run the real query builder
// and check the SQL it sends, through drizzle's proxy driver: no database
// is needed, and the rows it returns stand in for Postgres's answer.

vi.mock("server-only", () => ({}));

interface SentQuery {
  params: unknown[];
  sql: string;
}

const sent: SentQuery[] = [];
// The RETURNING row Postgres would give back (thumbnail_key, version keys),
// or none when the WHERE matched nothing
let returned: unknown[][] = [];

vi.mock("@/lib/db/client", () => ({
  getDb: () =>
    drizzle((sql, params) => {
      sent.push({ params, sql });
      return Promise.resolve({ rows: returned });
    }),
}));

const deleteObject = vi.fn<(key: string) => Promise<void>>();
const purgeStorageCache = vi.fn<(keys: readonly string[]) => Promise<void>>();

vi.mock("@/lib/storage/s3", () => ({
  deleteObject: (key: string) => deleteObject(key),
}));
vi.mock("@/lib/storage/cdn", () => ({
  purgeStorageCache: (keys: readonly string[]) => purgeStorageCache(keys),
}));

const viewer = { id: "", name: "Sam" };
vi.mock("@/lib/auth/server", () => ({
  requireViewer: () => Promise.resolve(viewer),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => null }));

const { deleteDesignWhere, deleteOwnedDesign } =
  await import("@/lib/db/queries/delete-design");
const { deleteDesign: deleteFromEditor } =
  await import("@/lib/actions/designs");

const DESIGN = "0b6f8f6e-2a4b-4d47-9c1e-6a0d4c7e5b21";
const OWNER = "8f1c0e1e-6c5d-4c71-9f7b-0b5a3a1d2e01";

// The WHERE clause, with $n placeholders swapped for their values
const whereOf = (query: SentQuery): string => {
  const where = /\bwhere\b(?<clause>.*?)\breturning\b/isu.exec(query.sql)
    ?.groups?.clause;
  return (where ?? "").replaceAll(/\$(?<index>\d+)/gu, (_match, index) =>
    String(query.params[Number(index) - 1])
  );
};

beforeEach(() => {
  sent.length = 0;
  returned = [];
  deleteObject.mockReset().mockResolvedValue();
  purgeStorageCache.mockReset().mockResolvedValue();
});

describe("deleteOwnedDesign (delete_design)", () => {
  it("deletes only a design whose owner is the viewer", async () => {
    returned = [["thumbs/a.png", null]];
    await deleteOwnedDesign({ designId: DESIGN, viewerId: OWNER });

    expect(sent).toHaveLength(1);
    const [query] = sent;
    expect(query?.sql).toMatch(/^delete from "designs"/u);
    // No admin or public-design branch: the owner and nobody else. A plain
    // `=` is also false for a NULL owner, so a guest's design never matches.
    expect(query && whereOf(query)).toBe(
      ` ("designs"."id" = ${DESIGN} and "designs"."owner_id" = ${OWNER}) `
    );
  });

  it("removes the thumbnail and every version's picture, then purges the CDN", async () => {
    returned = [["thumbs/a.png", ["versions/1.png", "versions/2.png"]]];
    await deleteOwnedDesign({ designId: DESIGN, viewerId: OWNER });

    // Version keys come from a subquery RETURNING evaluates before the
    // ON DELETE CASCADE removes the versions. Every column in it must name
    // its table: drizzle leaves RETURNING columns bare, and a bare "id"
    // there is design_versions.id, which matched no version at all.
    const subquery = /returning "thumbnail_key", \((?<body>.*)\)$/su.exec(
      sent[0]?.sql ?? ""
    )?.groups?.body;
    expect(subquery?.replaceAll(/\s+/gu, " ").trim()).toBe(
      'SELECT array_agg(versions.thumbnail_key) FROM "design_versions" AS versions WHERE versions.design_id = "designs".id AND versions.thumbnail_key IS NOT NULL'
    );
    expect(deleteObject.mock.calls.map(([key]) => key).toSorted()).toEqual([
      "thumbs/a.png",
      "versions/1.png",
      "versions/2.png",
    ]);
    expect(purgeStorageCache).toHaveBeenCalledWith([
      "thumbs/a.png",
      "versions/1.png",
      "versions/2.png",
    ]);
  });

  it("refuses, and touches no files, when the design isn't the viewer's", async () => {
    // Someone else's design (public or not), one a guest made, or none at
    // all: the WHERE matches no row, so RETURNING is empty
    returned = [];
    await expect(
      deleteOwnedDesign({ designId: DESIGN, viewerId: OWNER })
    ).rejects.toThrow(/not found \(or not yours\)/u);
    expect(deleteObject).not.toHaveBeenCalled();
    expect(purgeStorageCache).not.toHaveBeenCalled();
  });

  it("still removes the other files when one delete fails", async () => {
    returned = [["thumbs/a.png", ["versions/1.png"]]];
    deleteObject.mockImplementation((key) =>
      key === "thumbs/a.png"
        ? Promise.reject(new Error("storage down"))
        : Promise.resolve()
    );
    await deleteOwnedDesign({ designId: DESIGN, viewerId: OWNER });
    expect(deleteObject).toHaveBeenCalledWith("versions/1.png");
    expect(purgeStorageCache).toHaveBeenCalledOnce();
  });

  it("deletes a design with no pictures without touching storage", async () => {
    returned = [[null, null]];
    await deleteOwnedDesign({ designId: DESIGN, viewerId: OWNER });
    expect(deleteObject).not.toHaveBeenCalled();
    expect(purgeStorageCache).toHaveBeenCalledWith([]);
  });
});

describe("deleteDesign (the editor's server action)", () => {
  it("keeps its admin path for public designs, and the same file cleanup", async () => {
    viewer.id = OWNER;
    returned = [["thumbs/a.png", ["versions/1.png"]]];
    await deleteFromEditor(DESIGN);

    const where = sent[0] ? whereOf(sent[0]) : "";
    expect(where).toContain(`"designs"."id" = ${DESIGN}`);
    expect(where).toContain(`"designs"."owner_id" = ${OWNER}`);
    expect(where).toMatch(/"designs"\."visibility" = public and EXISTS/u);
    expect(deleteObject).toHaveBeenCalledWith("versions/1.png");
  });

  it("says the design wasn't found when nothing matched", async () => {
    viewer.id = OWNER;
    returned = [];
    await expect(deleteFromEditor(DESIGN)).rejects.toThrow("Design not found");
    expect(deleteObject).not.toHaveBeenCalled();
  });
});

describe("deleteDesignWhere", () => {
  it("fails closed without an access condition", async () => {
    await expect(deleteDesignWhere(DESIGN, undefined)).rejects.toThrow(
      /access condition/u
    );
    expect(sent).toHaveLength(0);
  });
});
